import fs from "node:fs";
import path from "node:path";
import * as webpush from "web-push";
import { logger } from "./logger";

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface StoredPushSubscription {
  subscription: PushSubscriptionPayload;
  /** Daily reminder times in local HH:MM (24h) format */
  reminderTimes: string[];
  /** Browser Date.prototype.getTimezoneOffset() (minutes behind UTC, e.g. -60 for UTC+1) */
  timezoneOffsetMin: number;
  /** Whether to send a gentle evening nudge at 20:30 local time if today's quota is not done */
  eveningNudge: boolean;
  /** Local YYYY-MM-DD when today's quota was completed (prevents evening nudge) */
  todayCompletedDate: string | null;
  /** Map of HH:MM -> last sent local YYYY-MM-DD */
  lastSentByTime: Record<string, string>;
  /** Last local YYYY-MM-DD when evening nudge was sent */
  lastSentNudgeDate: string | null;
}

const STORE_PATH = path.resolve(process.cwd(), ".local", "push-subscriptions.json");
const EVENING_NUDGE_HHMM = "20:30";

let vapidInitialized = false;
let schedulerTimer: NodeJS.Timeout | null = null;

export function getVapidPublicKey(): string | null {
  const pub = process.env["VAPID_PUBLIC_KEY"]?.trim();
  const priv = process.env["VAPID_PRIVATE_KEY"]?.trim();
  if (!pub || !priv) return null;
  return pub;
}

function ensureVapidConfigured(): boolean {
  const pub = process.env["VAPID_PUBLIC_KEY"]?.trim();
  const priv = process.env["VAPID_PRIVATE_KEY"]?.trim();
  if (!pub || !priv) return false;
  if (!vapidInitialized) {
    webpush.setVapidDetails("mailto:reminders@huruf.app", pub, priv);
    vapidInitialized = true;
  }
  return true;
}

function readSubscriptions(): StoredPushSubscription[] {
  try {
    if (!fs.existsSync(STORE_PATH)) return [];
    const raw = fs.readFileSync(STORE_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredPushSubscription[]) : [];
  } catch (err) {
    logger.warn({ err }, "Could not read push subscriptions store");
    return [];
  }
}

function writeSubscriptions(items: StoredPushSubscription[]): void {
  fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
  const tmp = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), "utf-8");
  fs.renameSync(tmp, STORE_PATH);
}

export function upsertPushSubscription(params: {
  subscription: PushSubscriptionPayload;
  reminderTimes: string[];
  timezoneOffsetMin: number;
  eveningNudge: boolean;
  todayCompletedDate?: string | null;
}): void {
  const items = readSubscriptions();
  const cleanTimes = Array.from(
    new Set(params.reminderTimes.filter((t) => /^\d{2}:\d{2}$/.test(t))),
  ).slice(0, 5);

  const idx = items.findIndex((i) => i.subscription.endpoint === params.subscription.endpoint);
  const existing = idx >= 0 ? items[idx] : null;

  const next: StoredPushSubscription = {
    subscription: params.subscription,
    reminderTimes: cleanTimes,
    timezoneOffsetMin: params.timezoneOffsetMin,
    eveningNudge: params.eveningNudge,
    todayCompletedDate:
      params.todayCompletedDate !== undefined
        ? params.todayCompletedDate
        : (existing?.todayCompletedDate ?? null),
    lastSentByTime: existing?.lastSentByTime ?? {},
    lastSentNudgeDate: existing?.lastSentNudgeDate ?? null,
  };

  if (idx >= 0) items[idx] = next;
  else items.push(next);
  writeSubscriptions(items);
}

export function markPushTodayCompleted(endpoint: string, localDate: string | null): boolean {
  const items = readSubscriptions();
  const item = items.find((i) => i.subscription.endpoint === endpoint);
  if (!item) return false;
  item.todayCompletedDate = localDate;
  writeSubscriptions(items);
  return true;
}

export function removePushSubscription(endpoint: string): boolean {
  const items = readSubscriptions();
  const filtered = items.filter((i) => i.subscription.endpoint !== endpoint);
  if (filtered.length === items.length) return false;
  writeSubscriptions(filtered);
  return true;
}

function getLocalDateAndTime(nowUtc: Date, timezoneOffsetMin: number): { date: string; hhmm: string } {
  // getTimezoneOffset() returns UTC - Local in minutes, so Local = UTC - offset
  const localMs = nowUtc.getTime() - timezoneOffsetMin * 60_000;
  const d = new Date(localMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return { date: `${yyyy}-${mm}-${dd}`, hhmm: `${hh}:${min}` };
}

async function runPushTick(): Promise<void> {
  if (!ensureVapidConfigured()) return;
  const items = readSubscriptions();
  if (items.length === 0) return;

  const now = new Date();
  let dirty = false;
  const expiredEndpoints = new Set<string>();

  for (const item of items) {
    const { date: localDate, hhmm } = getLocalDateAndTime(now, item.timezoneOffsetMin);

    // 1. Daily scheduled reminder(s)
    for (const targetTime of item.reminderTimes) {
      if (targetTime === hhmm && item.lastSentByTime[targetTime] !== localDate) {
        try {
          await webpush.sendNotification(
            item.subscription,
            JSON.stringify({
              title: "HURUF · Ramadan Khatm Reminder",
              body: "Time for today's Quran pages. Open your Ramadan plan to continue.",
              url: "/khatm",
            }),
          );
          item.lastSentByTime[targetTime] = localDate;
          dirty = true;
        } catch (err: unknown) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            expiredEndpoints.add(item.subscription.endpoint);
          } else {
            logger.warn({ status }, "Failed to send daily push reminder");
          }
        }
      }
    }

    // 2. Gentle evening nudge if today's quota is not yet done
    if (
      item.eveningNudge &&
      hhmm === EVENING_NUDGE_HHMM &&
      item.todayCompletedDate !== localDate &&
      item.lastSentNudgeDate !== localDate &&
      !expiredEndpoints.has(item.subscription.endpoint)
    ) {
      try {
        await webpush.sendNotification(
          item.subscription,
          JSON.stringify({
            title: "HURUF · Gentle Evening Reminder",
            body: "You still have pages left for today's Ramadan Khatm target. Even a few pages count.",
            url: "/khatm",
          }),
        );
        item.lastSentNudgeDate = localDate;
        dirty = true;
      } catch (err: unknown) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          expiredEndpoints.add(item.subscription.endpoint);
        }
      }
    }
  }

  if (expiredEndpoints.size > 0) {
    writeSubscriptions(items.filter((i) => !expiredEndpoints.has(i.subscription.endpoint)));
  } else if (dirty) {
    writeSubscriptions(items);
  }
}

export function startPushScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runPushTick();
  }, 60_000);
  schedulerTimer.unref?.();
  logger.info(
    { vapidConfigured: Boolean(getVapidPublicKey()) },
    "Ramadan Khatm Web Push scheduler started",
  );
}
