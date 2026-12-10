// Finds patterns in the learner's logged mistakes and turns them into practice recommendations.
// Rule-based and transparent: every recommendation says which mistakes it comes from.
import { extractBaseLetter, getMakhrajForLetter } from "@/lib/makharij";
import type { LogEntry } from "@/lib/mistake-log";
import drills from "@data/drills.json";
import { lessonById } from "@/lib/lessons";

export const JALI = new Set(["wrong letter", "wrong vowel", "dropped", "added", "skipped word"]);
const MIN_ATTEMPTS = 3; // fewer results than this: too early to call anything a pattern
const MIN_COUNT = 2; // a pattern needs at least this many occurrences

export interface Link {
  label: string;
  href: string;
}

export interface Recommendation {
  id: string;
  kind: "clear" | "tajweed";
  title: string;
  why: string;
  steps: string[];
  links: Link[];
  count: number;
}

export interface Patterns {
  attempts: number;
  words: number;
  firstAt: string | null;
  enoughData: boolean;
  totalMistakes: number;
  clearPer100: number;
  tajweedPer100: number;
  byType: { type: string; count: number; per100: number }[];
  confusions: { expected: string; heard: string; count: number; words: string[]; verses: string[] }[];
  regions: { region: string; count: number; letters: string[] }[];
  stickyWords: { verseKey: string; word: string; count: number }[];
  trend: { earlier: number; recent: number; direction: "better" | "worse" | "steady" } | null;
  recommendations: Recommendation[];
}

const practiceLink = (verseKey: string): Link => ({ label: `Recite ${verseKey} again`, href: `/?verse=${verseKey}` });
const lessonLink = (id: string): Link[] => {
  const l = lessonById(id);
  return l ? [{ label: `Lesson: ${l.title}`, href: `/lessons/${l.id}` }] : [];
};
const TAJWEED_LESSONS: Record<string, string[]> = {
  madd: ["madd"],
  ghunnah: ["ghunnah", "noon", "meem"],
  qalqalah: ["qalqalah"],
  tafkhim: ["tafkhim"],
  tarqiq: ["tafkhim", "lam"],
};

const per100 = (n: number, words: number) => (words ? Math.round((1000 * n) / words) / 10 : 0);

const REGION_LABEL: Record<string, string> = {
  "Al-Halq (Throat)": "Throat letters",
  "Al-Lisan (Tongue)": "Tongue letters",
  "Ash-Shafatan (Lips)": "Lip letters",
  "Al-Jawf (Oral & Throat Cavity)": "Long vowels (madd letters)",
  "Al-Khayshum (Nasal Passage)": "Nasal sounds (ghunnah)",
};

const TAJWEED_ADVICE: Record<string, { title: string; steps: string[]; drillRule?: string }> = {
  madd: {
    title: "Vowel lengths (madd)",
    steps: [
      "Play Al-Husary at 0.75× and count the beats on each long vowel with your fingers.",
      "Natural madd is 2 counts; when a hamza or sukoon follows, it gets longer. Hold it the same length every time it repeats.",
      "Record again and compare your lengths with his using Compare.",
    ],
  },
  ghunnah: {
    title: "Nasal sound (ghunnah, ikhfa, idgham, iqlab)",
    steps: [
      "Hum through your nose on نّ and مّ for about 2 counts; pinch your nose briefly to feel the sound stop.",
      "Listen for the hidden ن (ikhfa) and the merged ن (idgham) in Al-Husary's recitation at 0.75×.",
      "Record the ayah again, focusing only on the nasal sounds.",
    ],
  },
  qalqalah: {
    title: "Echo on ق ط ب ج د (qalqalah)",
    steps: [
      "When ق ط ب ج د have sukoon, release them with a light bounce, without adding a vowel.",
      "The bounce is strongest when you stop on the letter at the end of an ayah.",
      "Do the qalqalah drills below, then re-recite.",
    ],
    drillRule: "qalqalah",
  },
  tafkhim: {
    title: "Heavy letters (tafkhim)",
    steps: [
      "Raise the back of your tongue for خ ص ض غ ط ق ظ so the sound is full and deep.",
      "Contrast pairs slowly: سَ / صَ, تَ / طَ, دَ / ضَ, ذَ / ظَ.",
      "Re-recite the words below and listen for the full sound.",
    ],
  },
  tarqiq: {
    title: "Light letters (tarqiq)",
    steps: [
      "Keep the tongue low for light letters, even next to heavy ones.",
      "ر is light with a kasra; the ل of Allah is light after a kasra (بِسْمِ ٱللَّهِ).",
      "Re-recite the words below, keeping them light and clear.",
    ],
  },
};

