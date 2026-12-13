// What a 5-minute session holds, from where the learner is:
// a new lesson when the next level hasn't been read, practice when there's something to review, or both.
import {
  FOUNDATION_TRACKS,
  buildQuiz,
  levelCleared,
  levelProgress,
  levelUnlocked,
  loadFoundation,
  type FoundationLevel,
  type FoundationTrack,
  type QuizQuestion,
} from "@/lib/foundation-tracks";
import { buildVocabQuiz, dueWords, loadVocab, type VocabQuestion } from "@/lib/vocab";

export const FLASH_SECONDS = 5 * 60;

export interface FlashPlan {
  mode: "lesson" | "practice" | "both";
  lesson: { track: FoundationTrack; level: FoundationLevel } | null;
  /** the level being worked on (lesson read, quiz not passed yet) */
  current: { track: FoundationTrack; level: FoundationLevel } | null;
  review: Array<{ track: FoundationTrack; level: FoundationLevel }>;
  vocabDue: number;
  summary: string;
}

export type FlashItem =
  | { kind: "foundation"; q: QuizQuestion; track: FoundationTrack; level: FoundationLevel }
  | { kind: "vocab"; q: VocabQuestion };

const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};

export function planFlash(): FlashPlan {
  const s = loadFoundation();
  // the next level to work on: in a track already started, else Letters
  const next = (t: FoundationTrack) => {
    const i = t.levels.findIndex((l, n) => levelUnlocked(s, t, n) && !levelCleared(levelProgress(s, t.id, l.id)));
    return i >= 0 ? { track: t, level: t.levels[i]! } : null;
  };
  const started = FOUNDATION_TRACKS.filter((t) => Object.keys(s[t.id] ?? {}).length > 0);
  const nextUp = [...started, ...FOUNDATION_TRACKS].map(next).find(Boolean) ?? null;
  const lessonRead = nextUp ? Boolean(levelProgress(s, nextUp.track.id, nextUp.level.id).lesson) : false;
  const lesson = nextUp && !lessonRead ? nextUp : null;
  const current = nextUp && lessonRead ? nextUp : null;
  const review = FOUNDATION_TRACKS.flatMap((t) => t.levels.filter((l) => levelCleared(levelProgress(s, t.id, l.id))).map((level) => ({ track: t, level })));
  const vocabDue = dueWords(loadVocab()).length;
  const somethingToPractise = review.length > 0 || vocabDue > 0 || current !== null;

  const mode: FlashPlan["mode"] = lesson && somethingToPractise ? "both" : lesson ? "lesson" : "practice";
  const parts = [
    lesson && `a new lesson (${lesson.track.title}: ${lesson.level.title})`,
    current && `practice on ${current.track.title}: ${current.level.title}`,
    review.length > 0 && `a review of ${review.length} level${review.length > 1 ? "s" : ""} you've cleared`,
    vocabDue > 0 && `${vocabDue} word${vocabDue > 1 ? "s" : ""} from your basket`,
  ].filter(Boolean) as string[];
  return { mode, lesson, current, review, vocabDue, summary: parts.join(", ") };
}

/** Enough questions to fill the time, mixing the current level, reviews and words. */
export function flashItems(plan: FlashPlan): FlashItem[] {
  const fromLevel = (x: { track: FoundationTrack; level: FoundationLevel }, n: number): FlashItem[] =>
    buildQuiz(x.track.id, x.level)
      .filter((q) => !q.hold) // timed madd holds need the full quiz screen
      .slice(0, n)
      .map((q) => ({ kind: "foundation", q, track: x.track, level: x.level }));

  const main = plan.lesson ?? plan.current;
  const a = main ? fromLevel(main, 8) : [];
  const b = shuffle(plan.review).slice(0, 3).flatMap((r) => fromLevel(r, 4));
  const c: FlashItem[] = buildVocabQuiz(6).map((q) => ({ kind: "vocab", q }));
  // interleave so every kind comes up early
  const out: FlashItem[] = [];
  const lists = [a, shuffle(b), c].filter((l) => l.length);
  while (lists.some((l) => l.length)) for (const l of lists) if (l.length) out.push(l.shift()!);
  return out.slice(0, 24);
}
