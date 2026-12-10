"""Pick short Quran words that show each haraka clearly (from the Quran.com API). Prints JSON."""
import json, re, urllib.request

def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "huruf-harakat"}), timeout=60))

CHAPTERS = [1] + list(range(78, 115))
words = []
for ch in CHAPTERS:
    page = 1
    while True:
        d = get(f"https://api.quran.com/api/v4/verses/by_chapter/{ch}?words=true&word_fields=text_uthmani&per_page=50&page={page}")
        for v in d["verses"]:
            for w in v["words"]:
                if w["char_type_name"] == "word" and w.get("audio_url"):
                    words.append({"verseKey": v["verse_key"], "position": w["position"], "text": w["text_uthmani"], "audio": w["audio_url"]})
        if not d["pagination"].get("next_page"):
            break
        page = d["pagination"]["next_page"]

LETTER = re.compile(r"[ء-يٱ]")
VOWELS = "َُِ"
def letters(t): return len(LETTER.findall(t))
def count(t, s): return sum(t.count(c) for c in s)

RULES = {
    # each: (test, score) — higher score first, short words preferred
    "fatha": (lambda t: count(t, "َ") >= 2 and count(t, "ُِ") == 0, lambda t: count(t, "َ")),
    "kasra": (lambda t: count(t, "ِ") >= 2 and count(t, "َُ") <= 1, lambda t: count(t, "ِ")),
    "damma": (lambda t: count(t, "ُ") >= 2 and count(t, "َِ") <= 1, lambda t: count(t, "ُ")),
    "sukun": (lambda t: "ْ" in t, lambda t: count(t, "ْ")),
    "shadda": (lambda t: "ّ" in t, lambda t: count(t, "ّ")),
    "tanween_fath": (lambda t: "ً" in t, lambda t: 1),
    "tanween_kasr": (lambda t: "ٍ" in t, lambda t: 1),
    "tanween_damm": (lambda t: "ٌ" in t, lambda t: 1),
    "long_a": (lambda t: re.search("َا", t) is not None and "ٰ" not in t, lambda t: 1),
    "long_u": (lambda t: re.search("ُو(?![ً-ْ])", t) is not None, lambda t: 1),
    "long_i": (lambda t: re.search("ِي(?![ً-ْ])", t) is not None, lambda t: 1),
    "dagger_alif": (lambda t: "ٰ" in t, lambda t: 1),
}
out = {}
for k, (test, score) in RULES.items():
    cands = [w for w in words if 2 <= letters(w["text"]) <= 5 and test(w["text"])]
    cands.sort(key=lambda w: (-score(w["text"]), letters(w["text"]), w["verseKey"]))
    seen, pick = set(), []
    for w in cands:
        bare = re.sub(r"[^ء-ي]", "", w["text"])
        if bare in seen:
            continue
        seen.add(bare)
        pick.append(w)
        if len(pick) == 3:
            break
    out[k] = pick
print("HARAKAT_JSON_START")
print(json.dumps(out, ensure_ascii=False))
print("HARAKAT_JSON_END")
