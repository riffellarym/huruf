/** Client-side Web Push + PWA helper for Ramadan Khatm reminders. */

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone)
  );
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  } catch {
    return null;
  }
}

export async function enablePushReminders(params: {
  reminderTimes: string[];
  eveningNudge: boolean;
  todayCompletedDate: string | null;
}): Promise<{ ok: true; endpoint: string } | { ok: false; error: string }> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      error: isIosDevice() && !isStandalonePwa()
        ? "On iPhone, add HURUF to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on reminders."
        : "Browser push notifications are not supported on this device.",
    };
  }

  // Ask for notification permission ONLY when the learner turns reminders on
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      error: "Notification permission was not granted. You can enable it in your browser settings.",
    };
  }

  const keyRes = await fetch(`${import.meta.env.BASE_URL}api/push/vapid-public-key`);
  const keyData = (await keyRes.json().catch(() => ({}))) as {
    configured?: boolean;
    publicKey?: string | null;
  };
  if (!keyData.configured || !keyData.publicKey) {
    return {
      ok: false,
      error: "Push reminders need VAPID keys configured on the server before subscriptions can be created.",
    };
  }

  const reg = await registerServiceWorker();
  if (!reg) {
    return { ok: false, error: "Could not register the HURUF service worker." };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as BufferSource,
    });
  }

  const subJson = sub.toJSON();
  const res = await fetch(`${import.meta.env.BASE_URL}api/push/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subscription: {
        endpoint: sub.endpoint,
        keys: subJson.keys,
      },
      reminderTimes: params.reminderTimes,
      timezoneOffsetMin: new Date().getTimezoneOffset(),
      eveningNudge: params.eveningNudge,
      todayCompletedDate: params.todayCompletedDate,
    }),
  });

  if (!res.ok) {
    return { ok: false, error: "Could not save reminder subscription on the server." };
  }

  return { ok: true, endpoint: sub.endpoint };
}

export async function syncPushTodayCompleted(
  endpoint: string | null | undefined,
  todayCompletedDate: string | null,
): Promise<void> {
  if (!endpoint) return;
  try {
    await fetch(`${import.meta.env.BASE_URL}api/push/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint, todayCompletedDate }),
    });
  } catch {
    // ignore background sync errors
  }
}

export async function disablePushReminders(storedEndpoint?: string | null): Promise<void> {
  let endpoint = storedEndpoint ?? null;
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        endpoint = sub.endpoint;
        await sub.unsubscribe();
      }
    } catch {
      // ignore
    }
  }

  if (endpoint) {
    try {
      await fetch(`${import.meta.env.BASE_URL}api/push/subscribe`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
    } catch {
      // ignore
    }
  }
}
