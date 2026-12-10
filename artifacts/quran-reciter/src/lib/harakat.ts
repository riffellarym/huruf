// Harakat (vowel marks): what each looks like, how it sounds, and Quran words that show it.
// Words were picked from the Quran.com API by scripts/harakat_examples.py.
import raw from "@data/harakat.json";
import type { RecitationMistake } from "@workspace/api-client-react";

export interface Haraka {
  id: string;
  nameAr: string;
  nameEn: string;
  mark: string;
  group: "short" | "sukun" | "shadda" | "tanween" | "long";
  looks: string;
  sound: string;
  mouth: string;
  mushaf: string;
  chars: string[];
  words: Array<{ verseKey: string; position: number; text: string; audio: string }>;
}

export const HARAKAT: Haraka[] = raw as Haraka[];

export const GROUP_LABEL: Record<Haraka["group"], string> = {
  short: "Short vowels",
  sukun: "No vowel",
  shadda: "Doubled letter",
  tanween: "Tanween (-n endings)",
  long: "Long vowels",
};

const MARK = /[ؐ-ًؚ-ٰٟۖ-ࣰۭ-ࣲ]/;
const LONG_BEFORE: Record<string, string> = { long_a: "َ", long_u: "ُ", long_i: "ِ" };

/** Split a word into letter clusters (letter + its marks), marking the ones that show this haraka. */
export function markHaraka(text: string, h: Haraka): Array<{ text: string; hit: boolean }> {
  const clusters: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i]!;
    while (i + 1 < chars.length && MARK.test(chars[i + 1]!)) c += chars[++i];
    clusters.push(c);
  }
  const hits = clusters.map(() => false);
  clusters.forEach((c, i) => {
    if (h.group === "long" && h.id !== "dagger_alif") {
      // the long letter and the vowel before it
      if (h.chars.includes(c.charAt(0)) && !MARK.test(c.slice(1, 2) || "x") && i > 0 && clusters[i - 1]!.includes(LONG_BEFORE[h.id]!)) {
        hits[i] = true;
        hits[i - 1] = true;
      }
    } else if ([...c.slice(1)].some((m) => h.chars.includes(m))) {
      hits[i] = true;
    }
  });
  const out: Array<{ text: string; hit: boolean }> = [];
  clusters.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.hit === hits[i]) last.text += c;
    else out.push({ text: c, hit: hits[i]! });
  });
  return out;
}

/** The vowel mistakes in a word, in plain words (other kinds of remark are left out). */
export function vowelMistakes(mistakes: RecitationMistake[]) {
  return mistakes
    .filter((m) => ["wrong vowel", "dropped", "added", "madd"].includes(m.type))
    .map((m) => ({
      type: m.type,
      headline:
        m.type === "wrong vowel"
          ? `A vowel came out differently${m.expectedLetter ? ` on ${m.expectedLetter}` : ""}.`
          : m.type === "madd"
            ? "A long vowel wasn't held for the right length."
            : m.type === "dropped"
              ? `A sound was dropped${m.expectedLetter ? `: ${m.expectedLetter}` : ""}.`
              : `An extra sound was added${m.heardLetter ? `: ${m.heardLetter}` : ""}.`,
      remark: m.remark,
    }));
}

/** A letter with every mark, for the "try it on a letter" row */
export const onLetter = (letter: string, h: Haraka) =>
  h.group === "long" && h.id !== "dagger_alif" ? letter + h.mark : letter + (h.id === "dagger_alif" ? "َٰ" : h.mark);
