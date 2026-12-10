import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import {
  Target,
  TrendingDown,
  TrendingUp,
  Minus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  BookOpen,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { clearLog } from "@/lib/mistake-log";
import type { Recommendation } from "@/lib/patterns";
import { lessonsForMistake } from "@/lib/mistake-lessons";
import { PLAN_STATE_LABEL, planStatus, type PlanStatus } from "@/lib/practice-plans";
import { useWeakSpots } from "@/lib/use-weak-spots";
import { toMushaf } from "@/lib/mushaf";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Stat({ label, value, hint, children }: { label: string; value?: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card/90 p-3.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      {value !== undefined && <p className="text-xl font-semibold tabular-nums">{value}</p>}
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function StatusPill({ status, className }: { status: PlanStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px] font-medium rounded-full px-2 py-0.5 border",
        status.state === "completed"
          ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-800"
          : status.state === "in_progress"
            ? "border-accent/50 bg-accent/15 text-foreground"
            : "border-border bg-background text-muted-foreground",
        className,
      )}
      data-testid="pill-plan-status"
    >
      {status.state === "completed" && <CheckCircle2 className="h-3 w-3" aria-hidden />}
      {PLAN_STATE_LABEL[status.state]}
      {status.state === "in_progress" && ` · ${status.doneCount}/${status.total}`}
    </span>
  );
}

export function KindBadge({ kind }: { kind: Recommendation["kind"] }) {
  return (
    <span
      className={cn(
        "inline-block text-[10px] font-medium rounded-full border px-2 py-0.5",
        kind === "clear" ? "border-rose-500/40 text-rose-900 bg-rose-500/10" : "border-amber-500/50 text-amber-900 bg-amber-500/10",
      )}
    >
      {kind === "clear" ? "Clear mistake (اللحن الجلي)" : "Tajweed (اللحن الخفي)"}
    </span>
  );
}

