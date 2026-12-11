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
import re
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
# Muaalem (Accurate) is far less prone to false alarms on letters: on Al-Husary (surahs 78–114) it
# raised 0.9 per 100 words even with no limit, against 0.4 at 0.7. A learner's slip is often heard
# at well below 0.7 (ز for ر at 0.2), so Accurate uses a much lower limit for clear mistakes.
MIN_PROB_JALI_MUAALEM = float(os.environ.get("ANALYSIS_MIN_PROB_JALI_MUAALEM", "0.15"))
SIFA_MIN_PROB = float(os.environ.get("ANALYSIS_SIFA_MIN_PROB", "0.65"))  # tafkhim / tarqiq
# Which model hears the recitation: "hisn" (HisnLabs Tajweed v2, default) or "muaalem"
# (obadx/muaalem-model-v3_2, larger, see muaalem_backend.py). Each request may override it.
ENGINES = ("hisn", "muaalem")
# Muaalem v3.2 by default: in the Al-Husary accuracy check it misheard half as often as HisnLabs
# (0.36% vs 0.78% phonemes) with half the false alarms. ANALYSIS_ENGINE=hisn switches back.
DEFAULT_ENGINE = os.environ.get("ANALYSIS_ENGINE", "muaalem")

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
    # "muaalem" (accurate) or "hisn" (fast); None = DEFAULT_ENGINE
    engine: str | None = None
    # admin view: what the model heard per word, with hidden remarks
    inspect: bool = False
    # a single word practised on its own: judge its connected form (as in word-by-word recordings)
    wordMode: bool = False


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


def heard_sifat_groups(heard: str, taf_probs: np.ndarray, min_prob: float) -> list[list[Any]] | None:
    """Heard tafkhim/tarqiq, one label per heard sound group, in imam.listen's heard_sifat format.

    The tafkhim head is a CTC level like the phonemes (the model was trained, from Muaalem, to emit
    one label per sound group), so it is decoded the same way: argmax, collapse repeats, drop blanks.
    Labels are paired with the heard groups by position, as Muaalem does. If the counts differ the
    pairing would be a guess, so no sifat are returned (better say nothing than correct a reciter
    who was right). A label below min_prob is left empty. The last item of each row is the label's
    confidence, read by imam._sifat_notes."""
    from quran_transcript import chunck_phonemes

    if not heard or taf_probs.shape[0] == 0:
        return None
    groups = chunck_phonemes(heard)
    vocab = modeling.SIFAT["tafkheem_or_taqeeq"]
    ids = taf_probs.argmax(-1)
    labels: list[tuple[str, float]] = []
    t, n = 0, len(ids)
    while t < n:
        idx, start = int(ids[t]), t
        while t + 1 < n and int(ids[t + 1]) == idx:
            t += 1
        if idx != 0 and idx - 1 < len(vocab):
            labels.append((vocab[idx - 1], float(taf_probs[start : t + 1, idx].mean())))
        t += 1
    if len(labels) != len(groups):
        return None
    slot = 1 + imam.SIFAT.index("tafkheem_or_taqeeq")
    rows: list[list[Any]] = []
    for g, (label, prob) in zip(groups, labels):
        row: list[Any] = [g] + [None] * len(imam.SIFAT)
        if prob >= min_prob:
            row[slot] = label
        row.append(prob)
        rows.append(row)
    return rows


