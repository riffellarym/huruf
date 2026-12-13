import { khatmChanged, registerKhatm } from "@/lib/progress-sync";

export interface HizbBoundary {
  hizb: number;
  juz: number;
  startPage: number;
  endPage: number;
}

export interface MushafBoundariesResult {
  mushafId: number;
  totalPages: number;
  totalHizbs: number;
  hizbs: HizbBoundary[];
}

export interface KhatmPlanConfig {
  /** Local YYYY-MM-DD start date (chosen by the learner for moon sighting) */
  startDate: string;
  /** Ramadan length: 29 or 30 days */
  days: 29 | 30;
  /** 1 khatm (604 pages) or 2 khatms (1208 pages) */
  khatms: 1 | 2;
  /** Optional split of each day's pages across the 5 daily prayers */
  splitByPrayers: boolean;
  /** Reminder times in local HH:MM (24h) */
  reminderTimes: string[];
  /** Whether push reminders are currently enabled */
  remindersEnabled: boolean;
  /** Gentle evening nudge if today's quota isn't done */
  eveningNudge: boolean;
  /** Optional custom per-day page quotas (set only after learner approves spreading missed pages) */
  customDayQuotas?: number[];
  /** Endpoint of the active push subscription (if reminders are on) */
  pushEndpoint?: string | null;
}

/** Where the learner saved their place (set from Page practice) */
export interface KhatmBookmark {
  page: number;
  savedAt: number;
}

export interface KhatmState {
  plan: KhatmPlanConfig | null;
  /** Map of "<cycle>:<page>" (e.g. "1:1" .. "1:604", "2:1" .. "2:604") -> read timestamp */
  readPages: Record<string, number>;
  bookmark?: KhatmBookmark | null;
}

const DB_NAME = "huruf-khatm-db";
const DB_VERSION = 1;
const STORE_NAME = "khatm";
const STATE_KEY = "state";

export const TOTAL_MUSHAF_PAGES = 604;
export const TOTAL_HIZBS = 60;
export const PRAYER_NAMES = ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"] as const;

export function makePageKey(cycle: number, page: number): string {
  return `${cycle}:${page}`;
}

export function getLocalTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split("-").map(Number);
  const [y2, m2, d2] = toIso.split("-").map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 86_400_000);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open Khatm DB"));
  });
}

export async function loadKhatmState(): Promise<KhatmState> {
  try {
    const db = await openDb();
    return await new Promise<KhatmState>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
      req.onsuccess = () => {
        const val = req.result as KhatmState | undefined;
        resolve(val ? { plan: val.plan ?? null, readPages: val.readPages ?? {}, bookmark: val.bookmark ?? null } : { plan: null, readPages: {}, bookmark: null });
      };
      req.onerror = () => resolve({ plan: null, readPages: {} });
    });
  } catch {
    return { plan: null, readPages: {} };
  }
}

async function writeKhatmState(state: KhatmState): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(state, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to save Khatm state"));
    });
  } catch {
    // ignore storage errors
  }
}

export async function saveKhatmState(state: KhatmState): Promise<void> {
  await writeKhatmState(state);
  khatmChanged();
}

// the plan is kept in the account too (see progress-sync)
registerKhatm({
  load: async () => {
    const s = await loadKhatmState();
    return s.plan || Object.keys(s.readPages).length || s.bookmark ? s : undefined;
  },
  save: (v) => writeKhatmState(v as KhatmState),
});

/** The khatm round a Mushaf page counts toward when it is read now: the first round where it is
 * still unread (null when it is read in every round). */
export function roundToMark(plan: KhatmPlanConfig, readPages: Record<string, number>, page: number): number | null {
  for (let c = 1; c <= plan.khatms; c++) if (!readPages[makePageKey(c, page)]) return c;
  return null;
}

/** Mark a Mushaf page read (in its first unread round), or, when it is read in every round, unmark
 * the last round. Returns the new read map. */
export function togglePageInPlan(plan: KhatmPlanConfig, readPages: Record<string, number>, page: number): Record<string, number> {
  const next = { ...readPages };
  const c = roundToMark(plan, readPages, page);
  if (c !== null) next[makePageKey(c, page)] = Date.now();
  else delete next[makePageKey(plan.khatms, page)];
  return next;
}

/** Divide `total` pages evenly across `days` as whole pages. */
export function buildEvenQuotas(totalPages: number, days: number): number[] {
  const base = Math.floor(totalPages / days);
  const rem = totalPages % days;
  return Array.from({ length: days }, (_, i) => base + (i < rem ? 1 : 0));
}

export interface PageRef {
  /** 1-based overall index in the plan (1..604 or 1..1208) */
  seqIndex: number;
  /** Khatm cycle: 1 or 2 */
  cycle: number;
  /** Madani Mushaf page 1..604 */
  page: number;
  key: string;
}

export interface PrayerSplitItem {
  prayer: (typeof PRAYER_NAMES)[number];
  pages: PageRef[];
}

export type DayStatus = "done" | "partly_done" | "missed" | "upcoming";

