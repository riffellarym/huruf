// Tajweed lessons (data/lessons.json, bundled). Examples were checked against the
// Uthmani text of each ayah; `text` is the exact mushaf text, `focus` what to highlight.

import rawLessons from "@data/lessons.json";

export type Tone =
  | "plain"
  | "ok"
  | "no"
  | "ghunnah"
  | "silent"
  | "qalqalah"
  | "tafkhim"
  | "madd2"
  | "madd45"
  | "madd246"
  | "madd6";

/** A flowchart step: a yes/no question, or an outcome (end of the path). */
export type FlowNode =
  | { q: string; qa?: string; yes: FlowNode; no: FlowNode }
  | { out: string; arabic?: string; detail?: string; tone: Tone };

export interface MindBranch {
  label: string;
  arabic?: string;
  tone: Tone;
  leaves: Array<{ t: string; a?: string }>;
}

export type Diagram =
  | { type: "flow"; title?: string; start: string; startArabic?: string; node: FlowNode; notes?: string[] }
  | { type: "mindmap"; title?: string; center: string; centerArabic?: string; branches: MindBranch[] };

/** A memory trick. Classical (Arabic) — how: "first" = the first letter of each word spells
 * the letters; "all" = every letter of the phrase is one of them; "note" = a reminder line.
 * "english" = an English memory aid made for HURUF; `initials` maps capitalised word starts
 * to the Arabic letter or rule they stand for. */
export interface LessonTrick {
  phrase: string;
  letters: string;
  how: "first" | "all" | "note" | "english";
  initials?: Array<[string, string]>;
  meaning: string;
  source: string;
}

export interface LessonExample {
  ref: string;
  text: string;
  focus: string;
  note: string;
}

/** A mark in the mushaf that tells the reader how to pronounce (اصطلاحات الضبط). */
export interface LessonSign {
  /** The mark, on its letter or on a tatweel, in the mushaf's (KFGQPC) spelling. */
  shape: string;
  name: string;
  arabic: string;
  means: string;
  /** Example words exactly as Quran Foundation's mushaf text (text_qpc_hafs) writes them. */
  example: string;
  ref: string;
}

export interface Lesson {
  id: string;
  number: number;
  title: string;
  arabic: string;
  summary: string;
  points: string[];
  diagrams: Diagram[];
  examples: LessonExample[];
  tricks: LessonTrick[];
  signs?: LessonSign[];
  links: Array<{ href: string; label: string }>;
  sources: string[];
}

const data = rawLessons as unknown as { note: string; lessons: Lesson[] };

export const LESSONS: Lesson[] = data.lessons;
export const LESSONS_NOTE: string = data.note;
export const lessonById = (id: string | null | undefined) => (id ? LESSONS.find((l) => l.id === id) : undefined);

export const exampleHref = (lesson: Lesson, ex: LessonExample) =>
  `/?verse=${ex.ref}&lesson=${encodeURIComponent(lesson.id)}&focus=${encodeURIComponent(ex.focus)}`;
