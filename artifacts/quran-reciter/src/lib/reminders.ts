// Daily learning reminders on this device (web push through the service worker).
import { loadEngagement, streakOf, localDate } from "@/lib/engagement";
import { planFlash } from "@/lib/flash";

const KEY = "huruf.reminder";
export const REMINDER_CHANGED = "huruf:reminder-changed";
const api = (p: string) => `${import.meta.env.BASE_URL}api/${p}`;

export interface ReminderSetting {
  enabled: boolean;
  time: string; // HH:MM
  endpoint?: string;
}

export function loadReminder(): ReminderSetting {
  try {
    return { enabled: false, time: "19:00", ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<ReminderSetting>) };
  } catch {
    return { enabled: false, time: "19:00" };
  }
}
function saveSetting(s: ReminderSetting) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(REMINDER_CHANGED));
}

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** iPhones and iPads only get notifications from the app added to the Home Screen. */
export const needsHomeScreen = () => {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
};

const b64ToBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** A short line about what's next, for the reminder text. */
function nextUpLine(): string | null {
  try {
    const p = planFlash();
    if (p.lesson) return `Next: ${p.lesson.track.title}, ${p.lesson.level.title}`;
    if (p.current) return `Next: the ${p.current.level.title} quiz`;
    if (p.vocabDue) return `${p.vocabDue} word${p.vocabDue > 1 ? "s" : ""} to review`;
    return null;
  } catch {
    return null;
  }
}

function progressInfo() {
  const e = loadEngagement();
  const st = streakOf(e);
  const lastActive = [...e.days].sort().at(-1) ?? null;
  return { streak: st.current, lastActive, nextUp: nextUpLine() };
}

async function subscription(): Promise<PushSubscription> {
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`));
  await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  const r = await fetch(api("reminders/key"));
  const { publicKey } = (await r.json()) as { publicKey: string | null };
  if (!publicKey) throw new Error("Reminders aren't set up on the server yet.");
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
}

/** Turns reminders on (asks the browser's permission) or updates the time. */
export async function enableReminders(time: string): Promise<void> {
  if (!pushSupported()) throw new Error("This browser can't show reminders.");
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings, then try again.");
  const sub = await subscription();
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const r = await fetch(api("reminders"), {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subscription: json, time, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...progressInfo() }),
  });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't turn on reminders.");
  saveSetting({ enabled: true, time, endpoint: json.endpoint });
}

export async function disableReminders(): Promise<void> {
  const s = loadReminder();
  if (s.endpoint)
    await fetch(api("reminders"), { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: s.endpoint }) }).catch(() => {});
  saveSetting({ ...s, enabled: false });
}

export async function sendTestReminder(): Promise<boolean> {
  const s = loadReminder();
  if (!s.endpoint) return false;
  const r = await fetch(api("reminders/test"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: s.endpoint }) });
  return Boolean(((await r.json().catch(() => ({}))) as { ok?: boolean }).ok);
}

let timer: number | null = null;
/** Tells the server about today's practice, so it doesn't remind someone who already practised. */
export function reportActivity() {
  const s = loadReminder();
  if (!s.enabled || !s.endpoint) return;
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    void fetch(api("reminders/activity"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: s.endpoint, ...progressInfo() }),
    }).catch(() => {});
  }, 2000);
}

let installed = false;
export function installReminderReporting() {
  if (installed) return;
  installed = true;
  window.addEventListener("huruf:activity", reportActivity);
  reportActivity();
}

export const todayLocal = localDate;
