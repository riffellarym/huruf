"""Internal HURUF pronunciation analysis service using HisnLabs Tajweed v2 (PyTorch CPU-only with sifat heads).

Bound strictly to 127.0.0.1 so it is only reachable from the Node API server.
Audio is decoded in memory and never stored on disk.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import sys
import time
import urllib.request
import wave
from contextlib import asynccontextmanager
from typing import Any

import Levenshtein
import numpy as np
import torch
import torch.nn.functional as F
from fastapi import FastAPI, HTTPException
from faster_whisper.feature_extractor import FeatureExtractor
from pydantic import BaseModel, Field
from safetensors.torch import load_file
from transformers import WhisperConfig
from transformers.models.whisper.modeling_whisper import WhisperEncoder

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import imam  # noqa: E402
import modeling  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [analysis] %(levelname)s %(message)s")
logger = logging.getLogger("huruf.analysis")

MODEL_PATH = os.path.join(HERE, "model.safetensors")
MODEL_URL = "https://huggingface.co/Hisnlabs/tajweed-v2/resolve/main/model.safetensors"
CONFIG_PATH = os.path.join(HERE, "config.json")
TARGET_SR = 16000
LEAD_SAMPLES = int(TARGET_SR * 0.4)  # training clips start and end with 0.4s silence
# Confidence thresholds (0-1): a remark is shown only when the model is at least this sure.
# Tunable through environment variables (Space settings) without code changes.
MIN_PROB = float(os.environ.get("ANALYSIS_MIN_PROB", "0.3"))  # tajweed / length remarks
MIN_PROB_JALI = float(os.environ.get("ANALYSIS_MIN_PROB_JALI", "0.7"))  # wrong letter / vowel / dropped / added
SIFA_MIN_PROB = float(os.environ.get("ANALYSIS_SIFA_MIN_PROB", "0.65"))  # tafkhim / tarqiq
# Which model hears the recitation: "hisn" (HisnLabs Tajweed v2, default) or "muaalem"
# (obadx/muaalem-model-v3_2, larger, see muaalem_backend.py). Each request may override it.
ENGINES = ("hisn", "muaalem")
DEFAULT_ENGINE = os.environ.get("ANALYSIS_ENGINE", "hisn")

# Standalone Quranic pause/ornament signs that are not spoken words
PAUSE_SIGNS = set("ۖۗۘۙۚۛۜ۞۩۝")
HEAVY_LABELS = {"mofakham", "low_mofakham"}
LIGHT_LABELS = {"moraqaq"}
VOWEL_OR_AUX = set("َُِ۪ـٲڇں۾ؙۜ")

state: dict[str, Any] = {
    "meta": None,
    "model": None,
    "feature_extractor": None,
}


def ensure_model_present() -> None:
    if os.path.exists(MODEL_PATH) and os.path.getsize(MODEL_PATH) > 10_000_000:
        return
    logger.info("Downloading HisnLabs Tajweed v2 PyTorch weights (model.safetensors)...")
    tmp_path = MODEL_PATH + ".tmp"
    urllib.request.urlretrieve(MODEL_URL, tmp_path)
    os.replace(tmp_path, MODEL_PATH)
    logger.info("Model downloaded to %s", MODEL_PATH)


def load_model() -> None:
    t0 = time.perf_counter()
    ensure_model_present()
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)

    threads = int(os.environ.get("ANALYSIS_THREADS", "2"))
    torch.set_num_threads(threads)

    cfg = WhisperConfig(
        num_mel_bins=80,
        d_model=512,
        encoder_layers=6,
        encoder_attention_heads=8,
        encoder_ffn_dim=2048,
        max_source_positions=1500,
    )
    encoder = WhisperEncoder(cfg)
    model = modeling.HifzStudent(encoder)
    model.load_state_dict(load_file(MODEL_PATH), strict=True)
    model.eval()

    feature_extractor = FeatureExtractor(feature_size=80)

    state["meta"] = meta
    state["model"] = model
    state["feature_extractor"] = feature_extractor
    logger.info(
        "HisnLabs Tajweed v2 PyTorch model (phonemes + 10 sifat heads) loaded on CPU in %.0f ms (threads=%d)",
        (time.perf_counter() - t0) * 1000,
        threads,
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_model()
    yield


app = FastAPI(title="HURUF Analysis Service", lifespan=lifespan)


class AnalyzeRequest(BaseModel):
    verseKey: str = Field(..., min_length=1)
    textUthmani: str = Field(..., min_length=1)
    audioBase64: str = Field(..., min_length=1)


def decode_wav_base64(audio_b64: str) -> np.ndarray:
    if "," in audio_b64 and audio_b64.lstrip().startswith("data:"):
        audio_b64 = audio_b64.split(",", 1)[1]
    try:
        raw_bytes = base64.b64decode(audio_b64)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 audio: {exc}") from exc

    try:
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
            n_channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            n_frames = wf.getnframes()
            frames = wf.readframes(n_frames)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid WAV file: {exc}") from exc

    if sampwidth != 2:
        raise HTTPException(status_code=400, detail="Expected 16-bit PCM WAV audio")

    pcm = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
    if n_channels > 1:
        pcm = pcm.reshape(-1, n_channels).mean(axis=1)

    if framerate != TARGET_SR and len(pcm) > 0:
        out_len = max(1, int(round(len(pcm) * TARGET_SR / framerate)))
        x_old = np.linspace(0.0, 1.0, len(pcm), endpoint=False)
        x_new = np.linspace(0.0, 1.0, out_len, endpoint=False)
        pcm = np.interp(x_new, x_old, pcm).astype(np.float32)

    # Whisper encoder accepts at most 30s (3000 mel frames); leave room for 0.8s lead/trail padding
    max_samples = int(TARGET_SR * 29.0)
    if len(pcm) > max_samples:
        pcm = pcm[:max_samples]

    return pcm


def hear(
    audio: np.ndarray, riwaya: str = "hafs"
) -> tuple[str, list[float], list[float], list[int], np.ndarray]:
    """Run CPU PyTorch forward pass and return phonemes, probs, times, frame indices, and tafkhim probs."""
    meta = state["meta"]
    model = state["model"]
    feature_extractor = state["feature_extractor"]

    padded = np.concatenate(
        [np.zeros(LEAD_SAMPLES, np.float32), audio.astype(np.float32), np.zeros(LEAD_SAMPLES, np.float32)]
    )
    mel = feature_extractor(padded, padding=0)
    mel = mel[:, : min(3000, (mel.shape[1] // 2) * 2)]

    riwaya_idx = meta["riwayat"].index(riwaya)
    mel_tensor = torch.from_numpy(mel[None].astype(np.float32))
    riwaya_tensor = torch.tensor([riwaya_idx], dtype=torch.long)

    with torch.inference_mode():
        outputs = model(mel_tensor, riwaya=riwaya_tensor)
        ph_logp = F.log_softmax(outputs["phonemes"][0], dim=-1).numpy()
        taf_probs = F.softmax(outputs["tafkheem_or_taqeeq"][0], dim=-1).numpy()

    ids = ph_logp.argmax(-1)
    step = len(padded) / TARGET_SR / ph_logp.shape[0]
    out: list[str] = []
    probs: list[float] = []
    times: list[float] = []
    frames: list[int] = []
    prev = 0
    for t, i in enumerate(ids):
        idx = int(i)
        if idx != prev and idx != 0:
            out.append(meta["phonemes"][idx - 1])
            probs.append(float(np.exp(ph_logp[t, idx])))
            times.append((t + 0.5) * step - LEAD_SAMPLES / TARGET_SR)
            frames.append(t)
        prev = idx
    last = [t for t, i in enumerate(ids) if int(i) != 0]
    times.append(((last[-1] + 1) * step - LEAD_SAMPLES / TARGET_SR) if last else 0.0)
    return "".join(out), probs, times, frames, taf_probs


def sifat_group_spans(ref: imam.Ref) -> list[tuple[int, int]]:
    """Map each ref.sifat group to its [start, end) range in ref.phonemes.

    The sifat groups don't concatenate to exactly ref.phonemes (lengthened vowels such
    as 'رََ' appear once in the group), so counting characters drifts and lands on the
    wrong letter and word. Align the two strings instead.
    """
    groups = [s.phonemes for s in ref.sifat]
    joined = "".join(groups)
    owner: list[int] = []  # group index for each char of `joined`
    for g_idx, g in enumerate(groups):
        owner.extend([g_idx] * len(g))

    lo = [None] * len(groups)
    hi = [None] * len(groups)

    def mark(g_idx: int, start: int, end: int) -> None:
        lo[g_idx] = start if lo[g_idx] is None else min(lo[g_idx], start)
        hi[g_idx] = end if hi[g_idx] is None else max(hi[g_idx], end)

    for tag, i1, i2, j1, j2 in Levenshtein.opcodes(joined, ref.phonemes):
        if tag in ("equal", "replace"):
            n = min(i2 - i1, j2 - j1)
            for k in range(n):
                mark(owner[i1 + k], j1 + k, j1 + k + 1)
            if tag == "replace" and j2 - j1 > n and i2 > i1:
                mark(owner[i2 - 1], j1 + n, j2)
        elif tag == "insert" and i1 > 0:
            # extra chars in ref.phonemes (e.g. a doubled vowel) belong to the group before
            mark(owner[i1 - 1], j1, j2)

    spans: list[tuple[int, int]] = []
    prev_end = 0
    for g_idx in range(len(groups)):
        if lo[g_idx] is None:
            spans.append((prev_end, prev_end))
        else:
            spans.append((lo[g_idx], hi[g_idx]))
            prev_end = hi[g_idx]
    return spans


def extract_tafkhim_notes(
    ref: imam.Ref,
    heard: str,
    ph_frames: list[int],
    taf_probs: np.ndarray,
    sifa_min_prob: float | None = None,
) -> dict[int, list[dict[str, Any]]]:
    """Compare heard tafkhim/tarqiq against expected ref.sifat for every matched letter."""
    per_word: dict[int, list[dict[str, Any]]] = {}
    if not heard or not ph_frames or taf_probs.shape[0] == 0:
        return per_word

    # Map each ref phoneme index -> aligned heard phoneme index (only on exact letter match)
    ref_to_heard: dict[int, int] = {}
    for tag, i1, i2, j1, j2 in Levenshtein.opcodes(ref.phonemes, heard):
        if tag == "equal":
            for offset in range(i2 - i1):
                ref_to_heard[i1 + offset] = j1 + offset

    taf_vocab = modeling.SIFAT["tafkheem_or_taqeeq"]  # ['mofakham', 'moraqaq', 'low_mofakham']
    n_frames = taf_probs.shape[0]

    for s, (a, z) in zip(ref.sifat, sifat_group_spans(ref)):
        group_ph = s.phonemes
        if z <= a:
            continue

        want = getattr(s, "tafkheem_or_taqeeq", None)
        if not want or want not in (HEAVY_LABELS | LIGHT_LABELS):
            continue

        # Identify the primary Arabic letter of this sound group
        base_letters = [ch for ch in group_ph if ch not in VOWEL_OR_AUX]
        if not base_letters:
            continue
        letter = base_letters[0]

        # Collect matched heard frames for this sound group
        matched_frames = [
            ph_frames[ref_to_heard[r_idx]]
            for r_idx in range(a, z)
            if r_idx in ref_to_heard and ref_to_heard[r_idx] < len(ph_frames)
        ]
        if not matched_frames:
            continue

        f_start = max(0, min(matched_frames) - 1)
        f_end = min(n_frames, max(matched_frames) + 2)
        window = taf_probs[f_start:f_end, 1:]  # exclude CTC blank index 0
        if window.size == 0:
            continue

        # Pick the highest-confidence non-blank tafkhim/tarqiq prediction in the frame window
        peak_per_class = window.max(axis=0)
        best_cls = int(peak_per_class.argmax())
        best_prob = float(peak_per_class[best_cls])
        if best_prob < (SIFA_MIN_PROB if sifa_min_prob is None else sifa_min_prob):
            continue

        have = taf_vocab[best_cls]
        want_heavy = want in HEAVY_LABELS
        have_heavy = have in HEAVY_LABELS

        if want_heavy == have_heavy:
            continue  # Same tafkhim/tarqiq family (treats mofakham & low_mofakham as heavy)

        word_idx = next((k for k, (wa, wz) in enumerate(ref.spans) if wa <= a < wz), None)
        if word_idx is None:
            continue

        orig_word_idx = ref.index[word_idx] if word_idx < len(ref.index) else word_idx

        if want_heavy and not have_heavy:
            per_word.setdefault(orig_word_idx, []).append(
                {
                    "type": "tafkhim",
                    "expectedLetter": letter,
                    "heardLetter": letter,
                    "remark": f"{letter}: said light (tarqiq), should be heavy (tafkhim).",
                    "confidence": round(best_prob, 3),
                }
            )
        else:
            per_word.setdefault(orig_word_idx, []).append(
                {
                    "type": "tarqiq",
                    "expectedLetter": letter,
                    "heardLetter": letter,
                    "remark": f"{letter}: said heavy (tafkhim), should be light (tarqiq).",
                    "confidence": round(best_prob, 3),
                }
            )

    return per_word


def map_mistake_type(rule: str) -> str:
    if rule == "letter":
        return "wrong letter"
    if rule == "vowel":
        return "wrong vowel"
    if rule in ("dropped", "shadda"):
        return "dropped"
    if rule == "added":
        return "added"
    if rule == "word":
        return "skipped word"
    if rule == "qalqalah":
        return "qalqalah"
    if rule in ("ghunnah", "ikhfa", "iqlab", "idgham", "idgham_ghunnah"):
        return "ghunnah"
    if rule in imam.MADD or rule.endswith(":uneven") or rule == "madd_added" or "madd" in rule.lower():
        return "madd"
    return "wrong letter"


def stringify_letter(val: Any) -> str | None:
    if val is None or val == "":
        return None
    if isinstance(val, list):
        return " / ".join(str(x) for x in val)
    return str(val)


def is_spoken_word(token: str) -> bool:
    stripped = "".join(ch for ch in token if ch not in PAUSE_SIGNS).strip()
    return len(stripped) > 0


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "modelLoaded": state["model"] is not None, "backend": "pytorch-cpu"}


@app.post("/analyze")
def analyze(req: AnalyzeRequest) -> dict[str, Any]:
    return analyze_audio(decode_wav_base64(req.audioBase64), req.textUthmani, req.verseKey)


def analyze_audio(
    audio: np.ndarray,
    text_uthmani: str,
    verse_key: str,
    min_prob: float | None = None,
    min_prob_jali: float | None = None,
    sifa_min_prob: float | None = None,
    engine: str | None = None,
    heard_override: tuple | None = None,
    debug: bool = False,
) -> dict[str, Any]:
    """Analyse 16 kHz mono float audio against its Uthmani text. Thresholds default to the env settings.

    engine picks the hearing model ("hisn" or "muaalem"). heard_override lets a caller pass an
    already computed hear() tuple (used when the Space runs Muaalem on the GPU in a batch).
    debug adds the heard and expected phonetic script, for the accuracy check."""
    engine = engine or DEFAULT_ENGINE
    if engine not in ENGINES:
        raise HTTPException(status_code=400, detail=f"Unknown engine: {engine}")
    if state["model"] is None:
        raise HTTPException(status_code=503, detail="Model is still loading")

    t_start = time.perf_counter()
    audio_sec = len(audio) / TARGET_SR
    if len(audio) < int(TARGET_SR * 0.15):
        raise HTTPException(status_code=400, detail="Recording is too short to analyse")

    raw_tokens = [w for w in text_uthmani.strip().split() if w]
    spoken_pairs: list[tuple[int, str]] = [
        (idx + 1, tok) for idx, tok in enumerate(raw_tokens) if is_spoken_word(tok)
    ]
    if not spoken_pairs:
        raise HTTPException(status_code=400, detail="No Arabic words found in textUthmani")

    spoken_words = [tok for _, tok in spoken_pairs]

    t_inf0 = time.perf_counter()
    if heard_override is not None:
        heard, probs, times, ph_frames, taf_probs = heard_override
    elif engine == "muaalem":
        import muaalem_backend

        heard, probs, times, ph_frames, taf_probs = muaalem_backend.hear(audio)
    else:
        heard, probs, times, ph_frames, taf_probs = hear(audio, riwaya="hafs")
    inf_ms = (time.perf_counter() - t_inf0) * 1000

    ref = imam.recited(spoken_words, heard, riwaya="hafs")
    imam_words = imam.listen(
        ref,
        heard,
        heard_probs=probs,
        heard_times=times,
        min_prob=MIN_PROB if min_prob is None else min_prob,
        min_prob_jali=MIN_PROB_JALI if min_prob_jali is None else min_prob_jali,
        langs=("en",),
    )

    notes_by_idx: dict[int, list[dict[str, Any]]] = {i: [] for i in range(len(spoken_words))}
    for entry in imam_words:
        w_idx = entry.get("index", 0)
        if 0 <= w_idx < len(spoken_words):
            notes_by_idx[w_idx].extend(entry.get("notes", []))

    tafkhim_by_idx = extract_tafkhim_notes(ref, heard, ph_frames, taf_probs, sifa_min_prob)

    words_out: list[dict[str, Any]] = []
    for i, (orig_pos, word_text) in enumerate(spoken_pairs):
        raw_notes = notes_by_idx.get(i, [])
        mistakes: list[dict[str, Any]] = []
        seen_remarks: set[tuple[str, str]] = set()

        has_missed = False
        has_wrong = False
        has_minor = False

        for n in raw_notes:
            rule = str(n.get("rule", ""))
            sev = str(n.get("severity", "khafi"))
            m_type = map_mistake_type(rule)
            remark = str((n.get("msg") or {}).get("en", "")).strip()
            if not remark:
                continue
            dedup_key = (m_type, remark)
            if dedup_key in seen_remarks:
                continue
            seen_remarks.add(dedup_key)

            if m_type == "skipped word":
                has_missed = True
            elif m_type in ("wrong letter", "wrong vowel", "dropped", "added") or sev == "jali":
                has_wrong = True
            else:
                has_minor = True

            mistakes.append(
                {
                    "type": m_type,
                    "expectedLetter": stringify_letter(n.get("expected")),
                    "heardLetter": stringify_letter(n.get("heard")),
                    "remark": remark,
                    "confidence": round(float(n.get("conf", 1.0)), 3),
                    "rule": rule,
                }
            )

        # Append per-letter tafkhim/tarqiq mismatches (tajweed -> minor/amber) unless word was skipped
        if not has_missed:
            for tm in tafkhim_by_idx.get(i, []):
                dedup_key = (tm["type"], tm["remark"])
                if dedup_key in seen_remarks:
                    continue
                seen_remarks.add(dedup_key)
                has_minor = True
                mistakes.append(tm)

        if has_missed:
            word_status = "missed"
        elif has_wrong:
            word_status = "wrong"
        elif has_minor:
            word_status = "minor"
        else:
            word_status = "correct"

        words_out.append(
            {
                "position": orig_pos,
                "word": word_text,
                "status": word_status,
                "mistakes": mistakes,
            }
        )

    total_ms = (time.perf_counter() - t_start) * 1000
    logger.info(
        "Analyzed verse=%s engine=%s audio=%.2fs words=%d inference=%.0fms total=%.0fms",
        verse_key,
        engine,
        audio_sec,
        len(words_out),
        inf_ms,
        total_ms,
    )

    result: dict[str, Any] = {
        "status": "ok",
        "verseKey": verse_key,
        "words": words_out,
    }
    if debug:
        result["debug"] = {"engine": engine, "heard": heard, "expected": ref.phonemes, "inferenceMs": round(inf_ms)}
    return result


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("ANALYSIS_PORT", "5055"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
