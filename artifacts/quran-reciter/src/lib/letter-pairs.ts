// Similar letters: pairs that are easy to mix up, their qualities (sifat), tips, and short ayat
// with both letters (picked from the Quran.com API by scripts/pair_examples.py).
import raw from "@data/letter-pairs.json";
import type { RecitationMistake } from "@workspace/api-client-react";
import { extractBaseLetter } from "@/lib/makharij";

export interface LetterSifat {
  breath: "hams" | "jahr";
  flow: "shidda" | "tawassut" | "rakhawa";
  height: "istila" | "istifal";
  press: "itbaq" | "infitah";
  ease: "idhlaq" | "ismat";
  extra: string[];
}

export interface LetterPair {
  a: string;
  b: string;
  difference: string;
  tips: string[];
  ayat: string[];
}

const data = raw as { sifat: Record<string, LetterSifat>; pairs: LetterPair[] };
export const SIFAT = data.sifat;
export const PAIRS = data.pairs;

export const pairId = (p: { a: string; b: string }) => `${p.a}-${p.b}`;
export const pairById = (id: string | undefined | null) => {
  const s = decodeURIComponent(id ?? "");
  return PAIRS.find((p) => pairId(p) === s || `${p.b}-${p.a}` === s) ?? null;
};
export const pairsFor = (letter: string) => PAIRS.filter((p) => p.a === letter || p.b === letter);
export const pairOf = (x: string, y: string) => PAIRS.find((p) => (p.a === x && p.b === y) || (p.a === y && p.b === x)) ?? null;

/** The quality rows, each with its plain-English meaning */
export const SIFA_ROWS: Array<{ key: Exclude<keyof LetterSifat, "extra">; label: string; values: Record<string, { name: string; arabic: string; meaning: string }> }> = [
  {
    key: "breath",
    label: "Breath",
    values: {
      hams: { name: "Hams", arabic: "همس", meaning: "breath flows out with the letter" },
      jahr: { name: "Jahr", arabic: "جهر", meaning: "breath is held back; the voice is strong" },
    },
  },
  {
    key: "flow",
    label: "Sound",
    values: {
      shidda: { name: "Shidda", arabic: "شدة", meaning: "the sound stops completely" },
      tawassut: { name: "Tawassut", arabic: "توسط", meaning: "the sound half stops" },
      rakhawa: { name: "Rakhawa", arabic: "رخاوة", meaning: "the sound flows; you can hold it" },
    },
  },
  {
    key: "height",
    label: "Tongue height",
    values: {
      istila: { name: "Isti'la", arabic: "استعلاء", meaning: "the back of the tongue rises: heavy" },
      istifal: { name: "Istifal", arabic: "استفال", meaning: "the tongue stays low: light" },
    },
  },
  {
    key: "press",
    label: "Tongue press",
    values: {
      itbaq: { name: "Itbaq", arabic: "إطباق", meaning: "the tongue presses against the palate" },
      infitah: { name: "Infitah", arabic: "انفتاح", meaning: "the tongue stays apart from the palate" },
    },
  },
  {
    key: "ease",
    label: "Ease",
    values: {
      idhlaq: { name: "Idhlaq", arabic: "إذلاق", meaning: "said lightly at the tip of the tongue or lips" },
      ismat: { name: "Ismat", arabic: "إصمات", meaning: "said with more effort" },
    },
  },
];

export const EXTRA_SIFA: Record<string, { name: string; arabic: string; meaning: string }> = {
  safir: { name: "Safir", arabic: "صفير", meaning: "a whistle" },
  qalqalah: { name: "Qalqalah", arabic: "قلقلة", meaning: "a bounce when it has a sukoon" },
  lin: { name: "Lin", arabic: "لين", meaning: "soft and easy when it has a sukoon after a fatha" },
  inhiraf: { name: "Inhiraf", arabic: "انحراف", meaning: "the sound bends away from its place" },
  takrir: { name: "Takrir", arabic: "تكرير", meaning: "the tongue tends to trill; tap it once" },
  tafashshi: { name: "Tafashshi", arabic: "تفشي", meaning: "the air spreads across the mouth" },
  istitala: { name: "Istitala", arabic: "استطالة", meaning: "the sound stretches along the side of the tongue" },
  ghunnah: { name: "Ghunnah", arabic: "غنة", meaning: "a nasal sound" },
};

const HAMZA = new Set(["ء", "أ", "إ", "ؤ", "ئ"]);
const baseOf = (s: string | null | undefined) => {
  const b = extractBaseLetter(s) ?? "";
  return HAMZA.has(b) ? "ء" : b;
};

/** Only the mistakes on one letter, in plain words. */
export function mistakesOnLetter(mistakes: RecitationMistake[], letter: string, partner?: string) {
  return mistakes
    .filter((m) => baseOf(m.expectedLetter) === letter)
    .map((m) => {
      const heard = baseOf(m.heardLetter);
      let headline: string;
      switch (m.type) {
        case "wrong letter":
          headline =
            heard && heard === partner
              ? `You said ${heard} instead of ${letter}: the mix-up this page is about.`
              : heard
                ? `You said ${heard} instead of ${letter}.`
                : `${letter} came out as a different letter.`;
          break;
        case "dropped":
          headline = `${letter} wasn't heard.`;
          break;
        case "wrong vowel":
          headline = `The vowel on ${letter} came out differently.`;
          break;
        case "tafkhim":
          headline = `${letter} needs to be heavier.`;
          break;
        case "tarqiq":
          headline = `${letter} needs to be lighter.`;
          break;
        case "qalqalah":
          headline = `The bounce (qalqalah) on ${letter} is missing.`;
          break;
        default:
          headline = `${letter}: ${m.type}.`;
      }
      return { type: m.type, headline, remark: m.remark };
    });
}
