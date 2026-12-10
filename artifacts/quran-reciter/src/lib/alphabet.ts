// The Arabic alphabet module: each letter's shapes, sound, makhraj and Quran examples.
// Quran words and ayat were picked from the Quran.com API (scripts/alphabet_examples.py);
// word audio is Quran.com's public word-by-word recording.
import raw from "@data/alphabet.json";

export type LetterLevel = "easy" | "care" | "new";

export interface AlphabetWord {
  verseKey: string;
  position: number;
  text: string;
  audio: string;
}

export interface AlphabetLetter {
  letter: string;
  nameAr: string;
  nameEn: string;
  translit: string;
  level: LetterLevel;
  makhrajId: number;
  english: string;
  steps: string[];
  feel: string;
  confusedWith: string[];
  name: { verseKey: string; text: string; audio: string; label: string } | null;
  words: AlphabetWord[];
  ayat: string[];
}

export const ALPHABET: AlphabetLetter[] = raw as AlphabetLetter[];

export const LEVEL_LABEL: Record<LetterLevel, string> = {
  easy: "Easy",
  care: "Needs care",
  new: "New sound",
};

export const LEVEL_HINT: Record<LetterLevel, string> = {
  easy: "This sound exists in English.",
  care: "Close to an English sound, but easy to get slightly wrong.",
  new: "No English equivalent: a new sound to learn.",
};

export const letterBySlug = (slug: string | undefined | null) =>
  ALPHABET.find((l) => l.letter === decodeURIComponent(slug ?? "")) ?? null;

export const wordAudioUrl = (path: string) => (/^https?:/.test(path) ? path : `https://audio.qurancdn.com/${path.replace(/^\/+/, "")}`);

// These six letters never join to the letter after them.
const NON_JOINING = new Set(["ا", "د", "ذ", "ر", "ز", "و"]);
const TATWEEL = "ـ";

export interface LetterForms {
  alone: string;
  start: string;
  middle: string;
  end: string;
  joinsNext: boolean;
}

export function letterForms(letter: string): LetterForms {
  const joinsNext = !NON_JOINING.has(letter) && letter !== "ء";
  if (letter === "ء") return { alone: "ء", start: "أ", middle: "ـئـ", end: "ـأ", joinsNext: false };
  return {
    alone: letter,
    start: joinsNext ? letter + TATWEEL : letter,
    middle: TATWEEL + letter + (joinsNext ? TATWEEL : ""),
    end: TATWEEL + letter,
    joinsNext,
  };
}

const MARK = /[ؐ-ًؚ-ٰٟۖ-ۭ]/;
const HAMZA_FORMS = new Set(["ء", "أ", "إ", "ؤ", "ئ"]);

/** Split a word into pieces, marking the target letter (with its vowel marks) so it can be coloured. */
export function markLetter(text: string, letter: string): Array<{ text: string; hit: boolean }> {
  const out: Array<{ text: string; hit: boolean }> = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    let piece = chars[i]!;
    while (i + 1 < chars.length && MARK.test(chars[i + 1]!)) piece += chars[++i];
    const base = piece.charAt(0);
    const hit = letter === "ء" ? HAMZA_FORMS.has(base) : base === letter;
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += piece;
    else out.push({ text: piece, hit });
  }
  return out;
}
