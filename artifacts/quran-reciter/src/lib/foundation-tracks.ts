import { celebrate, recordActivity } from "@/lib/engagement";
// Foundation learning tracks: Letters, Harakat and Similar letters. Each level is a group of items
// with three steps: lesson → practice (say a Quran word for each item) → quiz (pass to unlock the next).
import { ALPHABET, letterBySlug, letterForms, type AlphabetLetter } from "@/lib/alphabet";
import { HARAKAT, markHaraka, onLetter, type Haraka } from "@/lib/harakat";
import { PAIRS, SIFAT, SIFA_ROWS, EXTRA_SIFA, pairById, pairId, type LetterPair } from "@/lib/letter-pairs";
import { MAKHARIJ, getMakhrajById } from "@/lib/makharij";
import type { RecitationMistake } from "@workspace/api-client-react";
import { toMushaf } from "@/lib/mushaf";
import { MADD_TYPES, countsLabel, maddById, maddMistakes, markMadd, type MaddType } from "@/lib/mudud";
import { vowelMistakes } from "@/lib/harakat";

export type FoundationTrackId = "letters" | "harakat" | "mudud" | "pairs";

export interface FoundationLevel {
  id: string;
  title: string;
  subtitle: string;
  /** letters, haraka ids or pair ids */
  items: string[];
}

export interface FoundationTrack {
  id: FoundationTrackId;
  title: string;
  description: string;
  levels: FoundationLevel[];
}

export const FOUNDATION_TRACKS: FoundationTrack[] = [
  {
    id: "letters",
    title: "Letters",
    description: "The 29 letters in six groups, from the sounds English already has to the ones it doesn't.",
    levels: [
      { id: "l1", title: "Lips and long vowels", subtitle: "Sounds English already has", items: ["ا", "و", "ي", "ب", "م", "ف"] },
      { id: "l2", title: "The tip of the tongue", subtitle: "Behind the upper teeth", items: ["ت", "د", "ن", "ل", "ر"] },
      { id: "l3", title: "Whistles and the middle of the tongue", subtitle: "س ز and their neighbours", items: ["س", "ز", "ش", "ج"] },
      { id: "l4", title: "Between the teeth, and ك", subtitle: "Like “th” in English", items: ["ث", "ذ", "ك"] },
      { id: "l5", title: "The throat", subtitle: "Six sounds from deep to high", items: ["ء", "ه", "ع", "ح", "غ", "خ"] },
      { id: "l6", title: "Heavy letters", subtitle: "The back of the tongue rises", items: ["ص", "ض", "ط", "ظ", "ق"] },
    ],
  },
  {
    id: "harakat",
    title: "Harakat",
    description: "The vowel marks: short vowels, no vowel, doubled letters, -n endings and long vowels.",
    levels: [
      { id: "h1", title: "Short vowels", subtitle: "Fatha, kasra, damma", items: ["fatha", "kasra", "damma"] },
      { id: "h2", title: "Sukun and shadda", subtitle: "No vowel, and doubled letters", items: ["sukun", "shadda"] },
      { id: "h3", title: "Tanween", subtitle: "The -an, -in, -un endings", items: ["tanween_fath", "tanween_kasr", "tanween_damm"] },
      { id: "h4", title: "Long vowels", subtitle: "ا و ي and the small alif", items: ["long_a", "long_u", "long_i", "dagger_alif"] },
    ],
  },
  {
    id: "mudud",
    title: "Mudud",
    description: "Every kind of madd and how many counts it lasts, then short vowels against long ones.",
    levels: [
      { id: "m1", title: "Two counts", subtitle: "Natural madd, badal, ʿiwad, small ṣila", items: ["tabii", "badal", "iwad", "sila_sughra"] },
      { id: "m2", title: "Before a hamza", subtitle: "Muttaṣil, munfaṣil, big ṣila: 4 or 5", items: ["muttasil", "munfasil", "sila_kubra"] },
      { id: "m3", title: "Before a sukun", subtitle: "ʿĀriḍ and līn (2, 4, 6), lāzim (6)", items: ["arid", "lin", "lazim_kalimi", "lazim_harfi"] },
      { id: "m4", title: "Short or long?", subtitle: "Harakat against mudud", items: ["fatha", "long_a", "kasra", "long_i", "damma", "long_u"] },
    ],
  },
  {
    id: "pairs",
    title: "Similar letters",
    description: "Letters that are easy to mix up, in three groups.",
    levels: [
      { id: "p1", title: "Throat pairs", subtitle: "ح ه ع ء خ غ", items: ["ح-ه", "ح-خ", "ع-ء", "خ-غ"] },
      { id: "p2", title: "Heavy or light", subtitle: "The same place, one is heavy", items: ["س-ص", "ت-ط", "د-ض", "ذ-ظ", "ق-ك"] },
      { id: "p3", title: "Teeth and tongue", subtitle: "Where the tongue goes", items: ["ث-س", "ذ-ز", "د-ذ", "ث-ف", "ض-ظ"] },
    ],
  },
];

