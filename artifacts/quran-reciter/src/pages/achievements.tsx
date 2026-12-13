import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Flame, Trophy, Zap } from "lucide-react";
import { BadgeIcon, useStreak } from "@/components/celebrations";
import { ReminderSettings } from "@/components/reminder-settings";
import { BADGES, ENGAGEMENT_CHANGED, loadEngagement, localDate } from "@/lib/engagement";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export default function AchievementsPage() {
  const streak = useStreak();
  const [s, setS] = useState(loadEngagement);
  useEffect(() => {
    const on = () => setS(loadEngagement());
    window.addEventListener(ENGAGEMENT_CHANGED, on);
    return () => window.removeEventListener(ENGAGEMENT_CHANGED, on);
  }, []);

  // the last 14 days, oldest first
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    return { date: localDate(d), label: d.toLocaleDateString([], { weekday: "narrow" }), active: s.days.includes(localDate(d)) };
  });
  const earned = BADGES.filter((b) => s.badges[b.id]);
  const c = (k: keyof typeof s.counts) => s.counts[k] ?? 0;

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4 w-full">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Trophy className="h-5 w-5 text-primary" aria-hidden /> Achievements
        </h1>
        <p className="text-sm text-muted-foreground">Your streak, your badges, and a reminder to come back each day.</p>
      </header>

      <section className="rounded-3xl quran-card text-primary-foreground p-5 space-y-4" data-testid="streak-card">
        <div className="flex flex-wrap items-center gap-4">
          <span className={cn("h-16 w-16 rounded-2xl grid place-items-center", streak.doneToday ? "bg-amber-400 text-amber-950" : "bg-primary-foreground/10 text-accent")}>
            <Flame className="h-8 w-8" aria-hidden />
          </span>
          <div className="flex-1 min-w-[160px]">
            <p className="font-serif text-3xl leading-none" data-testid="streak-count">
              {streak.current} {streak.current === 1 ? "day" : "days"}
            </p>
            <p className="text-sm text-primary-foreground/75 mt-1">
              {streak.doneToday
                ? "Done for today. Come back tomorrow to keep it going."
                : streak.atRisk
                  ? "Practise anything today to keep your streak."
                  : "Practise anything today to start a streak."}
            </p>
            <p className="text-xs text-primary-foreground/60 mt-0.5">Best: {streak.best} {streak.best === 1 ? "day" : "days"}</p>
          </div>
          {!streak.doneToday && (
            <Link href="/flash" className={cn("min-h-[44px] px-4 rounded-xl bg-accent text-accent-foreground text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}>
              <Zap className="h-4 w-4" /> 5-minute session
            </Link>
          )}
        </div>
        <ol className="grid grid-cols-14 gap-1.5" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }} aria-label="The last 14 days">
          {days.map((d) => (
            <li key={d.date} className="flex flex-col items-center gap-1">
              <span
                className={cn("h-7 w-full max-w-7 rounded-lg", d.active ? "bg-amber-400" : "bg-primary-foreground/10")}
                title={`${d.date}${d.active ? ": practised" : ""}`}
                aria-label={`${d.date}${d.active ? ", practised" : ", no practice"}`}
              />
              <span className="text-[10px] text-primary-foreground/60" aria-hidden>{d.label}</span>
            </li>
          ))}
        </ol>
      </section>

      <ReminderSettings />

      <section className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid="badges">
        <h2 className="text-sm font-semibold">
          Badges <span className="text-muted-foreground font-normal">· {earned.length} of {BADGES.length}</span>
        </h2>
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {BADGES.map((b) => {
            const at = s.badges[b.id];
            return (
              <li key={b.id} className={cn("rounded-2xl border p-3 flex items-center gap-3", at ? "bg-amber-50/70 border-amber-300/60" : "bg-background")} data-testid={`badge-${b.id}`} data-earned={Boolean(at)}>
                <BadgeIcon badge={b} earned={Boolean(at)} className="h-11 w-11 shrink-0" />
                <div className="min-w-0">
                  <p className={cn("text-sm font-medium leading-tight", !at && "text-muted-foreground")}>{b.title}</p>
                  <p className="text-[11px] text-muted-foreground leading-snug">{at ? `Earned ${new Date(at).toLocaleDateString()}` : b.description}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-3xl border bg-card/90 p-5" data-testid="totals">
        <h2 className="text-sm font-semibold mb-3">So far</h2>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          {(
            [
              ["Recitations checked", c("recitation")],
              ["Levels cleared", c("level")],
              ["5-minute sessions", c("flash")],
              ["Words saved", c("word")],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="rounded-2xl bg-secondary/60 py-3">
              <dd className="font-serif text-2xl text-primary">{n}</dd>
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
