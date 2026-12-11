"""Find more practice words whose reference recording passes word-mode analysis, for items left with too
few (letters د ض ه و, and long ī). Prints the passing ones as JSON."""
import base64, json, os, re, subprocess, urllib.request
from gradio_client import Client

def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "huruf"}), timeout=60))
words = []
for ch in [1] + list(range(78, 115)) + [36, 55, 67]:
    page = 1
    while True:
        d = get(f"https://api.quran.com/api/v4/verses/by_chapter/{ch}?words=true&word_fields=text_uthmani&per_page=50&page={page}")
        for v in d["verses"]:
            ws = [w for w in v["words"] if w["char_type_name"] == "word"]
            for i, w in enumerate(ws):
                words.append({"verseKey": v["verse_key"], "position": w["position"], "text": w["text_uthmani"], "last": i == len(ws) - 1})
        if not d["pagination"].get("next_page"): break
        page = d["pagination"]["next_page"]
MARKS = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")
def first(t):
    s = MARKS.sub("", t)
    return s[2] if s.startswith("ٱل") and len(s) > 2 else s[:1]
L = lambda t: len(re.findall(r"[ء-ي]", t))
WANT = {
    "letter:د": lambda w: first(w["text"]) == "د",
    "letter:ض": lambda w: first(w["text"]) == "ض",
    "letter:ه": lambda w: first(w["text"]) == "ه",
    "letter:و": lambda w: first(w["text"]) == "و",
    "haraka:long_i": lambda w: re.search("ِي(?![ً-ْ])", w["text"]) is not None,
}
token = os.environ.get("HF_TOKEN") or None
try: c = Client(os.environ["HF_SPACE"], token=token)
except TypeError: c = Client(os.environ["HF_SPACE"], hf_token=token)
key = os.environ["ANALYSIS_API_KEY"]
out = {}
for tag, test in WANT.items():
    seen, cands = set(), []
    # short words, not at the end of an ayah, no tanween (the recordings are least consistent there)
    for w in words:
        bare = MARKS.sub("", w["text"])
        if test(w) and 3 <= L(w["text"]) <= 5 and not w["last"] and not re.search("[ً-ٍ]", w["text"]) and bare not in seen:
            seen.add(bare); cands.append(w)
    good = []
    for w in cands[:10]:
        s, a = map(int, w["verseKey"].split(":"))
        audio = f"wbw/{s:03d}_{a:03d}_{w['position']:03d}.mp3"
        try:
            open("/tmp/w.mp3", "wb").write(urllib.request.urlopen(urllib.request.Request("https://audio.qurancdn.com/" + audio, headers={"User-Agent": "huruf"})).read())
        except Exception:
            continue
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "/tmp/w.mp3", "-ar", "16000", "-ac", "1", "/tmp/w.wav"], check=True)
        r = json.loads(c.predict(w["verseKey"], w["text"], base64.b64encode(open("/tmp/w.wav", "rb").read()).decode(), key, "muaalem", api_name="/analyze_word"))
        ok = all(x["status"] == "correct" for x in r["words"])
        print(("PASS " if ok else "FAIL ") + tag + " " + w["text"] + " " + w["verseKey"])
        if ok:
            good.append({"verseKey": w["verseKey"], "position": w["position"], "text": w["text"], "audio": audio})
        if len(good) == 3: break
    out[tag] = good
print("CANDIDATES_JSON " + json.dumps(out, ensure_ascii=False))