export const trackById = (id: string | undefined) => FOUNDATION_TRACKS.find((t) => t.id === id) ?? null;

// ---------- Practice items ----------

export interface PracticeItem {
  key: string;
  /** what the feedback is about */
  kind: "letter" | "haraka" | "madd";
  /** for anything but a letter: what to colour, what to check, how feedback names it */
  highlight?: (text: string) => Array<{ text: string; hit: boolean }>;
  check?: (mistakes: RecitationMistake[]) => Array<{ type: string; headline: string; remark: string }>;
  subject?: string;
  /** the label on its button */
  badge?: string;
  letter: string;
  partner?: string;
  haraka?: Haraka;
  title: string;
  words: Array<{ verseKey: string; position: number; text: string; audio: string | null }>;
}

const letterItem = (l: AlphabetLetter, partner?: string, keyPrefix = ""): PracticeItem => ({
  key: keyPrefix + l.letter,
  kind: "letter",
  letter: l.letter,
  partner,
  title: l.nameEn,
  words: l.words.map((w) => ({ verseKey: w.verseKey, position: w.position, text: w.text, audio: w.audio })),
});

export function practiceItems(track: FoundationTrackId, level: FoundationLevel): PracticeItem[] {
  if (track === "letters") return level.items.map((x) => letterItem(letterBySlug(x)!));
  const harakaItem = (id: string): PracticeItem => {
    const h = HARAKAT.find((x) => x.id === id)!;
    return {
      key: id, kind: "haraka", letter: h.mark, haraka: h, title: h.nameEn, words: h.words,
      highlight: (t) => markHaraka(t, h), check: vowelMistakes, subject: "the vowels", badge: onLetter("ب", h),
    };
  };
  if (track === "harakat") return level.items.map(harakaItem);
  if (track === "mudud") {
    if (level.id === "m4") return level.items.map(harakaItem);
    return level.items
      .map((id) => maddById(id)!)
      .filter((m) => m.practice)
      .map((m) => ({
        key: m.id, kind: "madd", letter: "ا", title: `${m.nameEn}: ${countsLabel(m.counts)}`, words: [m.practice!],
        highlight: markMadd, check: maddMistakes, subject: "the madd", badge: m.nameAr.replace(/^المد\s|^مد\s/, ""),
      }));
  }
  return level.items.flatMap((id) => {
    const p = pairById(id)!;
    return [letterItem(letterBySlug(p.a)!, p.b, `${id}:`), letterItem(letterBySlug(p.b)!, p.a, `${id}:`)];
  });
}

// ---------- Progress ----------

export interface LevelProgress {
  lesson?: boolean;
  practised?: Record<string, { at: string; clean: boolean }>;
  quiz?: { best: number; total: number; passedAt?: string };
}
type Store = Partial<Record<FoundationTrackId, Record<string, LevelProgress>>>;
const KEY = "huruf.foundationTracks";
export const FOUNDATION_CHANGED = "huruf:foundation-changed";

export function loadFoundation(): Store {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Store;
  } catch {
    return {};
  }
}
function save(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(FOUNDATION_CHANGED));
}
export function updateLevel(track: FoundationTrackId, level: string, fn: (p: LevelProgress) => LevelProgress) {
  const s = loadFoundation();
  const t = { ...(s[track] ?? {}) };
  const before = t[level] ?? {};
  const after = fn(before);
  t[level] = after;
  save({ ...s, [track]: t });

  // streaks, badges and congratulations
  const practised = (p: LevelProgress) => Object.keys(p.practised ?? {}).length;
  if (!before.lesson && after.lesson) recordActivity("lesson");
  if (practised(after) > practised(before)) recordActivity("practice");
  if (after.quiz && after.quiz !== before.quiz) {
    const newlyCleared = !levelCleared(before) && levelCleared(after);
    const tr = trackById(track);
    const trackDone = Boolean(newlyCleared && tr && tr.levels.every((l) => (l.id === level ? after : t[l.id] ?? {}).quiz?.passedAt));
    recordActivity(newlyCleared ? "level" : "quiz", { trackComplete: trackDone });
    if (newlyCleared && tr) {
      const lv = tr.levels.find((l) => l.id === level);
      celebrate({
        kind: "progress",
        title: trackDone ? `${tr.title} track complete` : "Level cleared",
        body: trackDone ? "You finished every level. Mabrook!" : `${lv?.title ?? "Level"} is done. The next level is open.`,
      });
    }
  }
}
export function resetFoundation(track: FoundationTrackId) {
  const s = loadFoundation();
  delete s[track];
  save(s);
}

