import { lessonById } from "@/lib/lessons";

export interface LessonLink {
  href: string;
  label: string;
}

interface MistakeLike {
  type: string;
  remark?: string | null;
  expectedLetter?: string | null;
}

const NOON_RULE = /ikhf|iqlab|idgh|izh|إخفاء|إقلاب|إدغام|إظهار/i;
// Only "shafawi" marks a meem rule: remarks like iqlab mention a mim but are noon rules.
const MEEM_RULE = /shafaw|شفو/i;

const baseLetter = (s: string | null | undefined) => (s ?? "").replace(/[^\u0621-\u064A]/g, "").charAt(0);

/** The lesson(s) to review for a mistake, most relevant first. */
export function lessonsForMistake(m: MistakeLike): LessonLink[] {
  const ids: string[] = [];
  const letter = baseLetter(m.expectedLetter);
  switch (m.type) {
    case "madd":
      ids.push("madd");
      break;
    case "qalqalah":
      ids.push("qalqalah");
      break;
    case "ghunnah": {
      // noon/meem with shadda → ghunnah lesson; a noon or meem sakinah rule → its own lesson
      const remark = m.remark ?? "";
      if (NOON_RULE.test(remark)) ids.push(MEEM_RULE.test(remark) ? "meem" : "noon");
      else ids.push("ghunnah");
      break;
    }
    case "tafkhim":
    case "tarqiq":
      // the lam of the name Allah is taught in the lam lesson
      ids.push(letter === "ل" ? "lam" : "tafkhim");
      break;
    case "wrong letter":
      ids.push("makharij", "sifat");
      break;
    default:
      break;
  }
  const links: LessonLink[] = [];
  if (m.type === "wrong letter" && letter) {
    links.push({ href: `/lessons/letters?letter=${encodeURIComponent(letter)}`, label: `Letters & Makharij: ${letter}` });
  }
  for (const id of ids) {
    const lesson = lessonById(id);
    if (lesson) links.push({ href: `/lessons/${lesson.id}`, label: lesson.title });
  }
  return links;
}

/** Lessons for all of a word's mistakes, without repeats. */
export function lessonsForMistakes(ms: MistakeLike[]): LessonLink[] {
  const seen = new Set<string>();
  return ms.flatMap(lessonsForMistake).filter((l) => !seen.has(l.href) && seen.add(l.href));
}
