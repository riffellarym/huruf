"""Send each practice word's reference recording (Quran.com word-by-word audio) through the analysis
with the word's text. A word whose own reference gets remarks doesn't match what the analysis expects."""
import base64, json, os, subprocess, urllib.request
from gradio_client import Client

alpha = json.load(open("data/alphabet.json"))
har = json.load(open("data/harakat.json"))
items = []
for l in alpha:
    for w in l["words"]:
        items.append(("letter " + l["letter"], w))
for h in har:
    for w in h["words"]:
        items.append(("haraka " + h["id"], w))
seen = set()
token = os.environ.get("HF_TOKEN") or None
try: c = Client(os.environ["HF_SPACE"], token=token)
except TypeError: c = Client(os.environ["HF_SPACE"], hf_token=token)
key = os.environ["ANALYSIS_API_KEY"]
import time
for attempt in range(40):  # wait for the Space to have the word-mode endpoint
    try:
        c = Client(os.environ["HF_SPACE"], token=token) if True else None
        if "/analyze_word" in str(c.view_api(return_format="dict", print_info=False)):
            break
    except TypeError:
        c = Client(os.environ["HF_SPACE"], hf_token=token)
        if "/analyze_word" in str(c.view_api(return_format="dict", print_info=False)): break
    except Exception as e:
        print("waiting for the Space:", e)
    time.sleep(30)
else:
    raise SystemExit("Space has no analyze_word endpoint")
out = []
for tag, w in items:
    k = (w["verseKey"], w["position"])
    if k in seen: continue
    seen.add(k)
    url = "https://audio.qurancdn.com/" + w["audio"].lstrip("/")
    try:
        open("/tmp/w.mp3", "wb").write(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "huruf"})).read())
    except Exception as e:
        print("NOAUDIO " + json.dumps({"tag": tag, "verseKey": w["verseKey"], "position": w["position"], "text": w["text"], "audio": w["audio"], "error": str(e)}, ensure_ascii=False))
        continue
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "/tmp/w.mp3", "-ar", "16000", "-ac", "1", "/tmp/w.wav"], check=True)
    b64 = base64.b64encode(open("/tmp/w.wav", "rb").read()).decode()
    try:
        r = json.loads(c.predict(w["verseKey"], w["text"], b64, key, "muaalem", api_name="/analyze_word"))
    except Exception as e:
        print("ERR", tag, w["text"], e); continue
    ws = r.get("words", [])
    insp = r.get("inspection") or r.get("words") and [x.get("inspection") or {} for x in r["words"]] or [{}]
    i0 = insp[0] if insp else {}
    rec = {"tag": tag, "verseKey": w["verseKey"], "position": w["position"], "text": w["text"],
           "status": [x["status"] for x in ws], "mistakes": [(m["type"], m.get("expectedLetter"), m.get("heardLetter"), m["remark"][:80]) for x in ws for m in x["mistakes"]],
           "expected": i0.get("expected"), "heard": i0.get("heard")}
    out.append(rec)
    print(("OK  " if all(s == "correct" for s in rec["status"]) else "BAD ") + json.dumps(rec, ensure_ascii=False))
print("SUMMARY", sum(1 for r in out if all(s == "correct" for s in r["status"])), "/", len(out), "references pass")
