// Challenge section: hard words, verses, madd, partial idgham and heavy/light ra.
// Data: data/challenges.json (bundled, like the drills). Progress stays on this device.

import type { AnalyzeRecitationResult } from "@workspace/api-client-react";
import rawChallenges from "@data/challenges.json";

export type ChallengeCategory = "words" | "verses" | "mudud" | "idgham" | "ra";
export type RaGroup = "heavy" | "light" | "both";

export interface ChallengeItem {
  id: string;
  category: ChallengeCategory;
  sub?: RaGroup;
  /** Words or phrases to focus on. Empty = the whole ayah is the challenge. */
  targets: string[];
  /** Ayat to recite, in order (e.g. ["11:41", "11:42"]). */
  refs: string[];
  context?: string;
  note?: string;
}

export interface ChallengeData {
  source: string;
  items: ChallengeItem[];
}

export const CATEGORIES: Array<{ id: ChallengeCategory; label: string; arabic: string; blurb: string }> = [
  { id: "words", label: "Hard words", arabic: "كلمات صعبة", blurb: "Long or unusual words that are easy to stumble on." },
  { id: "verses", label: "Hard verses", arabic: "آيات صعبة", blurb: "Sakt, ishmam, imala, tashil and verses that test everything." },
  { id: "mudud", label: "Difficult madd", arabic: "مدود صعبة", blurb: "Long madd: opening letters, madd lazim and long verses." },
  { id: "idgham", label: "Partial idgham", arabic: "الإدغام الناقص", blurb: "Merging a letter while keeping a trace of the first one." },
  { id: "ra", label: "Heavy & light ra", arabic: "تفخيم الراء وترقيقها", blurb: "When ra is heavy, light, or either when stopping." },
];

export const RA_GROUPS: Array<{ id: RaGroup; label: string; arabic: string }> = [
  { id: "heavy", label: "Heavy ra", arabic: "تفخيم" },
  { id: "light", label: "Light ra", arabic: "ترقيق" },
  { id: "both", label: "Both allowed when stopping", arabic: "يجوز الوجهان عند الوقف" },
];

export const CHALLENGES: ChallengeData = rawChallenges as ChallengeData;

export const challengeById = (id: string | null | undefined): ChallengeItem | undefined =>
  id ? CHALLENGES.items.find((c) => c.id === id) : undefined;

// ---- Finding the target words inside an ayah ----
// The lists and the Uthmani text spell some letters differently (full vs small alef,
// hamza seats, tatweel), so words are compared by their letter skeleton.

const ARABIC_LETTER = /[ء-ؿف-ي]/;

export function skeleton(text: string): string {
  const t = text
    .replace(/[ٱأإآاء]/g, "")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي");
  let out = "";
  for (const ch of t) if (ARABIC_LETTER.test(ch)) out += ch;
  return out;
}

// Letters only, keeping hamza and alif spellings: used to choose between words with the same
// skeleton (e.g. أَعْجَمِيًّا and ءَا۬عْجَمِىٌّ in 41:44).
const MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\s]/g;
const light = (t: string) => t.replace(MARKS, "");

function levenshtein(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length]!;
}

function findPhrase(words: string[], target: string): [number, number] | null {
  const tsk = skeleton(target);
  if (!tsk) return null;
  const sk = words.map(skeleton);
  const lt = light(target);
  let best: { span: number; dist: number; at: [number, number] } | null = null;
  for (let i = 0; i < words.length; i++) {
    let acc = "";
    for (let j = i; j < words.length; j++) {
      acc += sk[j];
      // allow a joined prefix (و ف ب ل) on the first word, e.g. وَنُذُرِ for نُذُرِ
      if (acc.includes(tsk) && (acc.endsWith(tsk) || j === i)) {
        const span = j - i;
        const dist = levenshtein(light(words.slice(i, j + 1).join(" ")), lt);
        if (!best || span < best.span || (span === best.span && dist < best.dist)) best = { span, dist, at: [i, j] };
        break;
      }
      if (acc.length > tsk.length + 3) break;
    }
  }
  return best ? best.at : null;
}

/** Indexes (into `words`) of the words that make up any of the targets. */
export function findTargetIndexes(words: string[], targets: string[]): Set<number> {
  const found = new Set<number>();
  for (const target of targets) {
    let hits: Array<[number, number]> = [];
    const whole = findPhrase(words, target);
    if (whole) hits = [whole];
    else {
      // a sakt phrase can run across two ayat: match its words one by one
      const parts = target.split(/\s+/).filter((p) => skeleton(p));
      if (parts.length > 1) {
        hits = parts.map((p) => findPhrase(words, p)).filter((h): h is [number, number] => h !== null);
      }
    }
    for (const [a, b] of hits) for (let k = a; k <= b; k++) found.add(k);
  }
  return found;
}

/** One listed ayah: words as matched (Uthmani) and as shown (mushaf spelling), same order. */
export interface AyahWords {
  ref: string;
  match: string[];
  shown: string[];
}

/**
 * The mushaf spelling of a target phrase, taken from the listed ayat (the challenge
 * lists are only a guide to the right words). A sakt phrase that runs across two
 * ayat is found word by word. Returns null if the words aren't found.
 */
export function phraseInAyat(target: string, ayat: AyahWords[]): string | null {
  for (const a of ayat) {
    const span = findPhrase(a.match, target);
    if (span) return a.shown.slice(span[0], span[1] + 1).join(" ");
  }
  const parts = target.split(/\s+/).filter((p) => skeleton(p));
  if (parts.length > 1) {
    const found = parts.map((p) => phraseInAyat(p, ayat));
    if (found.every((f): f is string => f !== null)) return found.join(" ");
  }
  return null;
}

// ---- Progress (on this device) ----

export interface ChallengeProgressEntry {
  attempts: number;
  /** Verse keys recited with every target word correct. */
  passedRefs: string[];
  mastered: boolean;
  lastAt: string;
}
export type ChallengeProgress = Record<string, ChallengeProgressEntry>;

const KEY = "huruf.challenges";

export function loadChallengeProgress(): ChallengeProgress {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as ChallengeProgress;
  } catch {
    return {};
  }
}

function save(p: ChallengeProgress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // storage unavailable: progress lasts for this visit only
  }
}

/**
 * Record one analysed recitation of `verseKey` for a challenge. It passes when every
 * focus word (or, for whole-ayah challenges, every word) has no mistake. The challenge
 * is mastered once every listed ayah has passed.
 */
export function recordChallengeAttempt(
  item: ChallengeItem,
  verseKey: string,
  analysis: AnalyzeRecitationResult,
  focusPositions: Set<number>,
): { passed: boolean; mastered: boolean; progress: ChallengeProgress } {
  const words = analysis.words.filter((w) => focusPositions.size === 0 || focusPositions.has(w.position));
  const passed = words.length > 0 && words.every((w) => w.status === "correct");
  const progress = loadChallengeProgress();
  const prev = progress[item.id] ?? { attempts: 0, passedRefs: [], mastered: false, lastAt: "" };
  const passedRefs = passed && !prev.passedRefs.includes(verseKey) ? [...prev.passedRefs, verseKey] : prev.passedRefs;
  const mastered = item.refs.every((r) => passedRefs.includes(r));
  progress[item.id] = { attempts: prev.attempts + 1, passedRefs, mastered, lastAt: new Date().toISOString() };
  save(progress);
  return { passed, mastered, progress };
}

export const practiceHref = (item: ChallengeItem, ref = item.refs[0]) =>
  `/?verse=${ref}&challenge=${encodeURIComponent(item.id)}`;
