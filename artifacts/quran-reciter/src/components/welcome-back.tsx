import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Flame, Zap } from "lucide-react";
import { useStreak } from "@/components/celebrations";
import { loadEngagement, localDate } from "@/lib/engagement";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const KEY = "huruf.welcomeDismissed";

/**
 * In-app nudge: after a few days away, a welcome back; on an evening with a streak at stake, a reminder.
 * Once a day at most, and not on the 5-minute session page itself.
 */
export function WelcomeBack() {
  const [location] = useLocation();
  const streak = useStreak();
  const today = localDate();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === today;
    } catch {
      return false;
    }
  });
  if (dismissed || location === "/flash" || streak.doneToday) return null;
  const days = loadEngagement().days;
  if (days.length === 0) return null; // new learners have the app itself to discover
  const last = [...days].sort().at(-1)!;
  const away = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${last}T12:00:00`)) / 86_400_000);
  const evening = new Date().getHours() >= 17;
  let title: string | null = null;
  let body = "";
  if (away >= 2) {
    title = "Welcome back";
    body = "We kept your place. Five minutes is a good way to start again.";
  } else if (streak.atRisk && streak.current >= 2 && evening) {
    title = `Your ${streak.current}-day streak ends at midnight`;
    body = "One 5-minute session keeps it going.";
  }
  if (!title) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, today);
    } catch {
      /* storage unavailable */
    }
    setDismissed(true);
  };
  return (
    <div role="status" className="mx-4 mt-3 rounded-2xl border border-amber-400/60 bg-amber-50 text-amber-950 px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" data-testid="welcome-back">
      <Flame className="h-4 w-4 text-amber-600 shrink-0" aria-hidden />
      <span className="flex-1 min-w-[200px]">
        <strong>{title}.</strong> {body}
      </span>
      <Link href="/flash" onClick={close} className={cn("min-h-9 px-3 rounded-xl bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)} data-testid="welcome-start">
        <Zap className="h-3.5 w-3.5" /> Start 5 minutes
      </Link>
      <button type="button" onClick={close} className={cn("text-xs underline underline-offset-2 text-amber-900/70", FOCUS_RING)}>
        Not now
      </button>
    </div>
  );
}
