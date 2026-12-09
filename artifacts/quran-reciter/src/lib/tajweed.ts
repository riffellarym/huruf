import { useSyncExternalStore } from "react";

/**
 * Tajweed colour coding in the style of the Dar al-Ma'rifah colour-coded
 * mushaf (red family = madd, green = ghunnah, light blue = qalqalah,
 * dark blue = heavy ra, grey = not pronounced).
 *
 * The rules themselves are never inferred here: each coloured letter comes
 * from a <tajweed class=...> tag in Quran Foundation's text_uthmani_tajweed.
 * This file only maps those class names to a colour.
 */

export type TajweedCategory =
  | "madd6"
  | "madd45"
  | "madd246"
  | "madd2"
  | "ghunnah"
  | "qalqalah"
  | "tafkhim"
  | "silent";

export interface TajweedPartLike {
  text: string;
  rule: string | null;
}

export function tajweedCategory(rule: string | null | undefined): TajweedCategory | null {
  if (!rule) return null;
  if (rule === "madda_necessary") return "madd6";
  if (rule.startsWith("madda_obligatory")) return "madd45";
  if (rule === "madda_permissible") return "madd246";
  if (rule === "madda_normal") return "madd2";
  if (
    rule === "ghunnah" ||
    rule === "idgham_ghunnah" ||
    rule === "idgham_shafawi" ||
    rule === "ikhafa" ||
    rule === "ikhafa_shafawi" ||
    rule === "iqlab"
  ) {
    return "ghunnah";
  }
  if (rule === "qalaqah" || rule === "qalqalah") return "qalqalah";
  if (rule === "tafkheem" || rule === "tafkhim") return "tafkhim";
  if (
    rule === "ham_wasl" ||
    rule === "slnt" ||
    rule === "laam_shamsiyah" ||
    rule === "idgham_wo_ghunnah" ||
    rule === "idgham_mutajanisayn" ||
    rule === "idgham_mutaqaribayn"
  ) {
    return "silent";
  }
  return null;
}

export interface TajweedLegendItem {
  category: TajweedCategory;
  label: string;
  arabic: string;
}

/** Legend order follows the printed mushaf legend. */
export const TAJWEED_LEGEND: TajweedLegendItem[] = [
  { category: "madd6", label: "Madd · 6 counts", arabic: "مد لازم" },
  { category: "madd45", label: "Madd · 4–5 counts", arabic: "مد واجب" },
  { category: "madd246", label: "Madd · 2, 4 or 6", arabic: "مد جائز" },
  { category: "madd2", label: "Madd · 2 counts", arabic: "مد طبيعي" },
  { category: "ghunnah", label: "Ghunnah · 2 counts", arabic: "غنة" },
  { category: "qalqalah", label: "Qalqalah", arabic: "قلقلة" },
  { category: "tafkhim", label: "Heavy ra", arabic: "تفخيم الراء" },
  { category: "silent", label: "Not pronounced", arabic: "لا يُلفظ" },
];

export const TAJWEED_LABEL: Record<TajweedCategory, string> = Object.fromEntries(
  TAJWEED_LEGEND.map((i) => [i.category, i.label]),
) as Record<TajweedCategory, string>;

export function categoriesIn(
  words: Array<{ tajweed?: TajweedPartLike[] | null } | { segments?: Array<{ tajweedClass: string | null }> }>,
): Set<TajweedCategory> {
  const found = new Set<TajweedCategory>();
  for (const w of words) {
    const parts =
      "tajweed" in w && w.tajweed
        ? w.tajweed.map((p) => p.rule)
        : "segments" in w && w.segments
          ? w.segments.map((s) => s.tajweedClass)
          : [];
    for (const r of parts) {
      const c = tajweedCategory(r);
      if (c) found.add(c);
    }
  }
  return found;
}

// ---- On/off preference, shared across pages ----

const STORAGE_KEY = "huruf.tajweedColors";
const listeners = new Set<() => void>();

function readPref(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

let current = typeof window === "undefined" ? true : readPref();

export function setTajweedColors(on: boolean) {
  current = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // storage unavailable: keep the in-memory value
  }
  listeners.forEach((l) => l());
}

export function useTajweedColors(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => true,
  );
  return [on, setTajweedColors];
}
