// Keeps a signed-in learner's progress in their account. Progress stays where it is today (localStorage,
// and IndexedDB for the Ramadan plan); writes to those keys are noticed here and uploaded a moment later.
// At sign-in the account and the device are merged: the newer copy of each store wins, and the mistake
// histories are combined.

export const SYNC_KEYS = [
  "huruf.track",
  "huruf.foundationTracks",
  "huruf.mistakeLog",
  "huruf.practicePlans",
  "huruf.challenges",
  "huruf.myReviews",
  "huruf.analysisModel",
  "huruf.tajweedColors",
  "huruf.autoNext",
  "huruf.engagement",
  "huruf.vocab",
  "huruf.meaningQuiz",
] as const;
const KHATM = "khatm";
const META = "huruf.syncMeta";
const RELOADED = "huruf.syncReloaded";
export const SYNC_STATUS_EVENT = "huruf:sync-status";

export type SyncStatus = "off" | "syncing" | "saved" | "error";
let status: SyncStatus = "off";
let signedIn = false;
let applying = false;
const pending = new Map<string, number>();
let timer: number | null = null;

const setStatus = (s: SyncStatus) => {
  status = s;
  window.dispatchEvent(new CustomEvent(SYNC_STATUS_EVENT, { detail: s }));
};
export const syncStatus = () => status;

const readMeta = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(META) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
};
const writeMeta = (m: Record<string, number>) => {
  applying = true;
  try {
    localStorage.setItem(META, JSON.stringify(m));
  } finally {
    applying = false;
  }
};
const touch = (key: string, at = Date.now()) => {
  const m = readMeta();
  m[key] = at;
  writeMeta(m);
};

// ---------- the Ramadan plan (IndexedDB), passed in by khatm-store to avoid a circular import ----------

type KhatmIO = { load: () => Promise<unknown>; save: (v: unknown) => Promise<void> };
let khatmIO: KhatmIO | null = null;
export function registerKhatm(io: KhatmIO) {
  khatmIO = io;
}
/** khatm-store calls this after each save */
export function khatmChanged() {
  if (applying) return;
  touch(KHATM);
  schedule(KHATM);
}

// ---------- noticing changes ----------

let installed = false;
export function installSync() {
  if (installed) return;
  installed = true;
  const proto = Object.getPrototypeOf(localStorage) as Storage;
  const origSet = proto.setItem;
  const origRemove = proto.removeItem;
  proto.setItem = function (this: Storage, key: string, value: string) {
    origSet.call(this, key, value);
    if (this === localStorage && !applying && (SYNC_KEYS as readonly string[]).includes(key)) {
      touch(key);
      schedule(key);
    }
  };
  proto.removeItem = function (this: Storage, key: string) {
    origRemove.call(this, key);
    if (this === localStorage && !applying && (SYNC_KEYS as readonly string[]).includes(key)) {
      touch(key);
      schedule(key);
    }
  };
  window.addEventListener("focus", () => {
    if (signedIn && Date.now() - lastPull > 60_000) void pullAndMerge();
  });
}

function schedule(key: string) {
  if (!signedIn) return;
  pending.set(key, Date.now());
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 1500);
}

async function localValue(key: string): Promise<unknown> {
  if (key === KHATM) return khatmIO ? await khatmIO.load() : undefined;
  const raw = localStorage.getItem(key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

async function upload(key: string, value: unknown, updatedAt: number) {
  const res = await fetch(`${import.meta.env.BASE_URL}api/progress/${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: value ?? null, updatedAt }),
  });
  if (!res.ok) throw new Error(String(res.status));
}

async function flush() {
  timer = null;
  if (!signedIn || pending.size === 0) return;
  const keys = [...pending.keys()];
  pending.clear();
  setStatus("syncing");
  try {
    const meta = readMeta();
    for (const k of keys) await upload(k, await localValue(k), meta[k] ?? Date.now());
    setStatus("saved");
  } catch {
    keys.forEach((k) => pending.set(k, Date.now()));
    setStatus("error");
    timer = window.setTimeout(() => void flush(), 15_000);
  }
}

// ---------- merging at sign-in ----------

// the server stores JSON as jsonb, which reorders object keys: compare by content, not by text
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v as object)
          .sort()
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
          .join(",")}}`
      : JSON.stringify(v ?? null);
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

type Entry = { at: string; verseKey: string; source?: string };
const mergeLogs = (a: unknown, b: unknown) => {
  const all = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])] as Entry[];
  const seen = new Set<string>();
  return all
    .filter((e) => {
      const id = `${e.at}|${e.verseKey}|${e.source ?? ""}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .sort((x, y) => (x.at < y.at ? -1 : 1))
    .slice(-400);
};

let lastPull = 0;
async function pullAndMerge(): Promise<boolean> {
  lastPull = Date.now();
  setStatus("syncing");
  const res = await fetch(`${import.meta.env.BASE_URL}api/progress`);
  if (!res.ok) {
    setStatus("error");
    return false;
  }
  const { progress } = (await res.json()) as { progress: Record<string, { value: unknown; updatedAt: number }> };
  const meta = readMeta();
  let changed = false;
  for (const key of [...SYNC_KEYS, KHATM]) {
    const server = progress[key];
    const local = await localValue(key);
    // progress made here before signing in has no date: the account's copy is taken over it
    const localAt = meta[key] ?? (local !== undefined ? 1 : 0);
    if (key === "huruf.mistakeLog" && server && local !== undefined) {
      const merged = mergeLogs(server.value, local);
      const now = Date.now();
      if (!same(merged, local)) {
        applying = true;
        localStorage.setItem(key, JSON.stringify(merged));
        applying = false;
        changed = true;
      }
      meta[key] = now;
      await upload(key, merged, now);
      continue;
    }
    if (server && server.updatedAt >= localAt) {
      if (!same(server.value, local)) {
        applying = true;
        try {
          if (key === KHATM) await khatmIO?.save(server.value);
          else if (server.value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, typeof server.value === "string" ? server.value : JSON.stringify(server.value));
        } finally {
          applying = false;
        }
        changed = true;
      }
      meta[key] = server.updatedAt;
    } else if (local !== undefined) {
      const at = localAt > 1 ? localAt : Date.now();
      meta[key] = at;
      await upload(key, local, at);
    }
  }
  writeMeta(meta);
  setStatus("saved");
  return changed;
}

/** Called when a user is known to be signed in (page load or sign-in). */
export async function startSync() {
  installSync();
  if (signedIn) return;
  signedIn = true;
  try {
    const changed = await pullAndMerge();
    // the account had newer progress: reload once so every screen reads it
    if (changed && !sessionStorage.getItem(RELOADED)) {
      sessionStorage.setItem(RELOADED, "1");
      window.location.reload();
      return;
    }
    sessionStorage.removeItem(RELOADED);
  } catch {
    setStatus("error");
  }
}

/** Signing out: stop syncing and clear this device's copy, so the next person starts fresh. */
export async function stopSync({ clearDevice }: { clearDevice: boolean }) {
  if (timer) {
    window.clearTimeout(timer);
    await flush();
  }
  signedIn = false;
  setStatus("off");
  if (!clearDevice) return;
  applying = true;
  try {
    for (const k of SYNC_KEYS) localStorage.removeItem(k);
    localStorage.removeItem(META);
    await khatmIO?.save({ plan: null, readPages: {}, bookmark: null });
  } finally {
    applying = false;
  }
}