export const PASS_RATIO = 0.8;
export const levelProgress = (s: Store, track: FoundationTrackId, level: string): LevelProgress => s[track]?.[level] ?? {};
export const practiceDone = (p: LevelProgress, items: PracticeItem[]) => items.filter((i) => p.practised?.[i.key]).length;
export const levelCleared = (p: LevelProgress) => Boolean(p.quiz?.passedAt);
export function levelUnlocked(s: Store, t: FoundationTrack, index: number) {
  return index === 0 || levelCleared(levelProgress(s, t.id, t.levels[index - 1]!.id));
}
export type StepState = "todo" | "done";
export function stepsOf(track: FoundationTrackId, level: FoundationLevel, p: LevelProgress) {
  const items = practiceItems(track, level);
  return {
    lesson: p.lesson ? "done" : "todo",
    practice: practiceDone(p, items) >= items.length ? "done" : "todo",
    quiz: p.quiz?.passedAt ? "done" : "todo",
    practisedCount: practiceDone(p, items),
    practiceTotal: items.length,
  } as const;
}

// ---------- Quizzes ----------

export interface QuizOption {
  label: string;
  arabic?: boolean;
}
export interface QuizQuestion {
  id: string;
  prompt: string;
  /** a big Arabic display shown with the prompt */
  show?: string;
  /** a description shown with the prompt */
  note?: string;
  /** a timed question: hold a button for as many counts as the madd lasts */
  hold?: { counts: number[]; beatMs: number };
  audio?: string;
  options: QuizOption[];
  correct: number;
  explain: string;
}

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};
/** Options from the right answer plus distractors (unique, shuffled). */
function options(correct: QuizOption, pool: QuizOption[], n = 4): { options: QuizOption[]; correct: number } {
  const seen = new Set([correct.label]);
  const others = shuffle(pool).filter((o) => !seen.has(o.label) && seen.add(o.label)).slice(0, n - 1);
  const all = shuffle([correct, ...others]);
  return { options: all, correct: all.findIndex((o) => o.label === correct.label) };
}

function letterQuestions(letters: AlphabetLetter[]): QuizQuestion[] {
  const pool = (exclude: string) => {
    // distractors: the level's letters first, then the rest of the alphabet
    const rest = shuffle(ALPHABET.filter((l) => !letters.includes(l)));
    return [...letters, ...rest].filter((l) => l.letter !== exclude);
  };
  const qs: QuizQuestion[] = [];
  for (const l of letters) {
    const near = pool(l.letter).slice(0, 6);
    qs.push({
      id: `name-${l.letter}`,
      prompt: "Which letter is this?",
      show: l.letter,
      ...options({ label: l.nameEn }, near.map((x) => ({ label: x.nameEn }))),
      explain: `${l.letter} is ${l.nameEn} (${l.nameAr}), sound: ${l.translit}.`,
    });
    // not ا (never starts a word) or ء (أَنَّ sounds like it starts with a vowel)
    if (l.letter !== "ا" && l.letter !== "ء" && l.words[0]) {
      qs.push({
        id: `listen-${l.letter}`,
        prompt: "Listen. Which letter does this word start with?",
        audio: l.words[0].audio,
        ...options({ label: l.letter, arabic: true }, near.map((x) => ({ label: x.letter, arabic: true }))),
        explain: `The word is ${toMushaf(l.words[0].text)} (${l.words[0].verseKey}); it starts with ${l.letter}, ${l.nameEn}.`,
      });
    }
    const mk = getMakhrajById(l.makhrajId);
    if (mk) {
      const otherPoints = MAKHARIJ.filter((m) => m.id !== mk.id && !m.letters.includes(l.letter));
      qs.push({
        id: `makhraj-${l.letter}`,
        prompt: `Where does ${l.letter} (${l.nameEn}) come from?`,
        ...options({ label: mk.name_en }, otherPoints.map((m) => ({ label: m.name_en }))),
        explain: `${l.letter} comes from: ${mk.name_en} (${mk.name_ar}).`,
      });
    }
    const forms = letterForms(l.letter);
    if (l.letter !== "ء" && forms.joinsNext) {
      qs.push({
        id: `shape-${l.letter}`,
        prompt: "Which letter is this, in the middle of a word?",
        show: forms.middle,
        ...options({ label: l.letter, arabic: true }, near.filter((x) => x.letter !== "ء").map((x) => ({ label: x.letter, arabic: true }))),
        explain: `${forms.middle} is ${l.letter} (${l.nameEn}) joined on both sides.`,
      });
    }
    qs.push({
      id: `sound-${l.letter}`,
      prompt: "Which letter makes this sound?",
      note: l.english.split(/(?<=\.)\s/)[0],
      ...options({ label: l.letter, arabic: true }, near.map((x) => ({ label: x.letter, arabic: true }))),
      explain: `That describes ${l.letter}, ${l.nameEn}.`,
    });
  }
  return qs;
}

