// Tajweed lessons (data/lessons.json, bundled). Examples were checked against the
// Uthmani text of each ayah; `text` is the exact mushaf text, `focus` what to highlight.

import rawLessons from "@data/lessons.json";

export type Tone =
  | "plain"
  | "ghunnah"
  | "silent"
  | "qalqalah"
  | "tafkhim"
  | "madd2"
  | "madd45"
  | "madd246"
  | "madd6";

export type Diagram =
  | {
      type: "tree";
      root: string;
      rootLabel?: string;
      branches: Array<{ label: string; arabic: string; letters: string; how: string; tone: Tone }>;
    }
  | { type: "table"; columns: string[]; rows: string[][] }
  | { type: "bars"; unit: string; items: Array<{ label: string; value: number | number[]; tone: Tone }> }
  | { type: "areas"; items: Array<{ name: string; arabic: string; letters: string; note: string }> }
  | {
      type: "paths";
      title: string;
      items: Array<{ label: string; arabic: string; ok: boolean; steps: string[] }>;
    }
  | { type: "signs"; items: Array<{ sign: string; label: string; tone: Tone }> };

export interface LessonExample {
  ref: string;
  text: string;
  focus: string;
  note: string;
}

export interface Lesson {
  id: string;
  number: number;
  title: string;
  arabic: string;
  summary: string;
  points: string[];
  diagram: Diagram;
  examples: LessonExample[];
  links: Array<{ href: string; label: string }>;
  sources: string[];
}

const data = rawLessons as unknown as { note: string; lessons: Lesson[] };

export const LESSONS: Lesson[] = data.lessons;
export const LESSONS_NOTE: string = data.note;
export const lessonById = (id: string | null | undefined) => (id ? LESSONS.find((l) => l.id === id) : undefined);

export const exampleHref = (lesson: Lesson, ex: LessonExample) =>
  `/?verse=${ex.ref}&lesson=${encodeURIComponent(lesson.id)}&focus=${encodeURIComponent(ex.focus)}`;
