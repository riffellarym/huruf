// Daily learning reminders by web push, to bring learners back.
// Each device that turns them on stores its push subscription, reminder time, time zone, streak and what's
// next for it. A tick (every minute while the server is awake, and from a scheduled GitHub workflow that also
// wakes it) sends what's due: the daily reminder, worded by how long the learner has been away, and an evening
// nudge when a streak is about to end.
import * as webpush from "web-push";
import { getPool } from "./accounts";
import { configureWebPush, loadVapidKeys } from "./vapid";
import { logger } from "./logger";

let ready: Promise<boolean> | null = null;
async function table(): Promise<boolean> {
  if (!ready) {
    ready = (async () => {
      const p = await getPool();
      if (!p) return false;
      await p.query(`
        CREATE TABLE IF NOT EXISTS learn_reminders (
          endpoint         text PRIMARY KEY,
          p256dh           text NOT NULL,
          auth             text NOT NULL,
          user_id          integer,
          reminder_time    text NOT NULL,
          tz               text NOT NULL,
          streak           integer NOT NULL DEFAULT 0,
          next_up          text,
          last_active      text,
          last_sent_date   text,
          last_nudge_date  text,
          created_at       timestamptz NOT NULL DEFAULT now(),
          updated_at       timestamptz NOT NULL DEFAULT now()
        )`);
      return true;
    })().catch((err) => {
      ready = null;
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "reminders table");
      return false;
    });
  }
  return ready;
}

export async function publicKey() {
  return (await loadVapidKeys())?.publicKey ?? null;
}

const validTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export interface ReminderInput {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  time: string;
  tz: string;
  streak?: number;
  nextUp?: string | null;
  lastActive?: string | null;
}

export function checkInput(b: Record<string, unknown>): ReminderInput | string {
  const sub = b["subscription"] as ReminderInput["subscription"] | undefined;
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return "This browser's push subscription is missing.";
  const time = String(b["time"] ?? "");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "Choose a reminder time.";
  const tz = String(b["tz"] ?? "");
  if (!validTz(tz)) return "Unknown time zone.";
  return {
    subscription: sub,
    time,
    tz,
    streak: Math.max(0, Math.min(10000, Number(b["streak"]) || 0)),
    nextUp: typeof b["nextUp"] === "string" ? b["nextUp"].slice(0, 120) : null,
    lastActive: typeof b["lastActive"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b["lastActive"]) ? b["lastActive"] : null,
  };
}

export async function saveReminder(r: ReminderInput, userId: number | null) {
  if (!(await table())) throw new Error("no-db");
  const p = (await getPool())!;
  await p.query(
    `INSERT INTO learn_reminders (endpoint, p256dh, auth, user_id, reminder_time, tz, streak, next_up, last_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_id = COALESCE(EXCLUDED.user_id, learn_reminders.user_id),
       reminder_time = EXCLUDED.reminder_time, tz = EXCLUDED.tz, streak = EXCLUDED.streak, next_up = EXCLUDED.next_up,
       last_active = COALESCE(EXCLUDED.last_active, learn_reminders.last_active), updated_at = now()`,
    [r.subscription.endpoint, r.subscription.keys.p256dh, r.subscription.keys.auth, userId, r.time, r.tz, r.streak ?? 0, r.nextUp ?? null, r.lastActive ?? null],
  );
}

/** What the learner did lately (sent by the app as they practise). */
export async function updateActivity(endpoint: string, lastActive: string | null, streak: number, nextUp: string | null) {
  if (!(await table())) return false;
  const p = (await getPool())!;
  const { rowCount } = await p.query(
    `UPDATE learn_reminders SET last_active = COALESCE($2, last_active), streak = $3, next_up = $4, updated_at = now() WHERE endpoint = $1`,
    [endpoint, lastActive, Math.max(0, Math.min(10000, streak)), nextUp?.slice(0, 120) ?? null],
  );
  return (rowCount ?? 0) > 0;
}

export async function removeReminder(endpoint: string) {
  if (!(await table())) return;
  await (await getPool())!.query(`DELETE FROM learn_reminders WHERE endpoint = $1`, [endpoint]);
}

// ---------- what to say ----------

function localNow(tz: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hhmm: `${parts.hour}:${parts.minute}` };
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

