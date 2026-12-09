import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Target, TrendingDown, TrendingUp, Minus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { LOG_CHANGED_EVENT, clearLog, loadLog, type LogEntry } from "@/lib/mistake-log";
import { findPatterns, type Recommendation } from "@/lib/patterns";
import { toMushaf } from "@/lib/mushaf";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function RecommendationCard({ r, index }: { r: Recommendation; index: number }) {
  return (
    <li className="rounded-2xl border bg-card/80 p-4 space-y-2.5" data-testid={`card-rec-${r.id}`}>
      <div className="flex items-start gap-2.5">
        <span className="h-7 w-7 shrink-0 rounded-lg bg-primary text-primary-foreground grid place-items-center text-xs font-semibold" aria-hidden>
          {index + 1}
        </span>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold">{r.title}</h3>
          <span
            className={cn(
              "inline-block mt-0.5 text-[10px] font-medium rounded-full border px-2 py-0.5",
              r.kind === "clear" ? "border-rose-500/40 text-rose-900 bg-rose-500/10" : "border-amber-500/50 text-amber-900 bg-amber-500/10",
            )}
          >
            {r.kind === "clear" ? "Clear mistake (اللحن الجلي)" : "Tajweed (اللحن الخفي)"}
          </span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{r.why}</p>
      <ol className="list-decimal pl-5 space-y-1 text-sm">
        {r.steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      {r.links.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {r.links.map((l) => (
            <Link
              key={l.href + l.label}
              href={l.href}
              className={cn("min-h-[40px] px-3 rounded-lg border border-border bg-background text-xs font-medium inline-flex items-center", FOCUS_RING)}
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </li>
  );
}

export default function InsightsPage() {
  const [log, setLog] = useState<LogEntry[]>(loadLog);
  useEffect(() => {
    const onChange = () => setLog(loadLog());
    window.addEventListener(LOG_CHANGED_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(LOG_CHANGED_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);
  const p = useMemo(() => findPatterns(log), [log]);

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Target className="h-5 w-5 text-primary" aria-hidden /> My weak spots
          </h1>
          <p className="text-sm text-muted-foreground">
            Patterns in the mistakes the app has found in your recitations, and exercises to strengthen them.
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

            <div className="grid grid-cols-3 gap-2">
              <Stat label="Clear mistakes" value={String(p.clearPer100)} hint="per 100 words" />
              <Stat label="Tajweed remarks" value={String(p.tajweedPer100)} hint="per 100 words" />
              <div className="rounded-xl border border-border bg-background p-3">
                <p className="text-[11px] text-muted-foreground">Trend</p>
                {p.trend ? (
                  <p className="text-sm font-semibold flex items-center gap-1 mt-1" data-testid="text-trend">
                    {p.trend.direction === "better" ? <TrendingDown className="h-4 w-4 text-emerald-700" aria-hidden />
                      : p.trend.direction === "worse" ? <TrendingUp className="h-4 w-4 text-rose-700" aria-hidden />
                      : <Minus className="h-4 w-4" aria-hidden />}
                    {p.trend.direction === "better" ? "Improving" : p.trend.direction === "worse" ? "More mistakes" : "Steady"}
                  </p>
                ) : (
                  <p className="text-[11px] mt-1">After 6 recordings</p>
                )}
                {p.trend && <p className="text-[11px] text-muted-foreground tabular-nums">{p.trend.earlier} → {p.trend.recent}</p>}
              </div>
            </div>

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
                <ul className="space-y-3">
                  {p.recommendations.map((r, i) => <RecommendationCard key={r.id} r={r} index={i} />)}
                </ul>
              )}
            </section>

            {p.stickyWords.length > 0 && (
              <section aria-labelledby="sticky-heading" className="rounded-2xl border bg-card/80 p-4 space-y-2">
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
              <section aria-labelledby="conf-heading" className="rounded-2xl border bg-card/80 p-4 space-y-2">
                <h2 id="conf-heading" className="text-sm font-semibold">Letter swaps</h2>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] text-muted-foreground text-left">
                      <th className="font-medium py-1">Should be</th><th className="font-medium">You said</th><th className="font-medium text-right">Times</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.confusions.slice(0, 8).map((c) => (
                      <tr key={c.expected + c.heard} className="border-t border-border">
                        <td className="py-1.5 font-quran text-xl">{c.expected}</td>
                        <td className="font-quran text-xl">{c.heard}</td>
                        <td className="text-right tabular-nums">{c.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {p.byType.length > 0 && (
              <section aria-labelledby="types-heading" className="rounded-2xl border bg-card/80 p-4 space-y-2">
                <h2 id="types-heading" className="text-sm font-semibold">All mistakes by type</h2>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] text-muted-foreground text-left">
                      <th className="font-medium py-1">Type</th><th className="font-medium text-right">Count</th><th className="font-medium text-right">Per 100 words</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.byType.map((t) => (
                      <tr key={t.type} className="border-t border-border">
                        <td className="py-1.5 capitalize">{t.type}</td>
                        <td className="text-right tabular-nums">{t.count}</td>
                        <td className="text-right tabular-nums">{t.per100}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
