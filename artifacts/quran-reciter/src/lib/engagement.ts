// Streaks, badges and congratulations. Any learning activity on a day keeps the streak going.
// Kept in localStorage ("huruf.engagement"), and in the account when signed in (progress-sync).

export type ActivityKind =
  | "recitation" // a recording was analysed
  | "lesson" // a lesson was read
  | "practice" // a practice item was done
  | "quiz" // a quiz was finished
  | "level" // a level was cleared
  | "ayah" // an ayah was passed in the learning track
  | "flash" // a 5-minute session was finished
  | "word" // a word was saved to the vocabulary basket
  | "words-review" // vocabulary was practised
  | "meaning"; // a meaning quiz was passed

export interface EngagementState {
  days: string[]; // local dates (YYYY-MM-DD) with at least one activity
  counts: Partial<Record<ActivityKind | "perfect" | "trackComplete", number>>;
  badges: Record<string, string>; // badge id -> earned at (ISO)
  bestStreak: number;
}

const KEY = "huruf.engagement";
export const ENGAGEMENT_CHANGED = "huruf:engagement-changed";
export const CELEBRATE = "huruf:celebrate";

export interface Celebration {
  kind: "badge" | "streak" | "progress";
  title: string;
  body: string;
  badgeId?: string;
}

export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayBefore = (date: string) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return localDate(d);
};

export function loadEngagement(): EngagementState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<EngagementState>;
    return { days: s.days ?? [], counts: s.counts ?? {}, badges: s.badges ?? {}, bestStreak: s.bestStreak ?? 0 };
  } catch {
    return { days: [], counts: {}, badges: {}, bestStreak: 0 };
  }
}

function save(s: EngagementState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(ENGAGEMENT_CHANGED));
}

/** Current streak: consecutive days ending today, or yesterday if nothing yet today (still savable). */
export function streakOf(s: EngagementState, today = localDate()) {
  const set = new Set(s.days);
  const doneToday = set.has(today);
  let day = doneToday ? today : dayBefore(today);
  let n = 0;
  while (set.has(day)) {
    n++;
    day = dayBefore(day);
  }
  return { current: n, best: Math.max(s.bestStreak, n), doneToday, atRisk: !doneToday && n > 0 };
}

// ---------- badges ----------

export interface Badge {
  id: string;
  title: string;
  description: string;
  icon: "mic" | "sparkles" | "flame" | "award" | "book" | "zap" | "library" | "lightbulb" | "crown" | "star";
  earned: (s: EngagementState, streak: number) => boolean;
}

const c = (s: EngagementState, k: keyof EngagementState["counts"]) => s.counts[k] ?? 0;

export const BADGES: Badge[] = [
  { id: "first-recitation", title: "First recitation", description: "You recited and got your first feedback.", icon: "mic", earned: (s) => c(s, "recitation") >= 1 },
  { id: "flawless", title: "Flawless", description: "A recitation with no mistakes.", icon: "sparkles", earned: (s) => c(s, "perfect") >= 1 },
  { id: "streak-3", title: "3-day streak", description: "Practised three days in a row.", icon: "flame", earned: (_s, st) => st >= 3 },
  { id: "streak-7", title: "A full week", description: "Practised seven days in a row.", icon: "flame", earned: (_s, st) => st >= 7 },
  { id: "streak-30", title: "A month of Quran", description: "Practised thirty days in a row.", icon: "crown", earned: (_s, st) => st >= 30 },
  { id: "first-level", title: "Level up", description: "Cleared your first level.", icon: "award", earned: (s) => c(s, "level") >= 1 },
  { id: "levels-10", title: "Ten levels", description: "Cleared ten levels.", icon: "award", earned: (s) => c(s, "level") >= 10 },
  { id: "track-complete", title: "Track complete", description: "Finished a whole learning track.", icon: "crown", earned: (s) => c(s, "trackComplete") >= 1 },
  { id: "ayat-10", title: "Ten ayat", description: "Passed ten ayat in the learning track.", icon: "book", earned: (s) => c(s, "ayah") >= 10 },
  { id: "flash-1", title: "Five minutes well spent", description: "Finished your first 5-minute session.", icon: "zap", earned: (s) => c(s, "flash") >= 1 },
  { id: "flash-10", title: "Ten sessions", description: "Finished ten 5-minute sessions.", icon: "zap", earned: (s) => c(s, "flash") >= 10 },
  { id: "words-10", title: "Word collector", description: "Saved ten words to your basket.", icon: "library", earned: (s) => c(s, "word") >= 10 },
  { id: "words-50", title: "Fifty words", description: "Saved fifty words to your basket.", icon: "library", earned: (s) => c(s, "word") >= 50 },
  { id: "meaning-1", title: "Understanding", description: "Passed your first meaning quiz.", icon: "lightbulb", earned: (s) => c(s, "meaning") >= 1 },
  { id: "recitations-50", title: "Fifty recitations", description: "Recited and checked fifty times.", icon: "star", earned: (s) => c(s, "recitation") >= 50 },
];

export const badgeById = (id: string) => BADGES.find((b) => b.id === id);

export function celebrate(c: Celebration) {
  window.dispatchEvent(new CustomEvent<Celebration>(CELEBRATE, { detail: c }));
}

/**
 * Counts an activity, keeps the streak, and congratulates new badges.
 * `extra`: a perfect recitation, or a track finished with this level.
 */
export function recordActivity(kind: ActivityKind, extra: { perfect?: boolean; trackComplete?: boolean } = {}) {
  const s = loadEngagement();
  const today = localDate();
  const before = streakOf(s, today);
  if (!s.days.includes(today)) s.days = [...s.days, today].slice(-400);
  s.counts[kind] = (s.counts[kind] ?? 0) + 1;
  if (extra.perfect) s.counts.perfect = (s.counts.perfect ?? 0) + 1;
  if (extra.trackComplete) s.counts.trackComplete = (s.counts.trackComplete ?? 0) + 1;
  const after = streakOf(s, today);
  s.bestStreak = Math.max(s.bestStreak, after.current);

  const fresh: Badge[] = [];
  for (const b of BADGES) {
    if (!s.badges[b.id] && b.earned(s, after.current)) {
      s.badges[b.id] = new Date().toISOString();
      fresh.push(b);
    }
  }
  save(s);

  // first activity of the day after a streak: say so (milestones come as badges)
  if (!before.doneToday && after.current > 1 && !fresh.some((b) => b.id.startsWith("streak-"))) {
    celebrate({ kind: "streak", title: `${after.current}-day streak`, body: "You kept it going. See you tomorrow, in sha Allah." });
  }
  for (const b of fresh) celebrate({ kind: "badge", title: b.title, body: b.description, badgeId: b.id });
  window.dispatchEvent(new CustomEvent("huruf:activity", { detail: kind }));
}