export function findPatterns(log: LogEntry[]): Patterns {
  const attempts = log.length;
  const words = log.reduce((n, e) => n + e.wordCount, 0);
  const all = log.flatMap((e) => e.mistakes.map((m) => ({ ...m, verseKey: e.verseKey })));
  const clear = all.filter((m) => JALI.has(m.t));
  const tajweed = all.filter((m) => !JALI.has(m.t));

  // Mistake types
  const typeCounts = new Map<string, number>();
  for (const m of all) typeCounts.set(m.t, (typeCounts.get(m.t) ?? 0) + 1);
  const byType = [...typeCounts.entries()]
    .map(([type, count]) => ({ type, count, per100: per100(count, words) }))
    .sort((a, b) => b.count - a.count);

  // Letter confusions (wrong letter: said X instead of Y)
  const conf = new Map<string, { expected: string; heard: string; count: number; words: Set<string>; verses: Set<string> }>();
  for (const m of clear) {
    if (m.t !== "wrong letter") continue;
    const e = extractBaseLetter(m.e);
    const h = extractBaseLetter(m.h);
    if (!e || !h || e === h) continue;
    const k = `${e}>${h}`;
    const c = conf.get(k) ?? { expected: e, heard: h, count: 0, words: new Set<string>(), verses: new Set<string>() };
    c.count += 1;
    c.words.add(m.w);
    c.verses.add(m.verseKey);
    conf.set(k, c);
  }
  const confusions = [...conf.values()]
    .map((c) => ({ ...c, words: [...c.words].slice(0, 4), verses: [...c.verses].slice(0, 3) }))
    .sort((a, b) => b.count - a.count);

  // Makhraj regions of the letters that went wrong
  const reg = new Map<string, { count: number; letters: Set<string> }>();
  for (const m of clear) {
    if (m.t !== "wrong letter" && m.t !== "dropped") continue;
    const letter = extractBaseLetter(m.e);
    const mk = getMakhrajForLetter(letter);
    if (!letter || !mk) continue;
    const r = reg.get(mk.region) ?? { count: 0, letters: new Set<string>() };
    r.count += 1;
    r.letters.add(letter);
    reg.set(mk.region, r);
  }
  const regions = [...reg.entries()]
    .map(([region, r]) => ({ region, count: r.count, letters: [...r.letters] }))
    .sort((a, b) => b.count - a.count);

  // Words flagged in several separate attempts
  const sticky = new Map<string, { verseKey: string; word: string; attempts: Set<number> }>();
  log.forEach((e, i) => {
    for (const m of e.mistakes) {
      const k = `${e.verseKey}#${m.p}`;
      const s = sticky.get(k) ?? { verseKey: e.verseKey, word: m.w, attempts: new Set<number>() };
      s.attempts.add(i);
      sticky.set(k, s);
    }
  });
  const stickyWords = [...sticky.values()]
    .map((s) => ({ verseKey: s.verseKey, word: s.word, count: s.attempts.size }))
    .filter((s) => s.count >= MIN_COUNT)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  // Trend: mistakes per 100 words, older half vs newer half
  let trend: Patterns["trend"] = null;
  if (attempts >= 6) {
    const mid = Math.floor(attempts / 2);
    const rate = (es: LogEntry[]) =>
      per100(es.reduce((n, e) => n + e.mistakes.length, 0), es.reduce((n, e) => n + e.wordCount, 0));
    const earlier = rate(log.slice(0, mid));
    const recent = rate(log.slice(mid));
    const diff = recent - earlier;
    trend = { earlier, recent, direction: Math.abs(diff) < 2 ? "steady" : diff < 0 ? "better" : "worse" };
  }

  const enoughData = attempts >= MIN_ATTEMPTS;
  const recommendations: Recommendation[] = [];
  if (enoughData) {
    // 1. Letter confusions (clear mistakes come first, as in the learning track)
    for (const c of confusions.filter((c) => c.count >= MIN_COUNT).slice(0, 3)) {
      recommendations.push({
        id: `conf-${c.expected}-${c.heard}`,
        kind: "clear",
        count: c.count,
        title: `${c.expected} said like ${c.heard}`,
        why: `${c.count} times you said ${c.heard} where the ayah has ${c.expected}, e.g. in ${c.words.join("، ")}.`,
        steps: [
          `Open both letters and compare where each one comes from (its makhraj).`,
          `Say the pair slowly with a fatha, ${c.expected}َ then ${c.heard}َ, ten times, feeling the difference.`,
          `Then say each with all three vowels: ${c.expected}َ ${c.expected}ِ ${c.expected}ُ.`,
          `Re-recite the ayat where it happened.`,
        ],
        links: [
          { label: `Makhraj of ${c.expected}`, href: `/lessons/letters?letter=${encodeURIComponent(c.expected)}` },
          { label: `Makhraj of ${c.heard}`, href: `/lessons/letters?letter=${encodeURIComponent(c.heard)}` },
          ...lessonLink("sifat"),
          ...c.verses.map(practiceLink),
        ],
      });
    }

    // 2. A whole makhraj region going wrong (only if not already covered by one confusion)
    const topRegion = regions[0];
    if (topRegion && topRegion.count >= 3 && topRegion.letters.length >= 2) {
      const label = REGION_LABEL[topRegion.region] ?? topRegion.region;
      recommendations.push({
        id: `region-${topRegion.region}`,
        kind: "clear",
        count: topRegion.count,
        title: label,
        why: `${topRegion.count} of your letter mistakes are on ${label.toLowerCase()} (${topRegion.letters.join(" ")}).`,
        steps: [
          `Go through the ${label.toLowerCase()} on the Letters page, in order from deepest to closest to the lips.`,
          `Say each one with a sukoon after a hamza (أَحْ، أَعْ…) to hear its own sound clearly.`,
          `Practise the ayat in the Learning track, Level 1.`,
        ],
        links: [
          { label: "Letters & makharij", href: `/lessons/letters?letter=${encodeURIComponent(topRegion.letters[0]!)}` },
          ...lessonLink("makharij"),
          { label: "Learning track, Level 1", href: "/track" },
          ...[
            ...new Set(
              clear
                .filter((m) => (m.t === "wrong letter" || m.t === "dropped") && topRegion.letters.includes(extractBaseLetter(m.e) ?? ""))
                .map((m) => m.verseKey),
            ),
          ]
            .slice(0, 2)
            .map(practiceLink),
        ],
      });
    }

    // 3. Other clear mistakes
    const count = (t: string) => typeCounts.get(t) ?? 0;
    // The ayat where a kind of mistake happened, to practise on
    const versesOf = (types: string[], n = 2) =>
      [...new Set(clear.filter((m) => types.includes(m.t)).map((m) => m.verseKey))].slice(0, n).map(practiceLink);
    if (count("wrong vowel") >= MIN_COUNT) {
      recommendations.push({
        id: "vowels",
        kind: "clear",
        count: count("wrong vowel"),
        title: "Short vowels (harakat)",
        why: `${count("wrong vowel")} times a fatha, kasra, damma or sukoon came out differently.`,
        steps: [
          "Play the ayah at 0.75× and follow each word as it highlights.",
          "Tap single words to hear them, and repeat them one at a time.",
          "Recite slowly, reading every vowel sign before you say the word.",
        ],
        links: versesOf(["wrong vowel"]),
      });
    }
    if (count("dropped") + count("added") >= MIN_COUNT) {
      recommendations.push({
        id: "dropped-added",
        kind: "clear",
        count: count("dropped") + count("added"),
        title: "Dropped or added sounds",
        why: `${count("dropped")} sounds were dropped and ${count("added")} were added.`,
        steps: [
          "Recite word by word, pausing briefly between words.",
          "Watch for letters with sukoon and shadda: each needs its own clear sound.",
          "Use Compare to hear your recording right after Al-Husary's.",
        ],
        links: versesOf(["dropped", "added"]),
      });
    }
    if (count("skipped word") >= MIN_COUNT) {
      recommendations.push({
        id: "skipped",
        kind: "clear",
        count: count("skipped word"),
        title: "Skipped words",
        why: `${count("skipped word")} words weren't heard in your recordings.`,
        steps: [
          "Recite along with Al-Husary while the words highlight.",
          "Split long ayat in two: record the first half, then the second.",
          "Keep your eyes on the text rather than reciting from memory for now.",
        ],
        links: versesOf(["skipped word"]),
      });
    }

    // 4. Tajweed (hidden mistakes)
    for (const [type, advice] of Object.entries(TAJWEED_ADVICE)) {
      const n = count(type);
      if (n < MIN_COUNT) continue;
      const examples = [...new Set(tajweed.filter((m) => m.t === type).map((m) => m.w))].slice(0, 4);
      const verses = [...new Set(tajweed.filter((m) => m.t === type).map((m) => m.verseKey))].slice(0, 2);
      const drillLinks = advice.drillRule
        ? (drills as { id: string; rule: string; title_en: string }[])
            .filter((d) => d.rule.startsWith(advice.drillRule!))
            .map((d) => ({ label: `Drill: ${d.title_en}`, href: `/drills/${d.id}` }))
        : [];
      recommendations.push({
        id: `tajweed-${type}`,
        kind: "tajweed",
        count: n,
        title: advice.title,
        why: `${n} remarks on ${type}${examples.length ? `, e.g. in ${examples.join("، ")}` : ""}.`,
        steps: advice.steps,
        links: [...(TAJWEED_LESSONS[type] ?? []).flatMap(lessonLink), ...drillLinks, ...verses.map(practiceLink)],
      });
    }
  }

  // Clear mistakes first, then by how often
  recommendations.sort((a, b) => (a.kind === b.kind ? b.count - a.count : a.kind === "clear" ? -1 : 1));

  return {
    attempts,
    words,
    firstAt: log[0]?.at ?? null,
    enoughData,
    totalMistakes: all.length,
    clearPer100: per100(clear.length, words),
    tajweedPer100: per100(tajweed.length, words),
    byType,
    confusions,
    regions,
    stickyWords,
    trend,
    recommendations,
  };
}