/** How ب reads with each mark, for "how do you read this?" questions */
const READ_B: Record<string, string> = {
  fatha: "ba",
  kasra: "bi",
  damma: "bu",
  sukun: "b (no vowel)",
  shadda: "bb (doubled)",
  tanween_fath: "ban",
  tanween_kasr: "bin",
  tanween_damm: "bun",
  long_a: "bā (long)",
  long_u: "bū (long)",
  long_i: "bī (long)",
  dagger_alif: "bā (long)",
};

function harakaQuestions(hs: Haraka[]): QuizQuestion[] {
  const all = HARAKAT;
  const qs: QuizQuestion[] = [];
  for (const h of hs) {
    const others = [...hs.filter((x) => x !== h), ...shuffle(all.filter((x) => !hs.includes(x)))];
    qs.push({
      id: `name-${h.id}`,
      prompt: "What is this mark called?",
      show: onLetter("ب", h),
      ...options({ label: h.nameEn }, others.map((x) => ({ label: x.nameEn }))),
      explain: `${onLetter("ب", h)}: ${h.nameEn}. ${h.looks}`,
    });
    qs.push({
      id: `read-${h.id}`,
      prompt: "How do you read this?",
      show: onLetter("ب", h),
      ...options(
        { label: READ_B[h.id]! },
        others.filter((x) => READ_B[x.id] !== READ_B[h.id]).map((x) => ({ label: READ_B[x.id]! })),
      ),
      explain: `${h.nameEn}: ${h.sound}`,
    });
    const w = h.words[0];
    const wrongWords = all
      .filter((x) => x !== h)
      .flatMap((x) => x.words)
      .filter((ww) => !markHaraka(toMushaf(ww.text), h).some((p) => p.hit));
    if (w && wrongWords.length >= 3) {
      qs.push({
        id: `find-${h.id}`,
        prompt: `Which word has a ${h.nameEn.toLowerCase()}?`,
        ...options({ label: toMushaf(w.text), arabic: true }, wrongWords.map((x) => ({ label: toMushaf(x.text), arabic: true }))),
        explain: `${toMushaf(w.text)} (${w.verseKey}) has a ${h.nameEn.toLowerCase()}.`,
      });
    }
    qs.push({
      id: `sound-${h.id}`,
      prompt: `What does the ${h.nameEn.toLowerCase()} sound like?`,
      ...options({ label: h.sound }, others.filter((x) => x.sound !== h.sound).map((x) => ({ label: x.sound }))),
      explain: `${h.nameEn}: ${h.sound}`,
    });
  }
  return qs;
}

