import rawMakharij from "@data/makharij.json";

export interface MakhrajPoint {
  id: number;
  region: string;
  name_ar: string;
  name_en: string;
  letters: string[];
  note?: string;
  tip_en: string;
  confused_with: string[];
}

export const MAKHARIJ: MakhrajPoint[] = rawMakharij as MakhrajPoint[];

export interface ArabicLetterInfo {
  letter: string;
  nameAr: string;
  nameEn: string;
  makhrajId: number;
}

export const ARABIC_LETTERS: ArabicLetterInfo[] = [
  { letter: "ا", nameAr: "ألف", nameEn: "Alif (Madd)", makhrajId: 1 },
  { letter: "ء", nameAr: "همزة", nameEn: "Hamzah", makhrajId: 2 },
  { letter: "ب", nameAr: "باء", nameEn: "Bāʾ", makhrajId: 16 },
  { letter: "ت", nameAr: "تاء", nameEn: "Tāʾ", makhrajId: 12 },
  { letter: "ث", nameAr: "ثاء", nameEn: "Thāʾ", makhrajId: 14 },
  { letter: "ج", nameAr: "جيم", nameEn: "Jīm", makhrajId: 7 },
  { letter: "ح", nameAr: "حاء", nameEn: "Ḥāʾ", makhrajId: 3 },
  { letter: "خ", nameAr: "خاء", nameEn: "Khāʾ", makhrajId: 4 },
  { letter: "د", nameAr: "دال", nameEn: "Dāl", makhrajId: 12 },
  { letter: "ذ", nameAr: "ذال", nameEn: "Dhāl", makhrajId: 14 },
  { letter: "ر", nameAr: "راء", nameEn: "Rāʾ", makhrajId: 11 },
  { letter: "ز", nameAr: "زاي", nameEn: "Zāy", makhrajId: 13 },
  { letter: "س", nameAr: "سين", nameEn: "Sīn", makhrajId: 13 },
  { letter: "ش", nameAr: "شين", nameEn: "Shīn", makhrajId: 7 },
  { letter: "ص", nameAr: "صاد", nameEn: "Ṣād", makhrajId: 13 },
  { letter: "ض", nameAr: "ضاد", nameEn: "Ḍād", makhrajId: 8 },
  { letter: "ط", nameAr: "طاء", nameEn: "Ṭāʾ", makhrajId: 12 },
  { letter: "ظ", nameAr: "ظاء", nameEn: "Ẓāʾ", makhrajId: 14 },
  { letter: "ع", nameAr: "عين", nameEn: "ʿAyn", makhrajId: 3 },
  { letter: "غ", nameAr: "غين", nameEn: "Ghayn", makhrajId: 4 },
  { letter: "ف", nameAr: "فاء", nameEn: "Fāʾ", makhrajId: 15 },
  { letter: "ق", nameAr: "قاف", nameEn: "Qāf", makhrajId: 5 },
  { letter: "ك", nameAr: "كاف", nameEn: "Kāf", makhrajId: 6 },
  { letter: "ل", nameAr: "لام", nameEn: "Lām", makhrajId: 9 },
  { letter: "م", nameAr: "ميم", nameEn: "Mīm", makhrajId: 16 },
  { letter: "ن", nameAr: "نون", nameEn: "Nūn", makhrajId: 10 },
  { letter: "ه", nameAr: "هاء", nameEn: "Hāʾ", makhrajId: 2 },
  { letter: "و", nameAr: "واو", nameEn: "Wāw", makhrajId: 16 },
  { letter: "ي", nameAr: "ياء", nameEn: "Yāʾ", makhrajId: 7 },
];

// The 11 common confusion pairs from the specification
export const CONFUSION_PAIRS: Array<[string, string]> = [
  ["ح", "ه"],
  ["ع", "ء"],
  ["ق", "ك"],
  ["ص", "س"],
  ["ض", "د"],
  ["ط", "ت"],
  ["ظ", "ذ"],
  ["ث", "س"],
  ["ذ", "ز"],
  ["خ", "ه"],
  ["غ", "ر"],
];

export function getMakhrajById(id: number): MakhrajPoint | undefined {
  return MAKHARIJ.find((m) => m.id === id);
}

export function getConfusedLetters(letter: string): string[] {
  const base = extractBaseLetter(letter);
  if (!base) return [];
  const results = new Set<string>();
  for (const [a, b] of CONFUSION_PAIRS) {
    if (a === base) results.add(b);
    if (b === base) results.add(a);
  }
  return Array.from(results);
}

const PHONEME_NORMALIZE: Record<string, string> = {
  "أ": "ء",
  "إ": "ء",
  "ؤ": "ء",
  "ئ": "ء",
  "آ": "ا",
  "ٱ": "ا",
  "ٰ": "ا",
  "ى": "ي",
  "ۦ": "ي",
  "ۥ": "و",
  "ة": "ت",
  "ں": "ن",
  "۾": "م",
};

const ARABIC_BASE_SET = new Set(ARABIC_LETTERS.map((l) => l.letter));

export function extractBaseLetter(raw: string | null | undefined): string | null {
  if (!raw) return null;
  for (const ch of raw) {
    const mapped = PHONEME_NORMALIZE[ch] ?? ch;
    if (ARABIC_BASE_SET.has(mapped)) {
      return mapped;
    }
  }
  return null;
}

export function getLetterInfo(letter: string | null | undefined): ArabicLetterInfo | null {
  const base = extractBaseLetter(letter);
  if (!base) return null;
  return ARABIC_LETTERS.find((l) => l.letter === base) ?? null;
}

export function getMakhrajForLetter(letter: string | null | undefined): MakhrajPoint | null {
  const info = getLetterInfo(letter);
  if (!info) return null;
  return getMakhrajById(info.makhrajId) ?? null;
}

export interface TajweedRuleGuide {
  title: string;
  arabicTitle: string;
  summary: string;
  howTo: string;
}

export const TAJWEED_RULES: Record<"madd" | "ghunnah" | "qalqalah", TajweedRuleGuide> = {
  madd: {
    title: "Madd (Vowel Elongation)",
    arabicTitle: "المد",
    summary:
      "Madd means stretching a long vowel (ا, و, or ي) smoothly for the required number of counts—usually 2, 4, or 6—without breaking your breath or changing pitch abruptly.",
    howTo:
      "Count steady beats with your own recitation pace: 2 counts for a natural madd, 4–5 when followed by a hamzah (ء), and 6 for a necessary madd. Keep matching madds the same length.",
  },
  ghunnah: {
    title: "Ghunnah (Nasal Hum)",
    arabicTitle: "الغنة",
    summary:
      "Ghunnah is a warm, resonant humming sound that flows through the nasal passage (Al-Khayshum) for 2 full counts on ن or م with a shaddah, and during ikhfa, iqlab, or idgham with ghunnah.",
    howTo:
      "Hold the nasal hum steadily for 2 counts—if you lightly pinch your nose, the sound should stop. For ikhfa, hide the ن without touching the tongue tip to the gums.",
  },
  qalqalah: {
    title: "Qalqalah (Echoing Bounce)",
    arabicTitle: "القلقلة",
    summary:
      "Qalqalah is a crisp, light echoing bounce given to the five letters ق ط ب ج د (memorised as قُطْبُ جَدٍّ) whenever they carry a sukoon or you stop on them.",
    howTo:
      "Close the articulation point completely and release it cleanly with a quick bounce—without adding a full vowel (fatha, kasra, or damma) after the letter.",
  },
};
