"""Accuracy check for HURUF's pronunciation analysis, for one or more hearing models.

Runs Al-Husary's recitation (correct by definition) of each surah through the
analysis Space with every threshold at 0, so each remark is a false alarm.
Shows, per model:
  - phoneme error rate: how far what the model heard is from the expected
    phonetic script (lower = it hears a correct recitation more faithfully)
  - false alarms per 100 words at each threshold, and by rule
and a side-by-side table when more than one model runs.

Usage:  python scripts/eval_accuracy.py 78 114 [hisn,muaalem]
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
THRESHOLDS = [0.0, 0.1, 0.15, 0.2, 0.3, 0.5, 0.6, 0.65, 0.7, 0.8, 0.9, 0.95]
# The analysis service's limits per model (env ANALYSIS_MIN_PROB*, see analysis/server.py).
CURRENT_BY_ENGINE = {
    "hisn": {"letters": 0.7, "tajweed": 0.3, "tafkhim": 0.65},
    "muaalem": {"letters": 0.15, "tajweed": 0.3, "tafkhim": 0.65},
}


def current(engine: str) -> dict:
    return CURRENT_BY_ENGINE.get(engine, CURRENT_BY_ENGINE["hisn"])
GROUP_NAMES = {
    "letters": "Letters (wrong/dropped/added/skipped)",
    "tajweed": "Tajweed (madd/ghunnah/qalqalah…)",
    "tafkhim": "Tafkhim / tarqiq",
}
ENGINE_NAMES = {"hisn": "HisnLabs v2 (current)", "muaalem": "Muaalem v3.2"}


def group(t: str) -> str:
    return "letters" if t in JALI else "tafkhim" if t in SIFA else "tajweed"


def run_engine(client: Client, key: str, engine: str, first: int, last: int) -> list[dict]:
    results = []
    for s in range(first, last + 1):
        print(f"[{engine}] surah {s}…", flush=True)
        try:
            results.append(json.loads(client.predict(s, key, engine, api_name="/evaluate")))
        except Exception as exc:  # keep going; report at the end
            results.append({
                "surah": s, "ayat": 0, "words": 0, "remarks": [], "engine": engine,
                "errors": [{"verse": str(s), "error": str(exc)[:200]}],
            })
    return results


def stats(results: list[dict]) -> dict:
    words = sum(r["words"] for r in results)
    remarks = [m for r in results for m in r["remarks"]]
    lim = current(results[0].get("engine", "hisn") if results else "hisn")
    now = [m for m in remarks if m["confidence"] >= lim[group(m["type"])]]
    ph_err = sum(r.get("phonemeErrors", 0) for r in results)
    ph_tot = sum(r.get("phonemes", 0) for r in results)
    return {
        "ayat": sum(r["ayat"] for r in results),
        "words": words,
        "remarks": remarks,
        "now": now,
        "errors": [e for r in results for e in r["errors"]],
        "per": 100 * ph_err / ph_tot if ph_tot else None,
        "fa_now": 100 * len(now) / max(words, 1),
        "fa_group": {g: 100 * sum(1 for m in now if group(m["type"]) == g) / max(words, 1) for g in GROUP_NAMES},
        "inference_s": sum(r.get("inferenceMs", 0) for r in results) / 1000,
        "devices": sorted({r.get("device", "cpu") for r in results if r["words"]}),
        "sifat_pct": 100 * sum(r.get("sifatAligned", 0) for r in results)
        / max(1, sum(r.get("analysedAyat", 0) for r in results)),
    }


def engine_section(engine: str, st: dict) -> list[str]:
    words = st["words"]
    lines = [
        f"## {ENGINE_NAMES.get(engine, engine)}",
        "",
        f"{st['ayat']} ayat, {words} words analysed, {len(st['errors'])} failed.",
        "",
        "### False alarms per 100 words, by threshold",
        "",
        "| Threshold | " + " | ".join(GROUP_NAMES.values()) + " |",
        "| --- | --- | --- | --- |",
    ]
    for t in THRESHOLDS:
        row = []
        for g in GROUP_NAMES:
            n = sum(1 for m in st["remarks"] if group(m["type"]) == g and m["confidence"] >= t)
            mark = " ←now" if abs(current(engine)[g] - t) < 1e-9 else ""
            row.append(f"{100 * n / max(words, 1):.1f}{mark}")
        lines.append(f"| {t:.2f} | " + " | ".join(row) + " |")

    lines += ["", "### Remarks by rule (current thresholds)", "", "| Rule | Count | Per 100 words |", "| --- | --- | --- |"]
    for rule, n in Counter(m["rule"] for m in st["now"]).most_common():
        lines.append(f"| {rule} | {n} | {100 * n / max(words, 1):.1f} |")

    lines += ["", "### Words flagged most often (current thresholds)", "",
              "| Verse | Word | Remarks | Expected → heard | What the remark says |", "| --- | --- | --- | --- | --- |"]
    per_word = defaultdict(list)
    for m in st["now"]:
        per_word[(m["verse"], m["word"])].append(m)
    cell = lambda x: str(x or "∅").replace("|", "/")
    for (v, w), ms in sorted(per_word.items(), key=lambda kv: -len(kv[1]))[:15]:
        types = ", ".join(sorted({m["type"] for m in ms}))
        eh = "; ".join(f"{cell(m.get('expected'))} → {cell(m.get('heard'))}" for m in ms)
        said = "; ".join(cell(m.get("remark", ""))[:80] for m in ms)
        lines.append(f"| {v} | {w} | {types} | {eh} | {said} |")

    sifa = [m for m in st["now"] if group(m["type"]) == "tafkhim"]
    if sifa:
        lines += ["", "### Tafkhim / tarqiq remarks, most common (current thresholds)", "",
                  "| Remark | Count |", "| --- | --- |"]
        for remark, n in Counter(m.get("remark", "") for m in sifa).most_common(15):
            lines.append(f"| {remark or '(no text)'} | {n} |")

    if st["errors"]:
        lines += ["", "### Failed", ""] + [f"- {e['verse']}: {e['error']}" for e in st["errors"][:20]]
    return lines + [""]


def main() -> None:
    first, last = int(sys.argv[1]), int(sys.argv[2])
    engines = [e.strip() for e in (sys.argv[3] if len(sys.argv) > 3 else "hisn").split(",") if e.strip()]
    token = os.environ.get("HF_TOKEN") or None
    try:  # gradio_client renamed hf_token -> token
        client = Client(os.environ["HF_SPACE"], token=token)
    except TypeError:
        client = Client(os.environ["HF_SPACE"], hf_token=token)
    key = os.environ.get("ANALYSIS_API_KEY", "")

    all_results = {e: run_engine(client, key, e, first, last) for e in engines}
    with open("eval-results.json", "w", encoding="utf-8") as f:
        json.dump(all_results, f, ensure_ascii=False, indent=1)
    all_stats = {e: stats(r) for e, r in all_results.items()}

    lines = [
        f"# HURUF accuracy check — Al-Husary, surahs {first}–{last}",
        "",
        "Al-Husary's recitation is correct, so every remark is a **false alarm**, and the phoneme",
        "error rate shows how faithfully each model hears a correct recitation. Lower is better for both.",
        "This does not measure missed mistakes: that needs recordings with known errors.",
        "",
        "## Side by side (current thresholds)",
        "",
        "| Model | Phoneme error rate | False alarms /100 words | "
        + " | ".join(f"{n} /100" for n in GROUP_NAMES.values())
        + " | Ayat with tafkhim checked | Model time | Ran on |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for e, st in all_stats.items():
        per = f"{st['per']:.2f}%" if st["per"] is not None else "n/a"
        groups = " | ".join(f"{st['fa_group'][g]:.1f}" for g in GROUP_NAMES)
        lines.append(
            f"| {ENGINE_NAMES.get(e, e)} | {per} | {st['fa_now']:.1f} | {groups} | "
            f"{st['sifat_pct']:.0f}% | {st['inference_s']:.0f} s | {', '.join(st['devices']) or 'n/a'} |"
        )
    lines.append("")
    for e, st in all_stats.items():
        lines += engine_section(e, st)

    with open("eval-summary.md", "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines))
    if any(st["words"] == 0 for st in all_stats.values()):
        sys.exit("No words were analysed for at least one model: see the Failed list above.")


if __name__ == "__main__":
    main()
