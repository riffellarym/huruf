"""Probe: does the Space mark words that were not recited as "missed" when the text sent
holds extra words before and after the audio? (Page Mode places stops this way.)"""
import base64, json, os, subprocess, urllib.request
from gradio_client import Client

def uthmani(ch):
    req = urllib.request.Request(f"https://api.quran.com/api/v4/quran/verses/uthmani?chapter_number={ch}", headers={"User-Agent": "huruf-probe"})
    return {v["verse_key"]: v["text_uthmani"] for v in json.load(urllib.request.urlopen(req))["verses"]}

def audio(keys):
    files = []
    for k in keys:
        s, a = map(int, k.split(":"))
        f = f"/tmp/{s:03d}{a:03d}.mp3"
        req = urllib.request.Request(f"https://everyayah.com/data/Husary_64kbps/{s:03d}{a:03d}.mp3", headers={"User-Agent": "huruf-probe"})
        open(f, "wb").write(urllib.request.urlopen(req).read()); files.append(f)
    inputs = sum([["-i", f] for f in files], [])
    n = len(files)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", "".join(f"[{i}:a]" for i in range(n)) + f"concat=n={n}:v=0:a=1", "-ar", "16000", "-ac", "1", "/tmp/a.wav"], check=True)
    return base64.b64encode(open("/tmp/a.wav", "rb").read()).decode()

token = os.environ.get("HF_TOKEN") or None
try: c = Client(os.environ["HF_SPACE"], token=token)
except TypeError: c = Client(os.environ["HF_SPACE"], hf_token=token)
key = os.environ["ANALYSIS_API_KEY"]
cases = [
    ("1:2 sent as 1:1-1:3", 1, ["1:2"], ["1:1", "1:2", "1:3"]),
    ("78:2-78:3 sent as 78:1-78:5", 78, ["78:2", "78:3"], ["78:1", "78:2", "78:3", "78:4", "78:5"]),
    ("112:1-112:2 sent as 112:1-112:4", 112, ["112:1", "112:2"], ["112:1", "112:2", "112:3", "112:4"]),
]
for name, ch, said, sent in cases:
    t = uthmani(ch); b64 = audio(said)
    text = " ".join(t[k] for k in sent)
    for eng in ("muaalem", "hisn"):
        r = json.loads(c.predict(sent[0], text, b64, key, eng, api_name="/analyze_with"))
        print(f"\n== {name} · {eng}")
        print("  " + " | ".join(f"{w['word']}:{w['status']}" for w in r["words"]))
