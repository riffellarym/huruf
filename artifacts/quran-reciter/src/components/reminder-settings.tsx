import { useEffect, useState } from "react";
import { Bell, BellOff, Loader2, Send } from "lucide-react";
import {
  REMINDER_CHANGED,
  disableReminders,
  enableReminders,
  loadReminder,
  needsHomeScreen,
  pushSupported,
  sendTestReminder,
} from "@/lib/reminders";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Daily reminder on this device: on/off, the time, and a test. */
export function ReminderSettings() {
  const [s, setS] = useState(loadReminder);
  const [time, setTime] = useState(s.time);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const on = () => setS(loadReminder());
    window.addEventListener(REMINDER_CHANGED, on);
    return () => window.removeEventListener(REMINDER_CHANGED, on);
  }, []);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  };

  const supported = pushSupported();
  const homeScreen = supported && needsHomeScreen();

  return (
    <section id="reminders" className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid="reminder-settings">
      <div className="flex items-start gap-3">
        <span className={cn("h-10 w-10 rounded-xl grid place-items-center shrink-0", s.enabled ? "bg-primary text-accent" : "bg-muted text-muted-foreground")}>
          {s.enabled ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
        </span>
        <div className="flex-1">
          <h2 className="text-sm font-semibold">Daily reminder</h2>
          <p className="text-xs text-muted-foreground">
            {s.enabled
              ? `On, at ${s.time} on this device. If you haven't practised that day, HURUF reminds you, and in the evening if your streak is about to end.`
              : "Get a nudge at the time you choose, only on days you haven't practised yet."}
          </p>
        </div>
      </div>
      {!supported ? (
        <p className="text-xs text-muted-foreground">This browser can't show reminders. Try Chrome, Edge or Firefox, or Safari on a Mac.</p>
      ) : homeScreen ? (
        <p className="text-xs rounded-xl bg-secondary/60 p-3">
          On iPhone and iPad, reminders work once HURUF is on your Home Screen: tap Share, then <strong>Add to Home Screen</strong>, and open HURUF from there.
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="block text-xs font-medium">Time</span>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={cn("h-11 rounded-xl border border-border bg-background px-3 text-sm", FOCUS_RING)}
              data-testid="input-reminder-time"
            />
          </label>
          <button
            type="button"
            disabled={busy || !time || (s.enabled && time === s.time)}
            onClick={() => void run(() => enableReminders(time), s.enabled ? "Reminder time changed." : "Reminders are on.")}
            className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50", FOCUS_RING)}
            data-testid="button-enable-reminders"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {s.enabled ? "Change time" : "Turn on reminders"}
          </button>
          {s.enabled && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (!(await sendTestReminder())) throw new Error("The test couldn't be sent. Turn reminders off and on again.");
                  }, "Test sent. It should appear in a few seconds.")
                }
                className={cn("min-h-[44px] px-3 rounded-xl border text-sm inline-flex items-center gap-1.5", FOCUS_RING)}
                data-testid="button-test-reminder"
              >
                <Send className="h-4 w-4" /> Send a test
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(disableReminders, "Reminders are off.")}
                className={cn("min-h-[44px] px-3 rounded-xl text-sm text-muted-foreground underline underline-offset-2", FOCUS_RING)}
                data-testid="button-disable-reminders"
              >
                Turn off
              </button>
            </>
          )}
        </div>
      )}
      {msg && (
        <p role="status" className={cn("text-xs", msg.ok ? "text-emerald-800" : "text-destructive")} data-testid="reminder-msg">
          {msg.text}
        </p>
      )}
    </section>
  );
}