function pairQuestions(ps: LetterPair[]): QuizQuestion[] {
  const qs: QuizQuestion[] = [];
  for (const p of ps) {
    const A = letterBySlug(p.a)!;
    const B = letterBySlug(p.b)!;
    for (const [L, O] of [
      [A, B],
      [B, A],
    ] as const) {
      const w = L.words[0];
      if (w && L.letter !== "ا") {
        qs.push({
          id: `listen-${pairId(p)}-${L.letter}`,
          prompt: `Listen. Is it ${p.a} or ${p.b}?`,
          audio: w.audio,
          options: [p.a, p.b].map((x) => ({ label: x, arabic: true })),
          correct: L.letter === p.a ? 0 : 1,
          explain: `The word is ${toMushaf(w.text)} (${w.verseKey}): it starts with ${L.letter}, not ${O.letter}.`,
        });
      }
    }
    const sa = SIFAT[p.a]!;
    const sb = SIFAT[p.b]!;
    const diff = SIFA_ROWS.filter((r) => sa[r.key] !== sb[r.key]);
    const sameMakhraj = A.makhrajId === B.makhrajId;
    const answer = diff[0] ? diff[0].label : "Where they come from (makhraj)";
    const labels = [...SIFA_ROWS.map((r) => r.label), "Where they come from (makhraj)"];
    qs.push({
      id: `diff-${pairId(p)}`,
      prompt: `What makes ${p.a} and ${p.b} different?`,
      ...options(
        { label: answer },
        labels.filter((l) => l !== answer && !diff.some((d) => d.label === l) && !(l.startsWith("Where") && !sameMakhraj)).map((l) => ({ label: l })),
      ),
      explain: diff.length
        ? `They differ in ${diff.map((d) => `${d.label.toLowerCase()} (${p.a}: ${d.values[sa[d.key]]!.name}, ${p.b}: ${d.values[sb[d.key]]!.name})`).join("; ")}${sameMakhraj ? "" : ", and in where they come from"}.`
        : "Their qualities are the same; they come from different places.",
    });
    if (sa.height !== sb.height) {
      const heavy = sa.height === "istila" ? p.a : p.b;
      qs.push({
        id: `heavy-${pairId(p)}`,
        prompt: "Which one is heavy (the back of the tongue rises)?",
        options: [p.a, p.b].map((x) => ({ label: x, arabic: true })),
        correct: heavy === p.a ? 0 : 1,
        explain: `${heavy} is heavy (isti'la); ${heavy === p.a ? p.b : p.a} is light.`,
      });
    }
    if (sa.breath !== sb.breath) {
      const voiced = sa.breath === "jahr" ? p.a : p.b;
      qs.push({
        id: `voice-${pairId(p)}`,
        prompt: "Which one has voice (you feel a buzz on your throat)?",
        options: [p.a, p.b].map((x) => ({ label: x, arabic: true })),
        correct: voiced === p.a ? 0 : 1,
        explain: `${voiced} is voiced (jahr); ${voiced === p.a ? p.b : p.a} is breathy (hams).`,
      });
    }
    const extra = [...sa.extra.map((e) => [p.a, e] as const), ...sb.extra.map((e) => [p.b, e] as const)].find(
      ([L, e]) => !(L === p.a ? sb : sa).extra.includes(e),
    );
    if (extra) {
      const [L, e] = extra;
      qs.push({
        id: `extra-${pairId(p)}`,
        prompt: `Which one has ${EXTRA_SIFA[e]!.meaning} (${EXTRA_SIFA[e]!.name})?`,
        options: [p.a, p.b].map((x) => ({ label: x, arabic: true })),
        correct: L === p.a ? 0 : 1,
        explain: `${L} has ${EXTRA_SIFA[e]!.name}: ${EXTRA_SIFA[e]!.meaning}.`,
      });
    }
  }
  return qs;
}

const COUNT_OPTIONS = ["1 count", "2 counts", "4 or 5 counts", "2, 4 or 6 counts", "6 counts"];
export const BEAT_MS = 500;

function maddQuestions(ms: MaddType[]): QuizQuestion[] {
  const qs: QuizQuestion[] = [];
  for (const m of ms) {
    const others = [...ms.filter((x) => x !== m), ...shuffle(MADD_TYPES.filter((x) => !ms.includes(x)))];
    const show = toMushaf(m.example.focus);
    qs.push({
      id: `counts-${m.id}`,
      prompt: `How long is the madd here (${m.nameEn})?`,
      show,
      ...options({ label: countsLabel(m.counts) }, COUNT_OPTIONS.filter((c) => c !== "1 count").map((label) => ({ label }))),
      explain: `${m.nameEn} (${m.nameAr}): ${countsLabel(m.counts)}. ${m.how}`,
    });
    qs.push({
      id: `name-${m.id}`,
      prompt: "Which madd is this?",
      show,
      note: m.example.note.replace(/\d[^.]*counts?\.?/, "").trim() || undefined,
      ...options({ label: m.nameEn }, others.map((x) => ({ label: x.nameEn }))),
      explain: `${m.nameEn}: ${m.when}`,
    });
    qs.push({
      id: `when-${m.id}`,
      prompt: `When is a madd a ${m.nameEn.toLowerCase()}?`,
      ...options({ label: m.when }, others.map((x) => ({ label: x.when }))),
      explain: `${m.nameEn}: ${m.when} ${countsLabel(m.counts)}.`,
    });
    qs.push({
      id: `hold-${m.id}`,
      prompt: `Hold the button for as long as the madd in this word lasts (${m.nameEn}). One dot lights per count.`,
      show,
      hold: { counts: m.counts, beatMs: BEAT_MS },
      options: [],
      correct: -1,
      explain: `${m.nameEn}: ${countsLabel(m.counts)}.`,
    });
  }
  return qs;
}