def word_time_spans(ref: imam.Ref, heard: str, times: list[float], audio_sec: float) -> dict[int, tuple[float, float]]:
    """Where each word sits in the recording (seconds), keyed by the original word index.

    Expected and heard phonetic scripts are aligned letter by letter; a word runs from its first
    heard sound to the start of the next heard sound. If a word was recited twice (the reciter went
    back), the last attempt is kept. Padded a little so playback doesn't clip the edges."""
    ref_to_heard: dict[int, int] = {}
    for tag, i1, i2, j1, j2 in Levenshtein.opcodes(ref.phonemes, heard):
        if tag in ("equal", "replace"):
            for k in range(min(i2 - i1, j2 - j1)):
                ref_to_heard[i1 + k] = j1 + k
    spans: dict[int, tuple[float, float]] = {}
    for k, (a, z) in enumerate(ref.spans):
        hs = [ref_to_heard[r] for r in range(a, z) if r in ref_to_heard]
        if not hs or len(times) < 2:
            continue
        lo, hi = min(hs), max(hs)
        start = times[lo] - 0.15
        end = (times[hi + 1] if hi + 1 < len(times) else times[-1]) + 0.12
        if end - start < 0.35:
            mid = (start + end) / 2
            start, end = mid - 0.175, mid + 0.175
        orig = ref.index[k] if k < len(ref.index) else k
        spans[orig] = (round(max(0.0, start), 3), round(min(audio_sec, end), 3))
    return spans


def _letter_span(n: dict[str, Any]) -> tuple[int, int] | None:
    p = n.get("pos")
    if not isinstance(p, int):
        return None
    return p, p + max(1, len(str(n.get("expected") or "")))


