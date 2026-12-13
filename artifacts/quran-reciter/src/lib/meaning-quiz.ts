// Meaning quizzes for the ayah track: one per surah lesson. Progress in "huruf.meaningQuiz".
import { PASS_RATIO } from "@/lib/foundation-tracks";

export interface MeaningResult {
  best: number;
  total: number;
  passedAt?: string;
}
const KEY = "huruf.meaningQuiz";
export const MEANING_CHANGED = "huruf:meaning-changed";

export function loadMeaning(): Record<string, MeaningResult> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, MeaningResult>;
  } catch {
    return {};
  }
}

export const meaningPassMark = (total: number) => Math.ceil(total * PASS_RATIO);

/** Saves a result; returns true when this is the first pass. */
export function saveMeaning(surah: number, score: number, total: number): boolean {
  const all = loadMeaning();
  const prev = all[surah];
  const passed = score >= meaningPassMark(total);
  all[surah] = {
    best: Math.max(prev?.best ?? 0, score),
    total,
    passedAt: prev?.passedAt ?? (passed ? new Date().toISOString() : undefined),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(MEANING_CHANGED));
  return passed && !prev?.passedAt;
}
