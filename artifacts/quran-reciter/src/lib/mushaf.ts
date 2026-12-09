// Quran text is shown in the King Fahd Complex (KFGQPC) Hafs font, which is made for
// Quran Foundation's text_qpc_hafs spelling (sent by the API as `textMushaf`).
// Other Quran text in the app (words returned by the analysis, saved reviews, lesson
// data) uses the Tanzil-style Uthmani spelling, which has a few marks the font has no
// place for (they show as a dotted circle). toMushaf rewrites those marks the way the
// KFGQPC text writes them.

/** Tanzil-style Uthmani → the KFGQPC spelling of the same marks. Only for Tanzil-style
 * text: KFGQPC text uses U+0652 for the silent-letter zero, which this would change. */
export function toMushaf(text: string): string {
  if (!text) return text;
  return text
    .replace(/ْ/g, "ۡ") // sukun: KFGQPC's jazm shape
    .replace(/۟/g, "ْ") // silent letter: KFGQPC's round zero
    .replace(/۫/g, "۬")
    .replace(/ۣ/g, "ۜ")
    .replace(/ـ(?=ٰ)/g, "");
}

/** The word as printed in the mushaf: the API's textMushaf, else the Uthmani text adjusted. */
export function mushafOf(w: { textMushaf?: string | null; textUthmani: string }): string {
  return w.textMushaf || toMushaf(w.textUthmani);
}