/** One panel: swipe (or use the arrows) through the recommended practice plans. */
function RecommendationCarousel({ recs, statuses }: { recs: Recommendation[]; statuses: PlanStatus[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const goTo = (i: number) => {
    const el = scroller.current;
    if (!el) return;
    const k = Math.max(0, Math.min(recs.length - 1, i));
    el.scrollTo({ left: k * el.clientWidth, behavior: "smooth" });
    setAt(k);
  };
  return (
    <div className="rounded-3xl border bg-card/90 overflow-hidden" data-testid="carousel-recs">
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className="flex overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-roledescription="carousel"
      >
        {recs.map((r, i) => {
          const st = statuses[i]!;
          const pct = st.total ? Math.round((st.doneCount / st.total) * 100) : 0;
          return (
            <div
              key={r.id}
              className="w-full shrink-0 snap-center p-4 sm:p-5"
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${recs.length}: ${r.title}`}
              data-testid={`slide-rec-${r.id}`}
            >
              <Link
                href={`/insights/plan/${encodeURIComponent(r.id)}`}
                className={cn("block rounded-2xl space-y-3 group", FOCUS_RING)}
                data-testid={`link-plan-${r.id}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <KindBadge kind={r.kind} />
                  <StatusPill status={st} />
                  <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">×{r.count}</span>
                </div>
                <h3 className="font-serif text-xl text-primary leading-snug">{r.title}</h3>
                <p className="text-sm text-muted-foreground line-clamp-2">{r.why}</p>
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn("h-full rounded-full transition-[width]", st.state === "completed" ? "bg-emerald-600" : "bg-primary")}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {st.doneCount} of {st.total} steps done
                  </p>
                </div>
                <span
                  className={cn(
                    "inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-medium",
                    st.state === "completed" ? "border border-emerald-600/40 text-emerald-800" : "bg-primary text-primary-foreground",
                  )}
                >
                  {st.state === "not_started" ? "Start practice plan" : st.state === "in_progress" ? "Continue plan" : "Review plan"}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </div>
          );
        })}
      </div>
      {recs.length > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
          <button
            type="button"
            onClick={() => goTo(at - 1)}
            disabled={at === 0}
            aria-label="Previous recommendation"
            data-testid="button-rec-prev"
            className={cn("h-10 w-10 grid place-items-center rounded-xl hover:bg-secondary disabled:opacity-30", FOCUS_RING)}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-1.5" aria-hidden>
            {recs.map((r, i) => (
              <button
                key={r.id}
                type="button"
                tabIndex={-1}
                onClick={() => goTo(i)}
                className={cn(
                  "h-2 rounded-full transition-all",
                  i === at ? "w-5 bg-primary" : statuses[i]!.state === "completed" ? "w-2 bg-emerald-600" : "w-2 bg-border",
                )}
              />
            ))}
          </div>
          <span className="sr-only" aria-live="polite">{`${at + 1} of ${recs.length}`}</span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground tabular-nums" data-testid="text-rec-position">
              {at + 1} / {recs.length}
            </span>
            <button
              type="button"
              onClick={() => goTo(at + 1)}
              disabled={at >= recs.length - 1}
              aria-label="Next recommendation"
              data-testid="button-rec-next"
              className={cn("h-10 w-10 grid place-items-center rounded-xl hover:bg-secondary disabled:opacity-30", FOCUS_RING)}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function InsightsPage() {
  const { log, plans, patterns: p } = useWeakSpots();
  const statuses = useMemo(() => p.recommendations.map((r) => planStatus(r, plans[r.id], log)), [p, plans, log]);
  const completed = statuses.filter((s) => s.state === "completed").length;

  // Lessons that match the logged mistakes, most needed first
  const lessonShortcuts = useMemo(() => {
    const m = new Map<string, { href: string; label: string; count: number }>();
    for (const e of log) {
      for (const x of e.mistakes) {
        for (const l of lessonsForMistake({ type: x.t, expectedLetter: x.e })) {
          const c = m.get(l.href) ?? { ...l, count: 0 };
          c.count += 1;
          m.set(l.href, c);
        }
      }
    }
    return [...m.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  }, [log]);

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Target className="h-5 w-5 text-primary" aria-hidden /> My weak spots
          </h1>
          <p className="text-sm text-muted-foreground">
            Patterns in the mistakes the app has found in your recitations, and practice plans to fix them.
          </p>
        </header>

        {p.attempts === 0 ? (
          <div className="rounded-2xl border bg-card/80 p-4 text-sm space-y-2" data-testid="text-no-data">
            <p>No recordings analysed yet.</p>
            <p className="text-muted-foreground">
              Record a few ayat in <Link href="/" className="text-primary underline underline-offset-2">Ayah Practice</Link> or
              the <Link href="/track" className="text-primary underline underline-offset-2">Learning track</Link>, and your patterns will appear here.
            </p>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground" data-testid="text-sample">
              Based on {p.attempts} analysed recording{p.attempts === 1 ? "" : "s"} ({p.words} words)
              {p.firstAt ? ` since ${new Date(p.firstAt).toLocaleDateString()}` : ""}.
            </p>

            {/* Key numbers */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" data-testid="weak-stats">
              <Stat label="Clear mistakes" value={String(p.clearPer100)} hint="per 100 words" />
              <Stat label="Tajweed remarks" value={String(p.tajweedPer100)} hint="per 100 words" />
              <Stat label="Trend">
                {p.trend ? (
                  <>
                    <p className="text-sm font-semibold flex items-center gap-1 mt-1" data-testid="text-trend">
                      {p.trend.direction === "better" ? <TrendingDown className="h-4 w-4 text-emerald-700" aria-hidden />
                        : p.trend.direction === "worse" ? <TrendingUp className="h-4 w-4 text-rose-700" aria-hidden />
                        : <Minus className="h-4 w-4" aria-hidden />}
                      {p.trend.direction === "better" ? "Improving" : p.trend.direction === "worse" ? "More mistakes" : "Steady"}
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">{p.trend.earlier} → {p.trend.recent}</p>
                  </>
                ) : (
                  <p className="text-[11px] mt-1">After 6 recordings</p>
                )}
              </Stat>
              <Stat
                label="Plans completed"
                value={p.recommendations.length ? `${completed} / ${p.recommendations.length}` : "–"}
                hint={p.recommendations.length ? "practice plans" : "none yet"}
              />
            </div>

            {/* Recommended practice: one panel */}
            <section aria-labelledby="recs-heading" className="space-y-2">
              <h2 id="recs-heading" className="text-base font-semibold">Recommended practice</h2>
              {!p.enoughData ? (
                <p className="text-sm rounded-2xl border bg-card/80 p-4">
                  Keep going: after 3 analysed recordings there's enough to spot patterns.
                </p>
              ) : p.recommendations.length === 0 ? (
                <p className="text-sm rounded-2xl border bg-card/80 p-4 text-emerald-800">
                  No repeated mistakes so far. Keep practising new ayat, or move on to Level 2 of the Learning track.
                </p>
              ) : (
                <RecommendationCarousel recs={p.recommendations} statuses={statuses} />
              )}
            </section>

            {/* Lesson shortcuts */}
            {lessonShortcuts.length > 0 && (
              <section aria-labelledby="lessons-heading" className="rounded-3xl border bg-card/90 p-4 space-y-3" data-testid="section-lesson-shortcuts">
                <h2 id="lessons-heading" className="text-sm font-semibold">Lessons for your mistakes</h2>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {lessonShortcuts.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className={cn(
                          "min-h-[52px] rounded-xl border border-border bg-background px-3 py-2 flex items-center gap-3 hover:bg-secondary transition-colors",
                          FOCUS_RING,
                        )}
                      >
                        <BookOpen className="h-4 w-4 text-primary shrink-0" aria-hidden />
                        <span className="flex-1 min-w-0 text-sm font-medium truncate">{l.label}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                          {l.count} mistake{l.count === 1 ? "" : "s"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Details, side by side */}
            {(p.stickyWords.length > 0 || p.confusions.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {p.stickyWords.length > 0 && (
                  <section aria-labelledby="sticky-heading" className="rounded-3xl border bg-card/90 p-4 space-y-2">
                    <h2 id="sticky-heading" className="text-sm font-semibold">Words you keep tripping on</h2>
                    <ul className="flex flex-wrap gap-2">
                      {p.stickyWords.map((s) => (
                        <li key={s.verseKey + s.word}>
                          <Link
                            href={`/?verse=${s.verseKey}`}
                            className={cn("min-h-[44px] px-3 rounded-xl border border-border bg-background inline-flex items-center gap-2", FOCUS_RING)}
                            aria-label={`${s.word}, ayah ${s.verseKey}, flagged in ${s.count} recordings`}
                          >
                            <span className="font-quran text-xl" dir="rtl">{toMushaf(s.word)}</span>
                            <span className="text-[11px] text-muted-foreground">{s.verseKey} · ×{s.count}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {p.confusions.length > 0 && (
                  <section aria-labelledby="conf-heading" className="rounded-3xl border bg-card/90 p-4 space-y-2">
                    <h2 id="conf-heading" className="text-sm font-semibold">Letter swaps</h2>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-[11px] text-muted-foreground text-left">
                          <th className="font-medium py-1">Should be</th><th className="font-medium">You said</th><th className="font-medium text-right">Times</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.confusions.slice(0, 6).map((c) => (
                          <tr key={c.expected + c.heard} className="border-t border-border">
                            <td className="py-1.5">
                              <Link href={`/lessons/letters?letter=${encodeURIComponent(c.expected)}`} className="font-quran text-xl text-primary hover:underline">
                                {c.expected}
                              </Link>
                            </td>
                            <td className="font-quran text-xl">{c.heard}</td>
                            <td className="text-right tabular-nums">{c.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}
              </div>
            )}

            {p.byType.length > 0 && (
              <section aria-labelledby="types-heading" className="rounded-3xl border bg-card/90 p-4 space-y-3">
                <h2 id="types-heading" className="text-sm font-semibold">All mistakes by type</h2>
                <ul className="space-y-2">
                  {p.byType.map((t) => {
                    const max = p.byType[0]!.count || 1;
                    return (
                      <li key={t.type} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
                        <span className="capitalize truncate">{t.type}</span>
                        <span className="h-2 rounded-full bg-muted overflow-hidden">
                          <span className="block h-full rounded-full bg-primary/70" style={{ width: `${Math.round((t.count / max) * 100)}%` }} />
                        </span>
                        <span className="tabular-nums text-xs text-muted-foreground w-24 text-right">
                          {t.count} · {t.per100}/100 words
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <p className="text-[11px] text-muted-foreground">
              Based on AI feedback, which can be wrong; mistakes you reported as wrong still count until confirmed. Your
              history stays on this device.
            </p>
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Delete your mistake history on this device?")) clearLog();
              }}
              className={cn("text-xs text-muted-foreground underline underline-offset-2 inline-flex items-center gap-1 rounded", FOCUS_RING)}
              data-testid="button-clear-log"
            >
              <Trash2 className="h-3 w-3" aria-hidden /> Clear history
            </button>
          </>
        )}
      </main>
    </div>
  );
}