export interface KhatmDaySchedule {
  dayNumber: number; // 1..29 or 1..30
  dateIso: string;
  pages: PageRef[];
  readCount: number;
  status: DayStatus;
  juzRange: string;
  hizbRange: string;
  pageRangeLabel: string;
  prayerSplits: PrayerSplitItem[];
}

export interface CatchUpOffer {
  missedPagesCount: number;
  remainingDays: number;
  newDailyQuotaMin: number;
  newDailyQuotaMax: number;
  proposedQuotas: number[];
}

export interface KhatmComputedSummary {
  days: KhatmDaySchedule[];
  todayDayIndex: number; // 0-based index into days (clamped for display)
  isBeforeStart: boolean;
  isAfterEnd: boolean;
  todaySchedule: KhatmDaySchedule;
  pagesRead: number;
  totalPages: number;
  hizbCompleted: number;
  totalHizbs: number;
  daysLeft: number;
  statusLine: string;
  deltaPages: number; // positive = ahead, negative = behind
  catchUpOffer: CatchUpOffer | null;
  /** Pages the plan expects read by the end of today */
  expectedByTonight: number;
  /** The first page of the plan not read yet, in reading order */
  nextUnread: PageRef | null;
  /** Smallest and largest daily quota in the plan */
  quotaMin: number;
  quotaMax: number;
}

function lookupHizbAndJuz(
  page: number,
  boundaries: HizbBoundary[],
): { hizb: number; juz: number } | null {
  if (boundaries.length === 0) return null;
  for (const b of boundaries) {
    if (page >= b.startPage && page <= b.endPage) {
      return { hizb: b.hizb, juz: b.juz };
    }
  }
  const last = boundaries[boundaries.length - 1];
  return { hizb: last.hizb, juz: last.juz };
}

function formatRange(prefix: string, values: number[]): string {
  if (values.length === 0) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? `${prefix} ${min}` : `${prefix} ${min}–${max}`;
}

