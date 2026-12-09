"""Accuracy check for HURUF's pronunciation analysis.

Runs Al-Husary's recitation (correct by definition) of each surah through the
analysis Space with every threshold at 0, so each remark is a false alarm.
Then shows how many false alarms each threshold setting would leave.

Usage:  python scripts/eval_accuracy.py 78 114
Env:    HF_SPACE (e.g. FellaRym/huruf-analysis), ANALYSIS_API_KEY, optional HF_TOKEN
Writes: eval-results.json and eval-summary.md
"""

from __future__ import annotations

import json
import os
import sys
from collections import Counter, defaultdict

from gradio_client import Client

JALI = {"wrong letter", "wrong vowel", "dropped", "added", "skipped word"}
SIFA = {"tafkhim", "tarqiq"}
THRESHOLDS = [0.0, 0.3, 0.5, 0.6, 0.65, 0.7, 0.8, 0.9, 0.95]
CURRENT = {"letters": 0.7, "tajweed": 0.3, "tafkhim": 0.65}


def group(t: str) -> str:
    return "letters" if t in JALI else "tafkhim" if t in SIFA else "tajweed"


def main() -> None:
    first, last = int(sys.argv[1]), int(sys.argv[2])
    client = Client(os.environ["HF_SPACE"], hf_token=os.environ.get("HF_TOKEN") or None)
    key = os.environ.get("ANALYSIS_API_KEY", "")

    results = []
    for s in range(first, last + 1):
        print(f"surah {s}…", flush=True)
        try:
            results.append(json.loads(client.predict(s, key, api_name="/evaluate")))
        except Exception as exc:  # keep going; report at the end
            results.append({"surah": s, "ayat": 0, "words": 0, "remarks": [], "errors": [{"verse": str(s), "error": str(exc)[:200]}]})

    with open("eval-results.json", "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=1)

    words = sum(r["words"] for r in results)
    ayat = sum(r["ayat"] for r in results)
    remarks = [m for r in results for m in r["remarks"]]
    errors = [e for r in results for e in r["errors"]]

    lines = [
        f"# HURUF accuracy check — Al-Husary, surahs {first}–{last}",
        "",
        f"{ayat} ayat, {words} words analysed, {len(errors)} ayat failed to load.",
        "Al-Husary's recitation is correct, so every remark below is a **false alarm**.",
        "",
        "## False alarms per 100 words, by threshold",
        "",
        "| Threshold | " + " | ".join(["Letters (wrong/dropped/added/skipped)", "Tajweed (madd/ghunnah/qalqalah…)", "Tafkhim / tarqiq"]) + " |",
        "| --- | --- | --- | --- |",
    ]
    for t in THRESHOLDS:
        row = []
        for g in ("letters", "tajweed", "tafkhim"):
            n = sum(1 for m in remarks if group(m["type"]) == g and m["confidence"] >= t)
            mark = " ←now" if abs(CURRENT[g] - t) < 1e-9 else ""
            row.append(f"{100 * n / max(words, 1):.1f}{mark}")
        lines.append(f"| {t:.2f} | " + " | ".join(row) + " |")

    lines += ["", "## Remarks by rule (current thresholds)", "", "| Rule | Count | Per 100 words |", "| --- | --- | --- |"]
    by_rule = Counter(
        m["rule"] for m in remarks if m["confidence"] >= CURRENT[group(m["type"])]
    )
    for rule, n in by_rule.most_common():
        lines.append(f"| {rule} | {n} | {100 * n / max(words, 1):.1f} |")

    lines += ["", "## Words flagged most often (current thresholds)", "", "| Verse | Word | Remarks |", "| --- | --- | --- |"]
    per_word = defaultdict(list)
    for m in remarks:
        if m["confidence"] >= CURRENT[group(m["type"])]:
            per_word[(m["verse"], m["word"])].append(m["type"])
    for (v, w), ts in sorted(per_word.items(), key=lambda kv: -len(kv[1]))[:25]:
        lines.append(f"| {v} | {w} | {', '.join(sorted(set(ts)))} |")

    if errors:
        lines += ["", "## Failed", ""] + [f"- {e['verse']}: {e['error']}" for e in errors[:30]]

    with open("eval-summary.md", "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
