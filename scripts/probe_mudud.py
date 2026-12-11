"""Exact text, positions and word audio for the mudud examples (Quran.com API), and a word-mode check of the
single-word references on the live analysis."""
import base64, json, os, subprocess, urllib.request
from gradio_client import Client

def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "huruf"}), timeout=60))
REFS = ["2:30", "2:9", "110:3", "84:15", "110:1", "108:1", "104:3", "1:5", "106:1", "1:7", "2:1", "112:4", "1:4", "105:5", "103:3"]
verses = {}
for k in REFS:
    v = get(f"https://api.quran.com/api/v4/verses/by_key/{k}?words=true&word_fields=text_uthmani")["verse"]
    ws = [{"position": w["position"], "text": w["text_uthmani"]} for w in v["words"] if w["char_type_name"] == "word"]
    verses[k] = ws
    print("VERSE", k, " | ".join(f"{w['position']}:{w['text']}" for w in ws))
SINGLE = {  # madd type: (ref, position)
    "tabii": ("2:30", 2), "badal": ("2:9", 4), "iwad": ("110:3", 7), "muttasil": ("110:1", 2),
    "arid": ("1:5", 4), "lin": ("106:1", 2), "lazim_kalimi": ("1:7", 9), "lazim_harfi": ("2:1", 1),
}
token = os.environ.get("HF_TOKEN") or None
try: c = Client(os.environ["HF_SPACE"], token=token)
except TypeError: c = Client(os.environ["HF_SPACE"], hf_token=token)
key = os.environ["ANALYSIS_API_KEY"]
out = {}
for t, (k, p) in SINGLE.items():
    w = next(x for x in verses[k] if x["position"] == p)
    s, a = map(int, k.split(":"))
    audio = f"wbw/{s:03d}_{a:03d}_{p:03d}.mp3"
    open("/tmp/w.mp3", "wb").write(urllib.request.urlopen(urllib.request.Request("https://audio.qurancdn.com/" + audio, headers={"User-Agent": "huruf"})).read())
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "/tmp/w.mp3", "-ar", "16000", "-ac", "1", "/tmp/w.wav"], check=True)
    r = json.loads(c.predict(k, w["text"], base64.b64encode(open("/tmp/w.wav", "rb").read()).decode(), key, "muaalem", api_name="/analyze_word"))
    ms = [(m["type"], m["remark"][:70]) for x in r["words"] for m in x["mistakes"]]
    print(("PASS " if not ms else "FAIL ") + t + " " + w["text"] + " " + json.dumps(ms, ensure_ascii=False))
    out[t] = {"verseKey": k, "position": p, "text": w["text"], "audio": audio, "pass": not ms}
print("MUDUD_JSON " + json.dumps({"verses": verses, "single": out}, ensure_ascii=False))
