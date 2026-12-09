"""Internal HURUF pronunciation analysis service using HisnLabs Tajweed v2 (ONNX int8, CPU-only).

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
import urllib.request
import wave
from contextlib import asynccontextmanager
from typing import Any

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, HTTPException
from faster_whisper.feature_extractor import FeatureExtractor
from pydantic import BaseModel, Field

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import imam  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [analysis] %(levelname)s %(message)s")
logger = logging.getLogger("huruf.analysis")

MODEL_PATH = os.path.join(HERE, "onnx", "model-int8.onnx")
MODEL_URL = "https://huggingface.co/HisnLabs/tajweed-v2/resolve/main/onnx/model-int8.onnx"
CONFIG_PATH = os.path.join(HERE, "config.json")
TARGET_SR = 16000
LEAD_SAMPLES = int(TARGET_SR * 0.4)  # training clips start and end with 0.4s silence

# Standalone Quranic pause/ornament signs that are not spoken words
PAUSE_SIGNS = set("ۖۗۘۙۚۛۜ۞۩۝")

state: dict[str, Any] = {
    "meta": None,
    "session": None,
    "feature_extractor": None,
}


def ensure_model_present() -> None:
    if os.path.exists(MODEL_PATH) and os.path.getsize(MODEL_PATH) > 1_000_000:
        return
    os.makedirs(os.path.dirname(MODEL_PATH), exist_ok=True)
    logger.info("Downloading HisnLabs Tajweed v2 ONNX int8 model...")
    tmp_path = MODEL_PATH + ".tmp"
    urllib.request.urlretrieve(MODEL_URL, tmp_path)
    os.replace(tmp_path, MODEL_PATH)
    logger.info("Model downloaded to %s", MODEL_PATH)


def load_model() -> None:
    ensure_model_present()
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)

    sess_opts = ort.SessionOptions()
    sess_opts.intra_op_num_threads = int(os.environ.get("ANALYSIS_THREADS", "2"))
    sess_opts.inter_op_num_threads = 1

    session = ort.InferenceSession(
        MODEL_PATH,
        sess_options=sess_opts,
        providers=["CPUExecutionProvider"],
    )
    feature_extractor = FeatureExtractor(feature_size=80)

    state["meta"] = meta
    state["session"] = session
    state["feature_extractor"] = feature_extractor
    logger.info("HisnLabs Tajweed v2 ONNX int8 model loaded (CPUExecutionProvider)")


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
    # Strip optional data URL prefix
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

    # Linearly resample to 16 kHz if caller sent another rate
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


def hear(audio: np.ndarray, riwaya: str = "hafs") -> tuple[str, list[float], list[float]]:
    meta = state["meta"]
    session = state["session"]
    feature_extractor = state["feature_extractor"]

    padded = np.concatenate(
        [np.zeros(LEAD_SAMPLES, np.float32), audio.astype(np.float32), np.zeros(LEAD_SAMPLES, np.float32)]
    )
    mel = feature_extractor(padded, padding=0)
    mel = mel[:, : min(3000, (mel.shape[1] // 2) * 2)]

    riwaya_idx = meta["riwayat"].index(riwaya)
    lp = session.run(
        None,
        {
            "mel": mel[None].astype(np.float32),
            "riwaya": np.array([riwaya_idx], np.int64),
        },
    )[0][0]

    ids = lp.argmax(-1)
    step = len(padded) / TARGET_SR / lp.shape[0]
    out: list[str] = []
    probs: list[float] = []
    times: list[float] = []
    prev = 0
    for t, i in enumerate(ids):
        idx = int(i)
        if idx != prev and idx != 0:
            out.append(meta["phonemes"][idx - 1])
            probs.append(float(np.exp(lp[t, idx])))
            times.append((t + 0.5) * step - LEAD_SAMPLES / TARGET_SR)
        prev = idx
    last = [t for t, i in enumerate(ids) if int(i) != 0]
    times.append(((last[-1] + 1) * step - LEAD_SAMPLES / TARGET_SR) if last else 0.0)
    return "".join(out), probs, times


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
    return {"status": "ok", "modelLoaded": state["session"] is not None}


@app.post("/analyze")
def analyze(req: AnalyzeRequest) -> dict[str, Any]:
    if state["session"] is None:
        raise HTTPException(status_code=503, detail="Model is still loading")

    audio = decode_wav_base64(req.audioBase64)
    if len(audio) < int(TARGET_SR * 0.15):
        raise HTTPException(status_code=400, detail="Recording is too short to analyse")

    raw_tokens = [w for w in req.textUthmani.strip().split() if w]
    # Keep track of original 1-based positions of spoken words (skipping standalone pause marks)
    spoken_pairs: list[tuple[int, str]] = [
        (idx + 1, tok) for idx, tok in enumerate(raw_tokens) if is_spoken_word(tok)
    ]
    if not spoken_pairs:
        raise HTTPException(status_code=400, detail="No Arabic words found in textUthmani")

    spoken_words = [tok for _, tok in spoken_pairs]

    heard, probs, times = hear(audio, riwaya="hafs")
    ref = imam.recited(spoken_words, heard, riwaya="hafs")
    imam_words = imam.listen(
        ref,
        heard,
        heard_probs=probs,
        heard_times=times,
        min_prob=0.3,
        min_prob_jali=0.7,
        langs=("en",),
    )

    # Aggregate by original word index (in case reciter paused and repeated a word)
    notes_by_idx: dict[int, list[dict[str, Any]]] = {i: [] for i in range(len(spoken_words))}
    for entry in imam_words:
        w_idx = entry.get("index", 0)
        if 0 <= w_idx < len(spoken_words):
            notes_by_idx[w_idx].extend(entry.get("notes", []))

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
                }
            )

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

    return {
        "status": "ok",
        "verseKey": req.verseKey,
        "words": words_out,
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("ANALYSIS_PORT", "5055"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