def drop_sifa_on_swapped_letters(notes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Saying غ for ع also makes the letter heavy, so the learner got two remarks for one slip
    ("wrong letter" and "tarqiq: expected light, heard heavy"); ز for the doubled ر of ٱلرَّحْمَٰنِ
    also gave "the shadda was not pronounced". When a letter already has a wrong-letter remark,
    its heavy/light and shadda remarks are dropped, including the heavy/light of the vowel and
    alif right after it (an alif follows the letter before it: heavy after غ, light after ع)."""
    swaps = [sp for n in notes if n.get("rule") == "letter" and (sp := _letter_span(n))]
    if not swaps:
        return notes
    out = []
    for n in notes:
        p = n.get("pos")
        # up to 4 sounds after the letter: its vowel and an alif of up to 3 counts
        if n.get("rule") in ("tafkheem_or_taqeeq", "shadda") and isinstance(p, int) and any(a - 1 <= p < b + 4 for a, b in swaps):
            continue
        out.append(n)
    return out


def add_inspection(
    words_out: list[dict[str, Any]],
    spoken_pairs: list[tuple[int, str]],
    ref: imam.Ref,
    heard: str,
    probs: list[float],
    times: list[float],
    taf_probs: Any,
    shown_words: list[dict[str, Any]],
    runner_up: list | None = None,
    letter_limit: float = 0.7,
) -> None:
    """Admin view: for each word, the expected and heard sounds (with the model's confidence for
    each heard sound) and every remark the analysis would make with all thresholds at 0, marked
    shown or hidden. Shows whether a missed mistake was heard but hidden (low confidence) or
    heard as the right letter."""
    ref_to_heard: dict[int, int] = {}
    for tag, i1, i2, j1, j2 in Levenshtein.opcodes(ref.phonemes, heard):
        if tag in ("equal", "replace"):
            for k in range(min(i2 - i1, j2 - j1)):
                ref_to_heard[i1 + k] = j1 + k
    per_word: dict[int, dict[str, Any]] = {}
    for k, (a, z) in enumerate(ref.spans):  # a word recited twice keeps its last attempt
        orig = ref.index[k] if k < len(ref.index) else k
        hs = [ref_to_heard[r] for r in range(a, z) if r in ref_to_heard]
        lo, hi = (min(hs), max(hs)) if hs else (0, -1)
        per_word[orig] = {
            "expected": ref.phonemes[a:z],
            "heard": heard[lo : hi + 1],
            "heardConfidence": [round(float(p), 2) for p in probs[lo : hi + 1]],
            # the model's second guess for each heard sound (Muaalem only)
            "heardRunnerUp": [
                {"sound": ru[0], "confidence": round(float(ru[1]), 3)} if ru else None
                for ru in (runner_up[lo : hi + 1] if runner_up and len(runner_up) == len(heard) else [None] * (hi + 1 - lo))
            ],
        }

    def key(i: int, n: dict[str, Any]) -> tuple:
        return (i, str(n.get("rule")), str(n.get("expected")), str(n.get("heard")))

    shown = {key(e.get("index", 0), n) for e in shown_words for n in drop_sifa_on_swapped_letters(e.get("notes", []))}
    everything = imam.listen(
        ref, heard, heard_sifat=heard_sifat_groups(heard, taf_probs, 0.0), heard_probs=probs,
        heard_times=times, min_prob=0.0, min_prob_jali=0.0, langs=("en",),
    )
    remarks: dict[int, list[dict[str, Any]]] = {}
    for e in everything:
        i = e.get("index", 0)
        for n in drop_sifa_on_swapped_letters(e.get("notes", [])):
            remarks.setdefault(i, []).append({
                "type": map_mistake_type(str(n.get("rule", "")), n.get("expected")),
                "expectedLetter": stringify_letter(n.get("expected")),
                "heardLetter": stringify_letter(n.get("heard")),
                "remark": str((n.get("msg") or {}).get("en", "")).strip(),
                "confidence": round(float(n.get("conf", 1.0)), 3),
                "shown": key(i, n) in shown,
                "hiddenBy": None if key(i, n) in shown else "threshold",
            })
    for i, w in enumerate(words_out):
        w["inspect"] = {**per_word.get(i, {"expected": "", "heard": "", "heardConfidence": [], "heardRunnerUp": []}),
                        "remarks": remarks.get(i, []), "letterLimit": letter_limit}


def map_mistake_type(rule: str, expected: Any = None) -> str:
    if rule == "tafkheem_or_taqeeq":
        return "tafkhim" if expected in HEAVY_LABELS else "tarqiq"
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


# A word ending in ة with a tanween (ةً ةٌ ةٍ, in any of the Uthmani tanween forms).
_TA_TANWEEN_END = re.compile(
    "\u0629[\u064B-\u0652\u0670\u06D6-\u06ED\u08F0-\u08F2]*[\u064B-\u064D\u08F0-\u08F2][\u064B-\u0652\u0670\u06D6-\u06ED\u08F0-\u08F2]*$"
)
# What Muaalem reports there when the reciter stops: "تَا" (often with a doubled alif).
_MUAALEM_PAUSAL_TA = re.compile("\u062A\u064E?\u0627+$")


def fix_muaalem_pausal_ta(spoken_words: list[str], heard: tuple) -> tuple:
    """Muaalem quirk: stopping on ةً at the end of an ayah is said with ه (حَامِيَهْ), which the
    reference expects, but Muaalem reports تَا (حَامِيَتَا), as if it were an alif tanween. On
    Al-Husary that made "added تَا, ا instead of ه" a quarter of Muaalem's false alarms. When the
    ayah's last word ends in ة with a tanween and the heard script ends in تَا, read it as ه."""
    text, probs, times, frames, taf, *rest = heard
    runner_up = rest[0] if rest else None
    if not spoken_words or not _TA_TANWEEN_END.search(spoken_words[-1]):
        return (text, probs, times, frames, taf, runner_up)
    m = _MUAALEM_PAUSAL_TA.search(text)
    # one heard character per sound, so the per-sound lists can be cut in step
    if not m or len(probs) != len(text) or len(frames) != len(text) or len(times) != len(text) + 1:
        return (text, probs, times, frames, taf, runner_up)
    i = m.start()
    return (
        text[:i] + "\u0647",
        probs[:i] + [min(probs[i:])],
        times[: i + 1] + times[len(text):],
        frames[: i + 1],
        taf,
        runner_up[:i] + [None] if runner_up is not None and len(runner_up) == len(text) else None,
    )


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
    return analyze_audio(
        decode_wav_base64(req.audioBase64), req.textUthmani, req.verseKey, engine=req.engine, inspect=req.inspect,
        word_mode=req.wordMode,
    )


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
    inspect: bool = False,
    word_mode: bool = False,
) -> dict[str, Any]:
    """Analyse 16 kHz mono float audio against its Uthmani text. Thresholds default to the env settings.

    engine picks the hearing model ("hisn" or "muaalem"). heard_override lets a caller pass an
    already computed hear() tuple (used when the Space runs Muaalem on the GPU in a batch).
    debug adds the heard and expected phonetic script, for the accuracy check.
    inspect adds, per word, what the model heard (with its confidence per sound) and every remark,
    including those the thresholds hide, for the admin view in the app."""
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
    runner_up = None
    if heard_override is not None:
        heard, probs, times, ph_frames, taf_probs, *rest = heard_override
        runner_up = rest[0] if rest else None
    elif engine == "muaalem":
        import muaalem_backend

        heard, probs, times, ph_frames, taf_probs, runner_up = muaalem_backend.hear(audio)
    else:
        heard, probs, times, ph_frames, taf_probs = hear(audio, riwaya="hafs")
    inf_ms = (time.perf_counter() - t_inf0) * 1000
    if engine == "muaalem" and not word_mode:
        heard, probs, times, ph_frames, taf_probs, runner_up = fix_muaalem_pausal_ta(
            spoken_words, (heard, probs, times, ph_frames, taf_probs, runner_up)
        )

    ref = imam.recited(spoken_words, heard, riwaya="hafs")
    if word_mode:
        # a word on its own may be said connected (as most word-by-word recordings do) or as a stop (as they
        # do at the end of an ayah, and as a learner may): judge it against whichever is closer
        connected = imam.recited(spoken_words, heard, riwaya="hafs", connected_end=True)
        said = heard.replace(" ", "")
        if Levenshtein.distance(connected.phonemes, said) <= Levenshtein.distance(ref.phonemes, said):
            ref = connected
    jali_limit = (
        min_prob_jali if min_prob_jali is not None
        else MIN_PROB_JALI_MUAALEM if engine == "muaalem" else MIN_PROB_JALI
    )
    heard_sifat = heard_sifat_groups(heard, taf_probs, SIFA_MIN_PROB if sifa_min_prob is None else sifa_min_prob)
    imam_words = imam.listen(
        ref,
        heard,
        heard_sifat=heard_sifat,
        heard_probs=probs,
        heard_times=times,
        min_prob=MIN_PROB if min_prob is None else min_prob,
        min_prob_jali=jali_limit,
        langs=("en",),
    )

    word_spans = word_time_spans(ref, heard, times, audio_sec)

    notes_by_idx: dict[int, list[dict[str, Any]]] = {i: [] for i in range(len(spoken_words))}
    for entry in imam_words:
        w_idx = entry.get("index", 0)
        if 0 <= w_idx < len(spoken_words):
            notes_by_idx[w_idx].extend(entry.get("notes", []))

    words_out: list[dict[str, Any]] = []
    for i, (orig_pos, word_text) in enumerate(spoken_pairs):
        raw_notes = drop_sifa_on_swapped_letters(notes_by_idx.get(i, []))
        mistakes: list[dict[str, Any]] = []
        seen_remarks: set[tuple[str, str]] = set()

        has_missed = False
        has_wrong = False
        has_minor = False

        for n in raw_notes:
            rule = str(n.get("rule", ""))
            sev = str(n.get("severity", "khafi"))
            m_type = map_mistake_type(rule, n.get("expected"))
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

        if has_missed:
            word_status = "missed"
        elif has_wrong:
            word_status = "wrong"
        elif has_minor:
            word_status = "minor"
        else:
            word_status = "correct"

        span = word_spans.get(i)
        words_out.append(
            {
                "position": orig_pos,
                "word": word_text,
                "status": word_status,
                "mistakes": mistakes,
                # where this word is in the learner's recording, for "My pronunciation" playback
                "startSec": span[0] if span else None,
                "endSec": span[1] if span else None,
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
    if inspect:
        add_inspection(words_out, spoken_pairs, ref, heard, probs, times, taf_probs, imam_words, runner_up, jali_limit)
    if debug:
        result["debug"] = {
            "engine": engine, "heard": heard, "expected": ref.phonemes, "inferenceMs": round(inf_ms),
            "sifatAligned": heard_sifat is not None,
        }
    return result


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("ANALYSIS_PORT", "5055"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
