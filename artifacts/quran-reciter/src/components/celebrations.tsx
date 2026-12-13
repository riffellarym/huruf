import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Award, BookOpen, Crown, Flame, Library, Lightbulb, Mic, PartyPopper, Sparkles, Star, X, Zap, type LucideIcon } from "lucide-react";
import {
  CELEBRATE,
  ENGAGEMENT_CHANGED,
  badgeById,
  loadEngagement,
  streakOf,
  type Badge,
  type Celebration,
} from "@/lib/engagement";
import { cn } from "@/lib/utils";

const ICONS: Record<Badge["icon"], LucideIcon> = {
  mic: Mic,
  sparkles: Sparkles,
  flame: Flame,
  award: Award,
  book: BookOpen,
  zap: Zap,
  library: Library,
  lightbulb: Lightbulb,
  crown: Crown,
  star: Star,
};

export function BadgeIcon({ badge, earned = true, className }: { badge: Badge; earned?: boolean; className?: string }) {
  const Icon = ICONS[badge.icon];
  return (
    <span
      className={cn(
        "grid place-items-center rounded-2xl",
        earned ? "bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-[0_6px_18px_-6px_rgba(217,119,6,0.6)]" : "bg-muted text-muted-foreground/60",
        className,
      )}
      aria-hidden
    >
      <Icon className="h-1/2 w-1/2" />
    </span>
  );
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Congratulations for new badges, streak days and cleared levels, one at a time. */
export function Celebrations() {
  const [queue, setQueue] = useState<Celebration[]>([]);
  useEffect(() => {
    const on = (e: Event) => setQueue((q) => [...q, (e as CustomEvent<Celebration>).detail].slice(-5));
    window.addEventListener(CELEBRATE, on);
    return () => window.removeEventListener(CELEBRATE, on);
  }, []);
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const t = window.setTimeout(() => setQueue((q) => q.slice(1)), current.kind === "badge" ? 7000 : 5000);
    return () => window.clearTimeout(t);
  }, [current]);
  if (!current) return null;
  const badge = current.badgeId ? badgeById(current.badgeId) : undefined;
  return (
    <div className="fixed inset-x-0 top-3 z-[60] flex justify-center px-4 pointer-events-none" role="status" aria-live="polite">
      <div
        key={current.title + current.body}
        className="celebrate-in pointer-events-auto w-full max-w-sm rounded-3xl border border-amber-400/60 bg-card shadow-2xl p-4 flex items-center gap-3.5"
        data-testid="celebration"
      >
        {badge ? (
          <BadgeIcon badge={badge} className="h-14 w-14 shrink-0" />
        ) : (
          <span className="h-14 w-14 shrink-0 grid place-items-center rounded-2xl bg-primary text-accent" aria-hidden>
            {current.kind === "streak" ? <Flame className="h-7 w-7" /> : <PartyPopper className="h-7 w-7" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-700">
            {current.kind === "badge" ? "New badge · Mabrook!" : current.kind === "streak" ? "Streak" : "Mabrook!"}
          </p>
          <p className="font-medium leading-tight" data-testid="celebration-title">{current.title}</p>
          <p className="text-xs text-muted-foreground">{current.body}</p>
          {badge && (
            <Link href="/achievements" className="text-xs text-primary underline underline-offset-2" onClick={() => setQueue((q) => q.slice(1))}>
              See your badges
            </Link>
          )}
        </div>
        <button
          type="button"
          onClick={() => setQueue((q) => q.slice(1))}
          aria-label="Close"
          className={cn("h-8 w-8 shrink-0 grid place-items-center rounded-full text-muted-foreground hover:bg-secondary", FOCUS_RING)}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function useStreak() {
  const [s, setS] = useState(() => streakOf(loadEngagement()));
  useEffect(() => {
    const on = () => setS(streakOf(loadEngagement()));
    window.addEventListener(ENGAGEMENT_CHANGED, on);
    window.addEventListener("focus", on);
    const t = window.setInterval(on, 60_000);
    return () => {
      window.removeEventListener(ENGAGEMENT_CHANGED, on);
      window.removeEventListener("focus", on);
      window.clearInterval(t);
    };
  }, []);
  return s;
}

/** The day streak, in the menu and the phone header. */
export function StreakPill({ className }: { className?: string }) {
  const s = useStreak();
  return (
    <Link
      href="/achievements"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 h-8 text-xs font-medium",
        s.doneToday ? "border-amber-400/70 bg-amber-100/70 text-amber-900" : "border-border bg-card text-muted-foreground",
        FOCUS_RING,
        className,
      )}
      aria-label={`${s.current}-day streak${s.doneToday ? ", done today" : s.atRisk ? ", practise today to keep it" : ""}`}
      data-testid="streak-pill"
    >
      <Flame className={cn("h-3.5 w-3.5", s.doneToday ? "text-amber-600" : "text-muted-foreground")} aria-hidden />
      {s.current}
      <span className="sr-only sm:not-sr-only">{s.current === 1 ? "day" : "days"}</span>
    </Link>
  );
}
