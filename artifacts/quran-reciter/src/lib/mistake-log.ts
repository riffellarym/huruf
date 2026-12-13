// A small on-device log of analysis results, used to find the learner's error patterns.
import { recordActivity } from "@/lib/engagement";
import type { AnalyzeRecitationResult } from "@workspace/api-client-react";

export type LogSource = "ayah" | "drill" | "page" | "word";

export interface LoggedMistake {
  p: number; // word position
  w: string; // word
  t: string; // mistake type
  e: string | null; // expected letter
  h: string | null; // heard letter
}

export interface LogEntry {
  at: string;
  verseKey: string;
  source: LogSource;
  wordCount: number;
  mistakes: LoggedMistake[];
}

const KEY = "huruf.mistakeLog";
const MAX_ENTRIES = 400;
const CHANGED = "huruf:mistake-log-changed";

export function loadLog(): LogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LogEntry[]) : [];
  } catch {
    return [];
  }
}

/** Record one analysis result (unfiltered). Safe to call anywhere; never throws. */
export function logAnalysis(result: AnalyzeRecitationResult | null | undefined, source: LogSource): void {
  if (!result || result.status !== "ok" || !result.words?.length) return;
  try {
    const entry: LogEntry = {
      at: new Date().toISOString(),
      verseKey: result.verseKey,
      source,
      wordCount: result.words.length,
      mistakes: result.words.flatMap((w) =>
        w.mistakes.map((m) => ({ p: w.position, w: w.word, t: m.type, e: m.expectedLetter, h: m.heardLetter })),
      ),
    };
    const log = [...loadLog(), entry].slice(-MAX_ENTRIES);
    localStorage.setItem(KEY, JSON.stringify(log));
    window.dispatchEvent(new Event(CHANGED));
    recordActivity("recitation", { perfect: entry.mistakes.length === 0 });
  } catch {
    /* storage unavailable or full: patterns are a bonus, never block recitation */
  }
}

export function clearLog(): void {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    /* storage unavailable */
  }
}

export const LOG_CHANGED_EVENT = CHANGED;
