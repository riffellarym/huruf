"""HURUF analysis — Hugging Face Gradio Space (free ZeroGPU tier).

Wraps analysis/server.py (HisnLabs Tajweed v2 with sifat heads). The sync
workflow copies server.py, imam.py, modeling.py, muaalem_backend.py and
config.json next to this file. HisnLabs runs on CPU (the model is small), so it
doesn't use any ZeroGPU quota.

The app uses the larger Muaalem model (obadx/muaalem-model-v3_2) by default; set the
ANALYSIS_ENGINE=hisn variable to switch back. Muaalem is loaded at start-up, runs on the
ZeroGPU GPU when quota allows (CPU otherwise), and if it fails the analysis falls back
to HisnLabs. The accuracy check can run either model.
"""

import spaces  # must be imported before torch on ZeroGPU

import json
import os

import logging

import gradio as gr
from fastapi import HTTPException

import server

logger = logging.getLogger("huruf.space")

server.load_model()

# Load Muaalem (2.4 GB) at start-up, not during a learner's first analysis. Learners can
# pick either model, so it is loaded even when HisnLabs is the default.
try:
    import muaalem_backend

    muaalem_backend.load()
except Exception:  # analyses fall back to HisnLabs if it can't load
    logger.exception("Muaalem failed to load at start-up")

API_KEY = os.environ.get("ANALYSIS_API_KEY", "")


def analyze(verse_key: str, text_uthmani: str, audio_base64: str, api_key: str) -> str:
    """Analyse one recitation (16 kHz mono WAV, base64) against its Uthmani text, with the
    Space's default model."""
    return _analyze(verse_key, text_uthmani, audio_base64, api_key, server.DEFAULT_ENGINE)


def analyze_with(verse_key: str, text_uthmani: str, audio_base64: str, api_key: str, engine: str) -> str:
    """The same, with the model the learner chose ("muaalem" or "hisn"; empty = the default)."""
    return _analyze(verse_key, text_uthmani, audio_base64, api_key, engine or server.DEFAULT_ENGINE)


def analyze_inspect(verse_key: str, text_uthmani: str, audio_base64: str, api_key: str, engine: str) -> str:
    """Admin view: the same analysis plus, per word, what the model heard and every remark,
    including those hidden by the confidence thresholds."""
    return _analyze(verse_key, text_uthmani, audio_base64, api_key, engine or server.DEFAULT_ENGINE, inspect=True)


def analyze_word(verse_key: str, text_uthmani: str, audio_base64: str, api_key: str, engine: str) -> str:
    """A single word practised on its own: judged in its connected form (its final vowel and tanween said),
    the way the word-by-word reference recordings say it."""
    return _analyze(verse_key, text_uthmani, audio_base64, api_key, engine or server.DEFAULT_ENGINE, word_mode=True)


def _analyze(
    verse_key: str, text_uthmani: str, audio_base64: str, api_key: str, engine: str, inspect: bool = False,
    word_mode: bool = False,
) -> str:
    if API_KEY and api_key != API_KEY:
        raise gr.Error("Unauthorized")
    if engine not in server.ENGINES:
        raise gr.Error(f"Unknown model: {engine}")
    try:
        req = server.AnalyzeRequest(
            verseKey=verse_key, textUthmani=text_uthmani, audioBase64=audio_base64
        )
        result = None
        if engine == "muaalem":
            audio = server.decode_wav_base64(req.audioBase64)
            try:
                (raw,), _device = _muaalem_raw([audio], gpu=_muaalem_one_gpu)
                import muaalem_backend

                result = server.analyze_audio(
                    audio, req.textUthmani, req.verseKey, engine="muaalem",
                    heard_override=muaalem_backend.decode(len(audio), *raw), inspect=inspect, word_mode=word_mode,
                )
            except HTTPException:
                raise
            except Exception:  # keep the app working: fall back to HisnLabs
                logger.exception("Muaalem analysis failed; using HisnLabs")
        if result is None:
            result = server.analyze_audio(
                server.decode_wav_base64(req.audioBase64), req.textUthmani, req.verseKey, engine="hisn",
                inspect=inspect, word_mode=word_mode,
            )
    except HTTPException as exc:
        raise gr.Error(str(exc.detail))
    return json.dumps(result, ensure_ascii=False)


