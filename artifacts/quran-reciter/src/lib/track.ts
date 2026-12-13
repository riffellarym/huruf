// Recitation learning track: Level 1 corrects اللحن الجلي (clear mistakes),
// Level 2 adds اللحن الخفي (hidden mistakes: tajweed). Progress stays on the device.
import type { AnalyzeRecitationResult } from "@workspace/api-client-react";
import { recordActivity } from "@/lib/engagement";

export type TrackLevel = 1 | 2;

/** Clear mistakes (اللحن الجلي): they change a letter, a vowel or a word. */
export const JALI_TYPES = new Set(["wrong letter", "wrong vowel", "dropped", "added", "skipped word"]);

export interface TrackLesson {
  surah: number;
  nameSimple: string;
  nameArabic: string;
  ayat: number;
}

/** Short surahs, in the order beginners usually learn them. Same lessons in both levels. */
export const LESSONS: TrackLesson[] = [
  { surah: 1, nameSimple: "Al-Fatihah", nameArabic: "الفاتحة", ayat: 7 },
  { surah: 112, nameSimple: "Al-Ikhlas", nameArabic: "الإخلاص", ayat: 4 },
  { surah: 113, nameSimple: "Al-Falaq", nameArabic: "الفلق", ayat: 5 },
  { surah: 114, nameSimple: "An-Nas", nameArabic: "الناس", ayat: 6 },
  { surah: 108, nameSimple: "Al-Kawthar", nameArabic: "الكوثر", ayat: 3 },
  { surah: 103, nameSimple: "Al-Asr", nameArabic: "العصر", ayat: 3 },
];

export const LEVELS: Record<TrackLevel, { title: string; titleAr: string; summary: string; checks: string[]; passRule: string }> = {
  1: {
    title: "Clear mistakes",
    titleAr: "اللحن الجلي",
    summary: "Get every letter, vowel and word right. Tajweed comments are hidden at this level so you can focus. Transliteration is there for the first three surahs, then only as a peek.",
    checks: ["Wrong letter (e.g. ه instead of ح)", "Wrong vowel (fatha, kasra, damma, sukoon)", "A sound dropped or added", "A word skipped"],
    passRule: "Pass an ayah by reciting it with no clear mistakes.",
  },
  2: {
    title: "Hidden mistakes",
    titleAr: "اللحن الخفي",
    summary: "Now the tajweed: the finer rules that make recitation beautiful and correct. No transliteration: you read the Arabic.",
    checks: ["Madd: holding vowels for the right count", "Ghunnah, ikhfa, idgham and iqlab", "Qalqalah on ق ط ب ج د", "Tafkhim and tarqiq (heavy and light letters)"],
    passRule: "Pass an ayah by reciting it with no clear or hidden mistakes.",
  },
};

/** Keep only what the level checks, and recompute each word's status. */
export function filterForLevel(
  analysis: AnalyzeRecitationResult | null,
  level: TrackLevel | null,
): AnalyzeRecitationResult | null {
  if (!analysis || level !== 1) return analysis;
  return {
    ...analysis,
    words: analysis.words.map((w) => {
      const mistakes = w.mistakes.filter((m) => JALI_TYPES.has(m.type));
      if (mistakes.length === w.mistakes.length) return w;
      const status = mistakes.length === 0
        ? "correct"
        : mistakes.some((m) => m.type === "skipped word") ? "missed" : "wrong";
      return { ...w, mistakes, status };
    }),
  };
}

/** True when the (already filtered) analysis has no mistakes left. */
export function isPass(analysis: AnalyzeRecitationResult | null): boolean {
  return Boolean(analysis && analysis.status === "ok" && analysis.words.length > 0 && analysis.words.every((w) => w.status === "correct"));
}

// ---- Progress ----

export interface TrackProgress {
  passed: Record<TrackLevel, Record<string, "ai" | "teacher">>; // verseKey -> how it was passed
  level2Unlocked: boolean;
}

const KEY = "huruf.track";
const EMPTY: TrackProgress = { passed: { 1: {}, 2: {} }, level2Unlocked: false };

export function loadProgress(): TrackProgress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(EMPTY);
    const p = JSON.parse(raw) as Partial<TrackProgress>;
    return { passed: { 1: p.passed?.[1] ?? {}, 2: p.passed?.[2] ?? {} }, level2Unlocked: Boolean(p.level2Unlocked) };
  } catch {
    return structuredClone(EMPTY);
  }
}

function save(p: TrackProgress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

export function markPassed(level: TrackLevel, verseKey: string, how: "ai" | "teacher"): TrackProgress {
  const p = loadProgress();
  const isNew = !p.passed[level][verseKey];
  p.passed[level][verseKey] = p.passed[level][verseKey] === "ai" ? "ai" : how;
  if (isNew) queueMicrotask(() => recordActivity("ayah"));
  if (level === 1 && levelComplete(p, 1)) p.level2Unlocked = true;
  save(p);
  return p;
}

export function unlockLevel2(): TrackProgress {
  const p = loadProgress();
  p.level2Unlocked = true;
  save(p);
  return p;
}

export function resetProgress(): TrackProgress {
  save(structuredClone(EMPTY));
  return structuredClone(EMPTY);
}

export const lessonVerses = (l: TrackLesson) => Array.from({ length: l.ayat }, (_, i) => `${l.surah}:${i + 1}`);
export const totalVerses = LESSONS.reduce((n, l) => n + l.ayat, 0);

export function passedCount(p: TrackProgress, level: TrackLevel, lesson?: TrackLesson): number {
  const keys = lesson ? lessonVerses(lesson) : LESSONS.flatMap(lessonVerses);
  return keys.filter((k) => p.passed[level][k]).length;
}

export function levelComplete(p: TrackProgress, level: TrackLevel): boolean {
  return passedCount(p, level) === totalVerses;
}

/** The next ayah to work on after `verseKey` in the track (or null at the end). */
export function nextVerse(verseKey: string): string | null {
  const all = LESSONS.flatMap(lessonVerses);
  const i = all.indexOf(verseKey);
  return i >= 0 && i < all.length - 1 ? all[i + 1]! : null;
}

export const trackUrl = (level: TrackLevel, verseKey: string) => `/?verse=${verseKey}&level=${level}`;

// ---- Transliteration fades as the learner moves up ----

/**
 * "on": shown (first lessons of Level 1); "peek": hidden, can be shown briefly (later Level 1 lessons);
 * "off": not available (Level 2), so the learner reads the Arabic script.
 * Outside the learning track, transliteration stays a free choice ("on").
 */
export type TranslitPolicy = "on" | "peek" | "off";
export function translitPolicy(level: TrackLevel | null, verseKey: string): TranslitPolicy {
  if (!level) return "on";
  if (level === 2) return "off";
  const surah = Number(verseKey.split(":")[0]);
  const i = LESSONS.findIndex((l) => l.surah === surah);
  return i >= 0 && i < 3 ? "on" : "peek";
}
