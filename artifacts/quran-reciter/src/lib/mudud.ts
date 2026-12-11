// The mudud (types of madd) of Hafs ʿan ʿAsim, with how many counts (harakat) each lasts. Example texts and
// word positions are from the Quran.com API; the single-word references were checked against the analysis
// in word mode (scripts/probe_mudud.py). Counts follow the analysis (analysis/imam.py MADD).
import type { RecitationMistake } from "@workspace/api-client-react";
import type { LessonExample } from "@/lib/lessons";

export interface MaddType {
  id: string;
  nameEn: string;
  nameAr: string;
  /** the counts a teacher accepts */
  counts: number[];
  when: string;
  how: string;
  example: LessonExample;
  /** a word or phrase to say; audio is the Quran.com word recording, when it matches the analysis */
  practice: { verseKey: string; position: number; text: string; audio: string | null } | null;
}

export const MADD_TYPES: MaddType[] = [
  {
    id: "tabii",
    nameEn: "Natural madd",
    nameAr: "المد الطبيعي",
    counts: [2],
    when: "A madd letter (ا after a fatha, و after a damma, ي after a kasra) with no hamza and no sukun after it.",
    how: "Hold the vowel for 2 counts: the length of two short vowels. Every other madd is measured against it.",
    example: { ref: "2:30", text: "قَالَ", focus: "قَالَ", note: "The alif of قَالَ: 2 counts." },
    practice: { verseKey: "2:30", position: 2, text: "قَالَ", audio: "wbw/002_030_002.mp3" },
  },
  {
    id: "badal",
    nameEn: "Badal",
    nameAr: "مد البدل",
    counts: [2],
    when: "A hamza comes before the madd letter: ءَا، أُو، إِي.",
    how: "In Hafs it is held like a natural madd: 2 counts.",
    example: { ref: "2:9", text: "ءَامَنُوا۟", focus: "ءَامَنُوا۟", note: "Hamza, then the madd: 2 counts." },
    practice: { verseKey: "2:9", position: 4, text: "ءَامَنُوا۟", audio: "wbw/002_009_004.mp3" },
  },
  {
    id: "iwad",
    nameEn: "ʿIwad",
    nameAr: "مد العوض",
    counts: [2],
    when: "You stop on a word ending in a tanween with fatha (ـًا): the tanween turns into a long a.",
    how: "Drop the n and hold the a for 2 counts: تَوَّابًا → tawwābā.",
    example: { ref: "110:3", text: "تَوَّابًۢا", focus: "تَوَّابًۢا", note: "Stopping here: tawwābā, 2 counts." },
    practice: { verseKey: "110:3", position: 7, text: "تَوَّابًۢا", audio: "wbw/110_003_007.mp3" },
  },
  {
    id: "sila_sughra",
    nameEn: "Small ṣila",
    nameAr: "الصلة الصغرى",
    counts: [2],
    when: "The pronoun هُ or هِ between two vowelled letters, with no hamza after it. The Mushaf marks it with a small و or ي (هُۥ، هِۦ).",
    how: "Lengthen the pronoun's vowel for 2 counts as you carry on to the next word. When you stop on it, there is no madd.",
    example: { ref: "84:15", text: "رَبَّهُۥ كَانَ", focus: "رَبَّهُۥ كَانَ", note: "رَبَّهُۥ joined to كَانَ: rabbahū kāna, 2 counts." },
    practice: { verseKey: "84:15", position: 3, text: "رَبَّهُۥ كَانَ", audio: null },
  },
  {
    id: "muttasil",
    nameEn: "Muttaṣil (joined)",
    nameAr: "المد الواجب المتصل",
    counts: [4, 5],
    when: "A madd letter followed by a hamza in the same word.",
    how: "Hold it 4 or 5 counts, and keep the same length every time. If you stop on the hamza, you may hold it 6.",
    example: { ref: "110:1", text: "جَآءَ", focus: "جَآءَ", note: "Madd, then a hamza in the same word: 4 or 5 counts." },
    practice: { verseKey: "110:1", position: 2, text: "جَآءَ", audio: "wbw/110_001_002.mp3" },
  },
  {
    id: "munfasil",
    nameEn: "Munfaṣil (separated)",
    nameAr: "المد الجائز المنفصل",
    counts: [4, 5],
    when: "A madd letter at the end of a word, and a hamza at the start of the next word.",
    how: "Hold it 4 or 5 counts when you join the two words (2 is also read in Hafs, by another route). On its own the word only has a natural madd.",
    example: { ref: "108:1", text: "إِنَّآ أَعْطَيْنَـٰكَ", focus: "إِنَّآ أَعْطَيْنَـٰكَ", note: "The alif of إِنَّآ before the hamza of أَعْطَيْنَـٰكَ: 4 or 5 counts." },
    practice: { verseKey: "108:1", position: 1, text: "إِنَّآ أَعْطَيْنَـٰكَ", audio: null },
  },
  {
    id: "sila_kubra",
    nameEn: "Big ṣila",
    nameAr: "الصلة الكبرى",
    counts: [4, 5],
    when: "A small ṣila followed by a hamza in the next word.",
    how: "It becomes a munfaṣil: hold it 4 or 5 counts.",
    example: { ref: "104:3", text: "مَالَهُۥٓ أَخْلَدَهُۥ", focus: "مَالَهُۥٓ أَخْلَدَهُۥ", note: "The هُۥ before the hamza of أَخْلَدَهُۥ: 4 or 5 counts." },
    practice: { verseKey: "104:3", position: 3, text: "مَالَهُۥٓ أَخْلَدَهُۥ", audio: null },
  },
  {
    id: "arid",
    nameEn: "ʿĀriḍ lis-sukūn",
    nameAr: "المد العارض للسكون",
    counts: [2, 4, 6],
    when: "A madd letter before the last letter of a word you stop on: stopping gives that letter a sukun.",
    how: "Hold it 2, 4 or 6 counts, and stay with the length you choose. If you carry on without stopping, it is a natural madd.",
    example: { ref: "1:5", text: "نَسْتَعِينُ", focus: "نَسْتَعِينُ", note: "Stopping here: nastaʿīīn, 2, 4 or 6 counts." },
    practice: { verseKey: "1:5", position: 4, text: "نَسْتَعِينُ", audio: "wbw/001_005_004.mp3" },
  },
  {
    id: "lin",
    nameEn: "Līn (soft)",
    nameAr: "مد اللين",
    counts: [2, 4, 6],
    when: "و or ي with a sukun after a fatha (ـَوْ، ـَيْ), before the last letter of a word you stop on.",
    how: "Hold the soft sound 2, 4 or 6 counts when you stop. Joined to the next word, it has no madd.",
    example: { ref: "106:1", text: "قُرَيْشٍ", focus: "قُرَيْشٍ", note: "Stopping here: qurayysh, 2, 4 or 6 counts on the ي." },
    practice: { verseKey: "106:1", position: 2, text: "قُرَيْشٍ", audio: null },
  },
  {
    id: "lazim_kalimi",
    nameEn: "Lāzim in a word",
    nameAr: "المد اللازم الكلمي",
    counts: [6],
    when: "A madd letter before a letter with a permanent sukun or a shadda, in the same word.",
    how: "Always 6 counts, whether you stop or carry on.",
    example: { ref: "1:7", text: "ٱلضَّآلِّينَ", focus: "ٱلضَّآلِّينَ", note: "The alif before the doubled ل: 6 counts." },
    practice: { verseKey: "1:7", position: 9, text: "ٱلضَّآلِّينَ", audio: "wbw/001_007_009.mp3" },
  },
  {
    id: "lazim_harfi",
    nameEn: "Lāzim in the opening letters",
    nameAr: "المد اللازم الحرفي",
    counts: [6],
    when: "In the letters that open some surahs, a letter whose name has three letters with a madd in the middle: ن ق ص ع س ل ك م.",
    how: "6 counts (ع: 4 or 6). Letters with two-letter names (ح ي ط ه ر) take 2, and alif none.",
    example: { ref: "2:1", text: "الٓمٓ", focus: "الٓمٓ", note: "Alif lāāām mīīīm: 6 counts on lām and on mīm, none on alif." },
    practice: null,
  },
];