function compareQuestions(hs: Haraka[]): QuizQuestion[] {
  const qs: QuizQuestion[] = [];
  const shorts = hs.filter((h) => h.group === "short");
  const longs = hs.filter((h) => h.group === "long");
  for (const h of hs) {
    const len = h.group === "long" ? [2] : [1];
    qs.push({
      id: `len-${h.id}`,
      prompt: "How long is this vowel?",
      show: onLetter("ب", h),
      ...options({ label: countsLabel(len) }, COUNT_OPTIONS.map((label) => ({ label }))),
      explain: `${h.nameEn}: ${countsLabel(len)}. ${h.group === "long" ? "A madd letter after its matching vowel makes it long." : "A short vowel is one count."}`,
    });
    qs.push({
      id: `hold-${h.id}`,
      prompt: `Hold the button for as long as this vowel lasts. One dot lights per count.`,
      show: onLetter("ب", h),
      hold: { counts: len, beatMs: BEAT_MS },
      options: [],
      correct: -1,
      explain: `${h.nameEn}: ${countsLabel(len)}.`,
    });
  }
  for (const l of longs) {
    qs.push({
      id: `which-${l.id}`,
      prompt: "Which one has a madd (a long vowel)?",
      ...options({ label: onLetter("ب", l), arabic: true }, shorts.concat(HARAKAT.filter((x) => x.group === "short")).map((x) => ({ label: onLetter("ب", x), arabic: true }))),
      explain: `${onLetter("ب", l)}: ${l.nameEn}, 2 counts. The others are short vowels: 1 count.`,
    });
  }
  qs.push({
    id: "rule-madd",
    prompt: "What turns a short vowel into a madd?",
    ...options({ label: "A madd letter (ا و ي) after its matching vowel" }, [
      { label: "A shadda on the next letter" },
      { label: "A tanween at the end of the word" },
      { label: "A sukun on the letter itself" },
    ]),
    explain: "ا after a fatha, و after a damma, ي after a kasra: the vowel is held 2 counts instead of 1.",
  });
  qs.push({
    id: "rule-longer",
    prompt: "What makes a madd longer than 2 counts?",
    ...options({ label: "A hamza or a sukun after it" }, [
      { label: "A shadda before it" },
      { label: "A kasra before it" },
      { label: "Nothing: a madd is always 2 counts" },
    ]),
    explain: "After a natural madd, a hamza makes it 4 or 5 (muttaṣil, munfaṣil), a sukun 2, 4 or 6 (ʿāriḍ) or 6 (lāzim).",
  });
  return qs;
}

export const QUIZ_LENGTH = 8;

/** A fresh quiz for a level: up to 8 questions, spread over the level's items. */
export function buildQuiz(track: FoundationTrackId, level: FoundationLevel): QuizQuestion[] {
  const qs =
    track === "letters"
      ? letterQuestions(level.items.map((x) => letterBySlug(x)!))
      : track === "mudud"
        ? level.id === "m4"
          ? compareQuestions(level.items.map((id) => HARAKAT.find((h) => h.id === id)!))
          : maddQuestions(level.items.map((id) => maddById(id)!))
        : track === "harakat"
        ? harakaQuestions(level.items.map((id) => HARAKAT.find((h) => h.id === id)!))
        : pairQuestions(level.items.map((id) => pairById(id)!));
  // round-robin over question kinds so each quiz mixes them
  const byKind = new Map<string, QuizQuestion[]>();
  for (const q of shuffle(qs)) {
    const k = q.id.split("-")[0]!;
    byKind.set(k, [...(byKind.get(k) ?? []), q]);
  }
  const out: QuizQuestion[] = [];
  while (out.length < QUIZ_LENGTH && [...byKind.values()].some((v) => v.length)) {
    for (const v of byKind.values()) {
      const q = v.shift();
      if (q && out.length < QUIZ_LENGTH) out.push(q);
    }
  }
  return shuffle(out);
}

export const passMark = (total: number) => Math.ceil(total * PASS_RATIO);