export interface Push {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** The daily reminder, worded by how long it's been. Null: don't send today. */
export function dailyMessage(r: { streak: number; next_up: string | null; last_active: string | null }, today: string): Push | null {
  const away = r.last_active ? daysBetween(r.last_active, today) : null;
  if (away === 0) return null; // already practised today
  const next = r.next_up ? ` ${r.next_up}.` : "";
  if (away === null) return { title: "Your first 5 minutes", body: `A short lesson and a few questions, picked for you.${next}`, url: "/flash", tag: "daily" };
  if (away === 1 && r.streak > 0)
    return { title: `Keep your ${r.streak}-day streak`, body: `Five minutes today keeps it going.${next}`, url: "/flash", tag: "daily" };
  if (away <= 3) return { title: "A few minutes with the Quran today?", body: `Pick up where you left off.${next}`, url: "/flash", tag: "daily" };
  if (away <= 7) return { title: "We kept your place", body: `Five minutes is enough to start again.${next}`, url: "/flash", tag: "daily" };
  if (away <= 30 && away % 7 === 0) return { title: "Your Quran practice is waiting", body: `Come back for five minutes whenever you can.${next}`, url: "/flash", tag: "daily" };
  return null; // away a long time: don't keep asking
}

/** In the evening, when a streak of 2+ days ends at midnight. */
export function nudgeMessage(r: { streak: number; last_active: string | null }, today: string): Push | null {
  if (!r.last_active || daysBetween(r.last_active, today) !== 1 || r.streak < 2) return null;
  return { title: `Your ${r.streak}-day streak ends at midnight`, body: "One 5-minute session keeps it. It's quicker than you think.", url: "/flash", tag: "streak" };
}

const NUDGE_TIME = "20:00";

async function send(row: { endpoint: string; p256dh: string; auth: string }, msg: Push): Promise<"ok" | "gone" | "error"> {
  try {
    await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify(msg), { TTL: 6 * 3600 });
    return "ok";
  } catch (err) {
    const code = (err as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) return "gone";
    logger.warn({ code }, "reminder push failed");
    return "error";
  }
}

let lastTick = 0;
/** Sends what's due. Safe to call often: each message goes once a day. */
export async function tick(now = new Date()): Promise<{ sent: number; checked: number }> {
  if (Date.now() - lastTick < 30_000) return { sent: 0, checked: 0 };
  lastTick = Date.now();
  if (!(await table()) || !(await configureWebPush())) return { sent: 0, checked: 0 };
  const p = (await getPool())!;
  const { rows } = await p.query(`SELECT * FROM learn_reminders`);
  let sent = 0;
  for (const r of rows) {
    if (!validTz(r.tz)) continue;
    const { date, hhmm } = localNow(r.tz, now);
    if (hhmm >= "23:00") continue; // never late at night
    let msg: Push | null = null;
    let field: "last_sent_date" | "last_nudge_date" | null = null;
    if (hhmm >= NUDGE_TIME && r.last_nudge_date !== date) {
      msg = nudgeMessage(r, date);
      field = "last_nudge_date";
    }
    if (!msg && hhmm >= r.reminder_time && r.last_sent_date !== date) {
      msg = dailyMessage(r, date);
      field = "last_sent_date";
    }
    if (!msg || !field) continue;
    const res = await send(r, msg);
    if (res === "gone") await p.query(`DELETE FROM learn_reminders WHERE endpoint = $1`, [r.endpoint]);
    else {
      // a nudge that comes before the daily time counts as the day's reminder
      await p.query(
        field === "last_nudge_date"
          ? `UPDATE learn_reminders SET last_nudge_date = $2, last_sent_date = $2 WHERE endpoint = $1`
          : `UPDATE learn_reminders SET last_sent_date = $2 WHERE endpoint = $1`,
        [r.endpoint, date],
      );
      if (res === "ok") sent++;
    }
  }
  return { sent, checked: rows.length };
}

export async function sendTest(endpoint: string): Promise<boolean> {
  if (!(await table()) || !(await configureWebPush())) return false;
  const { rows } = await (await getPool())!.query(`SELECT * FROM learn_reminders WHERE endpoint = $1`, [endpoint]);
  if (!rows[0]) return false;
  return (await send(rows[0], { title: "Reminders are on", body: "This is how HURUF will remind you to practise. Tap to start 5 minutes.", url: "/flash", tag: "test" })) === "ok";
}

let timer: NodeJS.Timeout | null = null;
export function startReminderScheduler() {
  if (timer) return;
  timer = setInterval(() => void tick().catch(() => {}), 60_000);
  timer.unref();
  void loadVapidKeys();
}