export const maddById = (id: string) => MADD_TYPES.find((m) => m.id === id) ?? null;

export const countsLabel = (c: number[]) =>
  c.length === 1 ? `${c[0]} count${c[0] === 1 ? "" : "s"}` : c.length === 2 ? `${c[0]} or ${c[1]} counts` : `${c.slice(0, -1).join(", ")} or ${c[c.length - 1]} counts`;

/** Whether a held length (in counts) fits the rule: within half a count of an accepted length, or inside a range */
export function fitsCounts(held: number, counts: number[]) {
  const lo = Math.min(...counts) - 0.5;
  const hi = Math.max(...counts) + 0.5;
  if (counts.length === 2 && counts[1]! - counts[0]! === 1) return held >= lo && held <= hi;
  return counts.some((c) => Math.abs(held - c) <= 0.5);
}

/** Only the madd remarks, in plain words */
export function maddMistakes(mistakes: RecitationMistake[]) {
  return mistakes
    .filter((m) => m.type === "madd")
    .map((m) => ({ type: m.type, headline: "A madd wasn't held for the right length.", remark: m.remark }));
}

const MARK = /[ؐ-ًؚ-ٰٟۖ-ۭ]/;
/** Mark the madd in a word: long letters (with the vowel before them), the small alif / waw / ya, a maddah */
export function markMadd(text: string): Array<{ text: string; hit: boolean }> {
  const clusters: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i]!;
    while (i + 1 < chars.length && MARK.test(chars[i + 1]!)) c += chars[++i];
    clusters.push(c);
  }
  const hits = clusters.map((c, i) => {
    const base = c.charAt(0);
    const marks = c.slice(1);
    if (/[ٰۥۦٓ]/.test(marks) || base === "ۥ" || base === "ۦ") return true;
    if ("اوىي".includes(base) && !/[ً-ْۡ]/.test(marks) && i > 0) {
      const prev = clusters[i - 1]!;
      return (base === "ا" || base === "ى") ? prev.includes("َ") : base === "و" ? prev.includes("ُ") : prev.includes("ِ");
    }
    return false;
  });
  const out: Array<{ text: string; hit: boolean }> = [];
  clusters.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.hit === hits[i]) last.text += c;
    else out.push({ text: c, hit: hits[i]! });
  });
  return out;
}
