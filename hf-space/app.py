"""HURUF analysis — Hugging Face Gradio Space (free ZeroGPU tier).

Wraps analysis/server.py (HisnLabs Tajweed v2 with sifat heads). The sync
workflow copies server.py, imam.py, modeling.py and config.json next to this
file. Inference runs on CPU (the model is small), so it doesn't use the
visitor's ZeroGPU quota. ZeroGPU Spaces must declare at least one GPU
function, so gpu_check() exists for that.
"""

import spaces  # must be imported before torch on ZeroGPU

import json
import os

import gradio as gr
from fastapi import HTTPException

import server

server.load_model()

API_KEY = os.environ.get("ANALYSIS_API_KEY", "")


def analyze(verse_key: str, text_uthmani: str, audio_base64: str, api_key: str) -> str:
    """Analyse one recitation (16 kHz mono WAV, base64) against its Uthmani text."""
    if API_KEY and api_key != API_KEY:
        raise gr.Error("Unauthorized")
    try:
        req = server.AnalyzeRequest(
            verseKey=verse_key, textUthmani=text_uthmani, audioBase64=audio_base64
        )
        result = server.analyze(req)
    except HTTPException as exc:
        raise gr.Error(str(exc.detail))
    return json.dumps(result, ensure_ascii=False)


HUSARY_URLS = [
    "https://everyayah.com/data/Husary_128kbps/{s:03d}{a:03d}.mp3",
    "https://everyayah.com/data/Husary_64kbps/{s:03d}{a:03d}.mp3",
]


def _husary_audio(surah: int, ayah: int):
    import io
    import urllib.request

    from faster_whisper.audio import decode_audio

    last_err = None
    for url in HUSARY_URLS:
        try:
            req = urllib.request.Request(url.format(s=surah, a=ayah), headers={"User-Agent": "HURUF-eval/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                return decode_audio(io.BytesIO(resp.read()), sampling_rate=server.TARGET_SR)
        except Exception as exc:  # try the next source
            last_err = exc
    raise RuntimeError(f"audio unavailable: {last_err}")


def evaluate(surah: float, api_key: str) -> str:
    """Accuracy check: run Al-Husary's (correct) recitation of one surah with all thresholds at 0
    and return every remark with its confidence. On a correct recitation every remark is a false alarm."""
    if API_KEY and api_key != API_KEY:
        raise gr.Error("Unauthorized")
    from quran_transcript import Aya

    s = int(surah)
    n = Aya(s, 1).get().num_ayat_in_sura
    remarks, errors, words_total = [], [], 0
    for a in range(1, n + 1):
        try:
            text = Aya(s, a).get().uthmani
            audio = _husary_audio(s, a)
            res = server.analyze_audio(audio, text, f"{s}:{a}", min_prob=0.0, min_prob_jali=0.0, sifa_min_prob=0.0)
        except Exception as exc:
            errors.append({"verse": f"{s}:{a}", "error": str(getattr(exc, "detail", exc))[:200]})
            continue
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
                })
    return json.dumps(
        {"surah": s, "ayat": n, "words": words_total, "remarks": remarks, "errors": errors},
        ensure_ascii=False,
    )


@spaces.GPU(duration=5)
def gpu_check() -> str:
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


with gr.Blocks(title="HURUF analysis") as demo:
    gr.Markdown(
        "# HURUF analysis service\n"
        "Pronunciation analysis API for the HURUF app (HisnLabs Tajweed v2, Apache-2.0). "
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
    gr.Button("GPU check").click(gpu_check, outputs=output, api_name="gpu_check")
    with gr.Accordion("Accuracy check (admin)", open=False):
        eval_surah = gr.Number(label="Surah", value=112, precision=0)
        gr.Button("Run accuracy check").click(
            evaluate, inputs=[eval_surah, api_key], outputs=output, api_name="evaluate"
        )

demo.queue(default_concurrency_limit=2).launch()
