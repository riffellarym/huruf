"""For each pair of similar letters, find short ayat that contain both (from the Quran.com API).
Prints JSON."""
import json, re, urllib.request

PAIRS = ["حه", "حخ", "عء", "خغ", "قك", "سص", "تط", "دض", "ذظ", "ضظ", "ثس", "ذز", "دذ", "ثف"]
CHAPTERS = [1, 36, 55, 56, 67] + list(range(78, 115))
MARKS = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")
HAMZA = set("ءأإؤئ")

def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "huruf-pairs"}), timeout=60))

verses = []
for ch in CHAPTERS:
    page = 1
    while True:
        d = get(f"https://api.quran.com/api/v4/verses/by_chapter/{ch}?words=true&word_fields=text_uthmani&per_page=50&page={page}")
        for v in d["verses"]:
            ws = [w["text_uthmani"] for w in v["words"] if w["char_type_name"] == "word"]
            verses.append((v["verse_key"], ws))
        if not d["pagination"].get("next_page"):
            break
        page = d["pagination"]["next_page"]

def letters(ws):
    return ["ء" if c in HAMZA else c for c in MARKS.sub("", "".join(ws))]

out = {}
for p in PAIRS:
    a, b = p[0], p[1]
    cands = []
    for key, ws in verses:
        if not (2 <= len(ws) <= 8):
            continue
        ls = letters(ws)
        na, nb = ls.count(a), ls.count(b)
        if na and nb:
            cands.append((-min(na, nb), len(ws), key, na, nb))
    cands.sort()
    out[f"{a}-{b}"] = [{"verseKey": k, a: na, b: nb} for _, _, k, na, nb in cands[:3]]

print("PAIRS_JSON_START")
print(json.dumps(out, ensure_ascii=False))
print("PAIRS_JSON_END")
