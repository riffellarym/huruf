"""Probe: can the analysis catch a wrong letter in a given ayah?

Plays Al-Husary's correct recitation of 1:1 and analyses it against the real text and
against texts with one letter changed (ر written as ز, ح written as خ). Al-Husary says
the real letter, so a working analysis should flag "wrong letter" on the changed words.
It calls the Space directly, so the app's hidden-remarks filter is not involved.

Env: HF_SPACE, ANALYSIS_API_KEY, optional HF_TOKEN.
"""

import base64
import json
import os
import subprocess
import tempfile
import urllib.request

from gradio_client import Client

REAL = "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ"
TEXTS = {
    "real text": REAL,
    "ر written as ز": REAL.replace("ر", "ز"),
    "ح written as خ": REAL.replace("ح", "خ"),
}
AUDIO = "https://everyayah.com/data/Husary_128kbps/001001.mp3"


def wav_base64() -> str:
    with tempfile.TemporaryDirectory() as d:
        mp3, wav = os.path.join(d, "a.mp3"), os.path.join(d, "a.wav")
        req = urllib.request.Request(AUDIO, headers={"User-Agent": "HURUF-probe/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r, open(mp3, "wb") as f:
            f.write(r.read())
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", mp3, "-ac", "1", "-ar", "16000", wav], check=True)
        return base64.b64encode(open(wav, "rb").read()).decode()


def main() -> None:
    token = os.environ.get("HF_TOKEN") or None
    try:
        client = Client(os.environ["HF_SPACE"], token=token)
    except TypeError:
        client = Client(os.environ["HF_SPACE"], hf_token=token)
    key = os.environ.get("ANALYSIS_API_KEY", "")
    audio = wav_base64()
    lines = ["## Probe: analyze_inspect (admin view) on 1:1", ""]
    for engine in ("muaalem", "hisn"):
        try:
            res = json.loads(client.predict("1:1", TEXTS["ر written as ز"], audio, key, engine, api_name="/analyze_inspect"))
            w = res["words"][2]
            lines.append(f"- **{engine}**: inspect present on {sum(1 for x in res['words'] if 'inspect' in x)}/{len(res['words'])} words; word 3: "
                         + json.dumps(w.get("inspect"), ensure_ascii=False)[:600])
        except Exception as exc:
            lines.append(f"- **{engine}**: error: {type(exc).__name__}: {str(exc)[:400]}")
    lines += ["", "## Probe: wrong letters in 1:1 (Al-Husary, correct recitation)", ""]
    for engine in ("muaalem", "hisn"):
        for label, text in TEXTS.items():
            try:
                res = json.loads(client.predict("1:1", text, audio, key, engine, api_name="/analyze_with"))
            except Exception as exc:  # report and go on
                lines.append(f"- **{engine} / {label}**: error: {str(exc)[:200]}")
                continue
            words = []
            for w in res["words"]:
                ms = "; ".join(f"{m['type']} ({m.get('expectedLetter')}→{m.get('heardLetter')}, conf {m.get('confidence')})" for m in w["mistakes"])
                words.append(f"{w['word']} = {w['status']}" + (f" [{ms}]" if ms else ""))
            lines.append(f"- **{engine} / {label}**: " + " · ".join(words))
    out = "\n".join(lines)
    print(out)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(out + "\n")


if __name__ == "__main__":
    main()
