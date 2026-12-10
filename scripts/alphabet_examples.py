"""Pick Quran examples for each Arabic letter from the Quran.com API: words that start with it
(with their word-by-word audio) and short ayat where it occurs often. Prints JSON."""
import json, re, sys, urllib.request

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "huruf-alphabet"})
    return json.load(urllib.request.urlopen(req, timeout=60))

CHAPTERS = [1, 36, 55, 67] + list(range(78, 115))
MARKS = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")
HAMZA = set("ءأإؤئ")
LETTERS = list("ءابتثجحخدذرزسشصضطظعغفقكلمنهوي")

def base(ch):
    return "ء" if ch in HAMZA else ch

verses = []
for ch in CHAPTERS:
    page = 1
    while True:
        d = get(f"https://api.quran.com/api/v4/verses/by_chapter/{ch}?words=true&word_fields=text_uthmani&per_page=50&page={page}")
        for v in d["verses"]:
            words = [w for w in v["words"] if w["char_type_name"] == "word"]
            verses.append({"key": v["verse_key"], "words": [{"p": w["position"], "t": w["text_uthmani"], "a": w.get("audio_url")} for w in words]})
        if not d["pagination"].get("next_page"):
            break
        page = d["pagination"]["next_page"]

def letters_of(t):
    return [base(c) for c in MARKS.sub("", t) if c.strip()]

out = {}
for L in LETTERS:
    starts, seen = [], set()
    for v in verses:
        for w in v["words"]:
            ls = letters_of(w["t"])
            if not ls:
                continue
            if L == "ا":
                ok = re.search("َا", w["t"]) is not None and len(ls) <= 6
            else:
                first = ls[0]
                if first == "ٱ" and len(ls) > 2 and ls[1] == "ل":  # skip the article
                    first = ls[2]
                ok = first == L and len(ls) <= 6
            if ok and w["t"] not in seen and w["a"]:
                seen.add(w["t"])
                starts.append({"verseKey": v["key"], "position": w["p"], "text": w["t"], "audio": w["a"]})
    # prefer short, varied words
    starts.sort(key=lambda x: (len(letters_of(x["text"])), x["verseKey"]))
    picked = []
    for s in starts:
        if len(picked) == 4:
            break
        if all(s["text"][:3] != p["text"][:3] for p in picked):
            picked.append(s)
    dens = []
    for v in verses:
        n = sum(letters_of(w["t"]).count(L) for w in v["words"])
        if 3 <= len(v["words"]) <= 9 and n >= 2:
            dens.append((-(n / len(v["words"])), -n, v["key"], n))
    dens.sort()
    out[L] = {"words": picked, "ayat": [{"verseKey": k, "count": n} for _, _, k, n in dens[:3]]}

muq = {}
for k in ["2:1", "7:1", "10:1", "13:1", "19:1", "20:1", "26:1", "27:1", "36:1", "38:1", "40:1", "42:2", "50:1", "68:1"]:
    v = get(f"https://api.quran.com/api/v4/verses/by_key/{k}?words=true&word_fields=text_uthmani")["verse"]
    w = [w for w in v["words"] if w["char_type_name"] == "word"][0]
    muq[k] = {"text": w["text_uthmani"], "audio": w.get("audio_url"), "position": w["position"]}

print("ALPHABET_JSON_START")
print(json.dumps({"letters": out, "muqattaat": muq}, ensure_ascii=False))
print("ALPHABET_JSON_END")