export function computeKhatmSchedule(
  plan: KhatmPlanConfig,
  readPages: Record<string, number>,
  boundaries: HizbBoundary[],
  todayIso: string = getLocalTodayIso(),
): KhatmComputedSummary {
  const totalPages = TOTAL_MUSHAF_PAGES * plan.khatms;
  const quotas =
    plan.customDayQuotas && plan.customDayQuotas.length === plan.days
      ? plan.customDayQuotas
      : buildEvenQuotas(totalPages, plan.days);

  const rawDayOffset = diffDaysIso(plan.startDate, todayIso);
  const isBeforeStart = rawDayOffset < 0;
  const isAfterEnd = rawDayOffset >= plan.days;
  const todayDayIndex = Math.max(0, Math.min(plan.days - 1, rawDayOffset));

  let seq = 1;
  const days: KhatmDaySchedule[] = [];

  for (let d = 0; d < plan.days; d++) {
    const count = quotas[d] ?? 0;
    const pages: PageRef[] = [];
    for (let k = 0; k < count && seq <= totalPages; k++) {
      const cycle = Math.floor((seq - 1) / TOTAL_MUSHAF_PAGES) + 1;
      const page = ((seq - 1) % TOTAL_MUSHAF_PAGES) + 1;
      pages.push({ seqIndex: seq, cycle, page, key: makePageKey(cycle, page) });
      seq += 1;
    }

    const readCount = pages.filter((p) => Boolean(readPages[p.key])).length;
    const dateIso = addDaysIso(plan.startDate, d);

    let status: DayStatus;
    if (pages.length > 0 && readCount === pages.length) {
      status = "done";
    } else if (readCount > 0) {
      status = "partly_done";
    } else if (d < rawDayOffset) {
      status = "missed";
    } else {
      status = "upcoming";
    }

    const juzSet = new Set<number>();
    const hizbSet = new Set<number>();
    for (const p of pages) {
      const info = lookupHizbAndJuz(p.page, boundaries);
      if (info) {
        juzSet.add(info.juz);
        hizbSet.add(info.hizb);
      }
    }

    // Format page range nicely (handles wrap from p.604 to p.1 in 2-khatm mode)
    let pageRangeLabel = "No pages";
    if (pages.length > 0) {
      const first = pages[0];
      const last = pages[pages.length - 1];
      pageRangeLabel =
        first.page === last.page
          ? `Page ${first.page}`
          : first.cycle === last.cycle
            ? `Pages ${first.page}–${last.page}`
            : `Pages ${first.page}–604 & 1–${last.page}`;
    }

    // 5-prayer split
    const prayerSplits: PrayerSplitItem[] = [];
    const prayerCounts = buildEvenQuotas(pages.length, PRAYER_NAMES.length);
    let pCursor = 0;
    for (let pi = 0; pi < PRAYER_NAMES.length; pi++) {
      const pCount = prayerCounts[pi];
      prayerSplits.push({
        prayer: PRAYER_NAMES[pi],
        pages: pages.slice(pCursor, pCursor + pCount),
      });
      pCursor += pCount;
    }

    days.push({
      dayNumber: d + 1,
      dateIso,
      pages,
      readCount,
      status,
      juzRange: formatRange("Juz'", Array.from(juzSet)),
      hizbRange: formatRange("Hizb", Array.from(hizbSet)),
      pageRangeLabel,
      prayerSplits,
    });
  }

  // Totals
  const pagesRead = Object.keys(readPages).filter((k) => {
    const [cStr, pStr] = k.split(":");
    const c = Number(cStr);
    const p = Number(pStr);
    return c >= 1 && c <= plan.khatms && p >= 1 && p <= TOTAL_MUSHAF_PAGES;
  }).length;

  // Count hizbs completed out of 60 * khatms using Quran Foundation boundaries
  let hizbCompleted = 0;
  if (boundaries.length > 0) {
    for (let cycle = 1; cycle <= plan.khatms; cycle++) {
      for (const b of boundaries) {
        let allRead = true;
        for (let p = b.startPage; p <= b.endPage; p++) {
          if (!readPages[makePageKey(cycle, p)]) {
            allRead = false;
            break;
          }
        }
        if (allRead) hizbCompleted += 1;
      }
    }
  } else {
    hizbCompleted = Math.floor((pagesRead / totalPages) * (TOTAL_HIZBS * plan.khatms));
  }

  const daysLeft = isBeforeStart
    ? plan.days
    : isAfterEnd
      ? 0
      : Math.max(0, plan.days - rawDayOffset);

  // Expected pages read through yesterday (or through today if past end)
  const expectedThroughYesterday = days
    .slice(0, Math.max(0, Math.min(plan.days, rawDayOffset)))
    .reduce((sum, d) => sum + d.pages.length, 0);
  const expectedThroughToday = days
    .slice(0, Math.max(0, Math.min(plan.days, rawDayOffset + 1)))
    .reduce((sum, d) => sum + d.pages.length, 0);

  const avgPerDay = Math.max(1, Math.round(totalPages / plan.days));
  let deltaPages = 0;
  let statusLine = "On track";

  if (isBeforeStart) {
    statusLine = pagesRead > 0 ? `${pagesRead} pages ahead` : `Starts ${plan.startDate}`;
    deltaPages = pagesRead;
  } else if (pagesRead < expectedThroughYesterday) {
    deltaPages = pagesRead - expectedThroughYesterday;
    const behind = Math.abs(deltaPages);
    statusLine = behind === 1 ? "1 page behind" : `${behind} pages behind`;
  } else if (pagesRead > expectedThroughToday) {
    deltaPages = pagesRead - expectedThroughToday;
    const daysAhead = Math.floor(deltaPages / avgPerDay);
    if (daysAhead >= 1) {
      statusLine = daysAhead === 1 ? "1 day ahead" : `${daysAhead} days ahead`;
    } else {
      statusLine = deltaPages === 1 ? "1 page ahead" : `${deltaPages} pages ahead`;
    }
  } else {
    deltaPages = 0;
    statusLine = "On track";
  }

  // Catch-up offer when behind on past days and remaining days exist
  let catchUpOffer: CatchUpOffer | null = null;
  if (!isBeforeStart && !isAfterEnd && rawDayOffset > 0 && pagesRead < expectedThroughYesterday) {
    const missedPagesCount = expectedThroughYesterday - pagesRead;
    const remainingDays = plan.days - rawDayOffset;
    if (missedPagesCount > 0 && remainingDays > 0) {
      const remainingTotalPages = Math.max(0, totalPages - pagesRead);
      const spread = buildEvenQuotas(remainingTotalPages, remainingDays);
      // Preserve past days as already-read counts, redistribute remaining pages evenly over today..end
      const proposedQuotas = [
        ...days.slice(0, rawDayOffset).map((d) => d.readCount),
        ...spread,
      ];
      // Ensure sum equals totalPages cleanly
      const sumProposed = proposedQuotas.reduce((a, b) => a + b, 0);
      if (sumProposed !== totalPages && proposedQuotas.length > 0) {
        proposedQuotas[proposedQuotas.length - 1] += totalPages - sumProposed;
      }
      catchUpOffer = {
        missedPagesCount,
        remainingDays,
        newDailyQuotaMin: Math.min(...spread),
        newDailyQuotaMax: Math.max(...spread),
        proposedQuotas,
      };
    }
  }

  return {
    days,
    todayDayIndex,
    isBeforeStart,
    isAfterEnd,
    todaySchedule: days[todayDayIndex],
    pagesRead,
    totalPages,
    hizbCompleted,
    totalHizbs: TOTAL_HIZBS * plan.khatms,
    daysLeft,
    statusLine,
    deltaPages,
    catchUpOffer,
    expectedByTonight: isBeforeStart ? 0 : expectedThroughToday,
    nextUnread: days.flatMap((d) => d.pages).find((p) => !readPages[p.key]) ?? null,
    quotaMin: Math.min(...quotas),
    quotaMax: Math.max(...quotas),
  };
}

/** "20 pages" or "20–21 pages" */
export function quotaLabel(min: number, max: number): string {
  return min === max ? `${min} page${min === 1 ? "" : "s"}` : `${min}–${max} pages`;
}
