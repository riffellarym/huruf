"""Optional second hearing model: obadx/muaalem-model-v3_2 (wav2vec2-BERT, ~600M, MIT weights).

HisnLabs Tajweed v2 (the default) is a small model distilled from this one, so both write
the same Quran phonetic script and the same sifat labels. hear() here returns exactly what
server.hear() returns, so imam.py and the tafkhim checks work unchanged.

Model code comes from quran-muaalem 0.2.2 (MIT; later releases changed licence).
Loaded lazily on first use: the default HisnLabs path never pays for it.
"""

from __future__ import annotations

import logging
import os
import threading
import time

import numpy as np
import torch

import modeling

logger = logging.getLogger("huruf.muaalem")

MODEL_ID = os.environ.get("MUAALEM_MODEL", "obadx/muaalem-model-v3_2")
TARGET_SR = 16000
SKIP_TOKENS = {"[PAD]", "[UNK]", "|", ""}

_state: dict = {"model": None, "tokenizer": None, "processor": None, "device": "cpu"}
_lock = threading.Lock()


def load() -> None:
    """Download (first time) and load the model on CPU. Safe to call repeatedly."""
    if _state["model"] is not None:
        return
    with _lock:
        if _state["model"] is not None:
            return
        from quran_muaalem.modeling.modeling_multi_level_ctc import Wav2Vec2BertForMultilevelCTC
        from quran_muaalem.modeling.multi_level_tokenizer import MultiLevelTokenizer
        from transformers import AutoFeatureExtractor

        t0 = time.perf_counter()
        model = Wav2Vec2BertForMultilevelCTC.from_pretrained(MODEL_ID)
        model.to("cpu", dtype=torch.float32).eval()
        _state["tokenizer"] = MultiLevelTokenizer(MODEL_ID)
        _state["processor"] = AutoFeatureExtractor.from_pretrained(MODEL_ID)
        _state["model"] = model
        _state["device"] = "cpu"
        logger.info("Muaalem %s loaded on CPU in %.0f ms", MODEL_ID, (time.perf_counter() - t0) * 1000)


def _to(device: str) -> None:
    model = _state["model"]
    if _state["device"] == device:
        return
    if device == "cuda":
        model.to("cuda", dtype=torch.bfloat16)
    else:
        model.to("cpu", dtype=torch.float32)
    _state["device"] = device


@torch.inference_mode()
def raw_outputs(audio: np.ndarray, device: str = "cpu") -> tuple[np.ndarray, np.ndarray]:
    """Run the network. Returns per-frame phoneme probs and tafkhim probs (float32 numpy)."""
    load()
    _to(device)
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    feats = _state["processor"]([audio.astype(np.float32)], sampling_rate=TARGET_SR, return_tensors="pt")
    feats = {k: v.to(device, dtype=dtype) if v.is_floating_point() else v.to(device) for k, v in feats.items()}
    level_logits = _state["model"](**feats, return_dict=False)[0]
    ph = torch.softmax(level_logits["phonemes"][0].float(), dim=-1).cpu().numpy()
    taf = torch.softmax(level_logits["tafkheem_or_taqeeq"][0].float(), dim=-1).cpu().numpy()
    return ph, taf


def decode(
    audio_len: int, ph_probs: np.ndarray, taf_probs: np.ndarray
) -> tuple[str, list[float], list[float], list[int], np.ndarray, list]:
    """Greedy CTC decode into the same tuple as server.hear(), plus, per heard sound, the model's
    runner-up sound and its probability ((sound, p) or None), for the admin view."""
    tok = _state["tokenizer"]
    id_to_ph = tok.id_to_vocab["phonemes"]

    # Reorder tafkhim columns to [blank, *modeling.SIFAT order] like the HisnLabs head.
    en = tok.sifat_to_en_vocab["tafkheem_or_taqeeq"]
    en_to_id = {v: k for k, v in en.items()}
    cols = [0] + [en_to_id[name] for name in modeling.SIFAT["tafkheem_or_taqeeq"]]
    taf = taf_probs[:, cols]

    ids = ph_probs.argmax(-1)
    n = len(ids)
    step = audio_len / TARGET_SR / max(1, n)
    out: list[str] = []
    probs: list[float] = []
    times: list[float] = []
    frames: list[int] = []
    runner_up: list = []
    t = 0
    last_end = 0
    while t < n:
        idx = int(ids[t])
        start = t
        while t + 1 < n and int(ids[t + 1]) == idx:
            t += 1
        if idx != 0:
            token = id_to_ph.get(idx, "")
            if token not in SKIP_TOKENS:
                out.append(token)
                probs.append(float(ph_probs[start : t + 1, idx].mean()))
                times.append((start + 0.5) * step)
                frames.append(start)
                # the second most likely sound over these frames (blank and this sound left out)
                mean = ph_probs[start : t + 1].mean(0)
                mean[0] = 0.0
                mean[idx] = 0.0
                alt = int(mean.argmax())
                alt_tok = id_to_ph.get(alt, "")
                runner_up.append((alt_tok, float(mean[alt])) if alt_tok and alt_tok not in SKIP_TOKENS else None)
                last_end = t + 1
        t += 1
    times.append(last_end * step)
    return "".join(out), probs, times, frames, taf, runner_up


def hear(audio: np.ndarray, device: str = "cpu") -> tuple[str, list[float], list[float], list[int], np.ndarray, list]:
    ph, taf = raw_outputs(audio, device)
    return decode(len(audio), ph, taf)
