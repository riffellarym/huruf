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

demo.queue(default_concurrency_limit=2).launch()