HUSARY_URLS = [
    "https://everyayah.com/data/Husary_128kbps/{s:03d}{a:03d}.mp3",
    "https://everyayah.com/data/Husary_64kbps/{s:03d}{a:03d}.mp3",
]


def _decode_mp3(data: bytes):
    """MP3 bytes -> 16 kHz mono float32, using PyAV directly (newer PyAV dropped an
    option that faster_whisper's decode_audio passes)."""
    import io

    import av
    import numpy as np

    chunks = []
    with av.open(io.BytesIO(data)) as container:
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="s16", layout="mono", rate=server.TARGET_SR)
        for frame in container.decode(stream):
            for out in resampler.resample(frame):
                chunks.append(out.to_ndarray().reshape(-1))
        for out in resampler.resample(None):  # flush
            chunks.append(out.to_ndarray().reshape(-1))
    if not chunks:
        raise RuntimeError("no audio frames")
    return np.concatenate(chunks).astype(np.float32) / 32768.0


def _husary_audio(surah: int, ayah: int):
    import urllib.request

    last_err = None
    for url in HUSARY_URLS:
        try:
            req = urllib.request.Request(url.format(s=surah, a=ayah), headers={"User-Agent": "HURUF-eval/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                return _decode_mp3(resp.read())
        except Exception as exc:  # try the next source
            last_err = exc
    raise RuntimeError(f"audio unavailable: {last_err}")


def _run_muaalem(audios: list) -> list:
    import torch

    import muaalem_backend

    device = "cuda" if torch.cuda.is_available() else "cpu"
    return [muaalem_backend.raw_outputs(a, device=device) for a in audios]


@spaces.GPU(duration=120)
def _muaalem_raw_gpu(audios: list) -> list:
    """A whole surah for the accuracy check."""
    return _run_muaalem(audios)


@spaces.GPU(duration=20)
def _muaalem_one_gpu(audios: list) -> list:
    """One learner's ayah: a short GPU window, so it uses little of the ZeroGPU quota."""
    return _run_muaalem(audios)


def _muaalem_raw(audios: list, gpu=None) -> tuple[list, str]:
    """Muaalem network outputs for a batch of clips: GPU if the ZeroGPU quota allows, else CPU."""
    import muaalem_backend

    muaalem_backend.load()  # download/load on CPU outside the GPU window
    try:
        return (gpu or _muaalem_raw_gpu)(audios), "gpu"
    except Exception as exc:  # quota exceeded, no GPU, etc.
        logger.warning("Muaalem GPU run failed (%s); using CPU", str(exc)[:200])
        return [muaalem_backend.raw_outputs(a, device="cpu") for a in audios], "cpu"


def evaluate(surah: float, api_key: str, engine: str = "hisn") -> str:
    """Accuracy check: run Al-Husary's (correct) recitation of one surah with all thresholds at 0
    and return every remark with its confidence. On a correct recitation every remark is a false alarm.
    Also returns how far the heard phonetic script is from the expected one (phoneme error rate)."""
    if API_KEY and api_key != API_KEY:
        raise gr.Error("Unauthorized")
    import time

    import Levenshtein
    from quran_transcript import Aya

    engine = engine if engine in server.ENGINES else "hisn"
    s = int(surah)
    n = Aya(s, 1).get().num_ayat_in_sura
    remarks, errors, words_total = [], [], 0
    ph_errors, ph_total, infer_ms = 0, 0, 0.0
    sifat_aligned, analysed = 0, 0

    clips = []
    for a in range(1, n + 1):
        try:
            clips.append((a, Aya(s, a).get().uthmani, _husary_audio(s, a)))
        except Exception as exc:
            errors.append({"verse": f"{s}:{a}", "error": str(exc)[:200]})

    device = "cpu"
    overrides: dict[int, tuple] = {}
    if engine == "muaalem" and clips:
        import traceback

        try:
            import muaalem_backend

            t0 = time.perf_counter()
            raws, device = _muaalem_raw([c[2] for c in clips])
            infer_ms = (time.perf_counter() - t0) * 1000
            overrides = {a: muaalem_backend.decode(len(audio), *raw) for (a, _t, audio), raw in zip(clips, raws)}
        except Exception as exc:  # report the real cause instead of a hidden Gradio error
            logger.exception("Muaalem failed")
            tb = traceback.format_exc().strip().splitlines()
            errors.append({"verse": str(s), "error": f"muaalem: {type(exc).__name__}: {exc} | {' / '.join(tb[-4:])}"[:600]})
            clips = []

    for a, text, audio in clips:
        try:
            res = server.analyze_audio(
                audio, text, f"{s}:{a}", min_prob=0.0, min_prob_jali=0.0, sifa_min_prob=0.0,
                engine=engine, heard_override=overrides.get(a), debug=True,
            )
        except Exception as exc:
            errors.append({"verse": f"{s}:{a}", "error": str(getattr(exc, "detail", exc))[:200]})
            continue
        dbg = res.get("debug", {})
        ph_errors += Levenshtein.distance(dbg.get("heard", ""), dbg.get("expected", ""))
        ph_total += len(dbg.get("expected", ""))
        analysed += 1
        sifat_aligned += 1 if dbg.get("sifatAligned") else 0
        if engine != "muaalem":
            infer_ms += dbg.get("inferenceMs", 0)
        words_total += len(res["words"])
        for w in res["words"]:
            for m in w["mistakes"]:
                remarks.append({
                    "verse": f"{s}:{a}",
                    "position": w["position"],
                    "word": w["word"],
                    "type": m["type"],
                    "rule": m.get("rule", m["type"]),
                    "confidence": m.get("confidence", 1.0),
                    "remark": str(m.get("remark", ""))[:160],
                    "expected": m.get("expectedLetter"),
                    "heard": m.get("heardLetter"),
                })
    return json.dumps(
        {
            "surah": s, "ayat": n, "words": words_total, "remarks": remarks, "errors": errors,
            "engine": engine, "device": device, "phonemeErrors": ph_errors, "phonemes": ph_total,
            "inferenceMs": round(infer_ms), "sifatAligned": sifat_aligned, "analysedAyat": analysed,
        },
        ensure_ascii=False,
    )


@spaces.GPU(duration=5)
def gpu_check() -> str:
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


with gr.Blocks(title="HURUF analysis") as demo:
    gr.Markdown(
        "# HURUF analysis service\n"
        "Pronunciation analysis API for the HURUF app (HisnLabs Tajweed v2, Apache-2.0; "
        "optional Muaalem v3.2, MIT). "
        "AI practice feedback: it can be wrong and does not replace a teacher."
    )
    with gr.Row():
        verse_key = gr.Textbox(label="Verse key", value="1:1")
        api_key = gr.Textbox(label="API key", type="password")
    text_uthmani = gr.Textbox(label="Uthmani text")
    audio_base64 = gr.Textbox(label="Audio (base64 WAV, 16 kHz mono)", lines=2)
    output = gr.Textbox(label="Result (JSON)", lines=8)
    gr.Button("Analyse").click(
        analyze,
        inputs=[verse_key, text_uthmani, audio_base64, api_key],
        outputs=output,
        api_name="analyze",
    )
    analyze_engine = gr.Dropdown(choices=list(server.ENGINES), value=server.DEFAULT_ENGINE, label="Model")
    gr.Button("Analyse with this model").click(
        analyze_with,
        inputs=[verse_key, text_uthmani, audio_base64, api_key, analyze_engine],
        outputs=output,
        api_name="analyze_with",
    )
    gr.Button("Analyse and show what was heard (admin)").click(
        analyze_inspect,
        inputs=[verse_key, text_uthmani, audio_base64, api_key, analyze_engine],
        outputs=output,
        api_name="analyze_inspect",
    )
    gr.Button("Analyse a single word (connected form)").click(
        analyze_word,
        inputs=[verse_key, text_uthmani, audio_base64, api_key, analyze_engine],
        outputs=output,
        api_name="analyze_word",
    )
    gr.Button("GPU check").click(gpu_check, outputs=output, api_name="gpu_check")
    with gr.Accordion("Accuracy check (admin)", open=False):
        eval_surah = gr.Number(label="Surah", value=112, precision=0)
        eval_engine = gr.Dropdown(choices=list(server.ENGINES), value="hisn", label="Model")
        gr.Button("Run accuracy check").click(
            evaluate, inputs=[eval_surah, api_key, eval_engine], outputs=output, api_name="evaluate"
        )

demo.queue(default_concurrency_limit=2).launch(show_error=True)
