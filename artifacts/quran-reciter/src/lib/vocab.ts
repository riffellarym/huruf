// The vocabulary basket: Quran words a learner chose to keep, practised with spaced repetition
// (a word moves up a box each time it's answered right, and comes back less often).
import { localDate, recordActivity } from "@/lib/engagement";

export interface VocabWord {
  id: string; // verseKey:position
  word: string; // Uthmani text
  mushaf?: string; // as printed in the mushaf (KFGQPC font)
  meaning: string;
  translit?: string | null;
  verseKey: string;
  position: number;
  audioUrl?: string | null;
  addedAt: string;
  box: number; // 0..4
  due: string; // local date it's next due
  right: number;
  wrong: number;
}

const KEY = "huruf.vocab";
export const VOCAB_CHANGED = "huruf:vocab-changed";
const INTERVALS = [0, 1, 3, 7, 14]; // days until the next review, by box

export function loadVocab(): VocabWord[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as VocabWord[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function save(v: VocabWord[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(VOCAB_CHANGED));
}

export const vocabId = (verseKey: string, position: number) => `${verseKey}:${position}`;
export const hasWord = (id: string) => loadVocab().some((w) => w.id === id);

/** Meanings come with the word's own brackets and notes, e.g. "(of) the worlds"; keep them readable. */
const cleanMeaning = (m: string) => m.replace(/\s+/g, " ").trim();

export function addWord(w: { verseKey: string; position: number; word: string; mushaf?: string; meaning: string | null; translit?: string | null; audioUrl?: string | null }): boolean {
  if (!w.meaning) return false;
  const v = loadVocab();
  const id = vocabId(w.verseKey, w.position);
  if (v.some((x) => x.id === id)) return false;
  // the same word from another ayah: keep the first one
  if (v.some((x) => x.word === w.word)) return false;
  v.push({
    id,
    word: w.word,
    mushaf: w.mushaf,
    meaning: cleanMeaning(w.meaning),
    translit: w.translit ?? null,
    verseKey: w.verseKey,
    position: w.position,
    audioUrl: w.audioUrl ?? null,
    addedAt: new Date().toISOString(),
    box: 0,
    due: localDate(),
    right: 0,
    wrong: 0,
  });
  save(v);
  recordActivity("word");
  return true;
}

export function removeWord(id: string) {
  save(loadVocab().filter((w) => w.id !== id));
}

export function reviewWord(id: string, correct: boolean) {
  const v = loadVocab();
  const w = v.find((x) => x.id === id);
  if (!w) return;
  w.box = correct ? Math.min(4, w.box + 1) : 0;
  if (correct) w.right++;
  else w.wrong++;
  const d = new Date();
  d.setDate(d.getDate() + INTERVALS[w.box]!);
  w.due = localDate(d);
  save(v);
}

export const dueWords = (v = loadVocab()) => v.filter((w) => w.due <= localDate());
export const masteredCount = (v = loadVocab()) => v.filter((w) => w.box >= 4).length;

// Distractor meanings when the basket is still small: common Quran words.
const COMMON_MEANINGS = [
  "Allah", "Lord", "the day", "the people", "say", "those who", "the Book", "the earth", "the heavens",
  "mercy", "the truth", "the fire", "a garden", "the prophets", "believe", "they disbelieve", "knowing",
  "forgiving", "the hereafter", "a messenger", "his signs", "the night", "the sun", "the way", "guidance",
  "worship", "the angels", "remember", "patience", "the hearts",
];

export interface VocabQuestion {
  word: VocabWord;
  direction: "meaning" | "word"; // pick the meaning of the Arabic word, or the Arabic word for a meaning
  options: string[];
  answer: string;
}

const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};

/** Questions on the words most due, mixing both directions once the basket is big enough. */
export function buildVocabQuiz(max = 8, only?: VocabWord[]): VocabQuestion[] {
  const all = loadVocab();
  if (all.length === 0) return [];
  const pool = only ?? [...dueWords(all), ...all.filter((w) => !dueWords(all).includes(w))];
  const picked = shuffle(pool.slice(0, Math.max(max, 1) * 2)).slice(0, max);
  return picked.map((w, i) => {
    const others = all.filter((x) => x.id !== w.id);
    const reverse = others.length >= 3 && i % 3 === 2;
    if (reverse) {
      const opts = shuffle([w.word, ...shuffle(others).slice(0, 3).map((x) => x.word)]);
      return { word: w, direction: "word", options: opts, answer: w.word };
    }
    const wrong = shuffle([...new Set([...others.map((x) => x.meaning), ...COMMON_MEANINGS])].filter((m) => m !== w.meaning)).slice(0, 3);
    return { word: w, direction: "meaning", options: shuffle([w.meaning, ...wrong]), answer: w.meaning };
  });
}
