import { useEffect, useMemo } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, BookOpen, Check, CheckCircle2, Dumbbell, Mic, RotateCcw, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  markCompleted,
  planStatus,
  planSteps,
  restartPlan,
  setStepDone,
  startPlan,
  type PlanStep,
} from "@/lib/practice-plans";
import { useWeakSpots } from "@/lib/use-weak-spots";
import { KindBadge, StatusPill } from "@/pages/insights";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const STEP_ICON = { lesson: BookOpen, drill: Dumbbell, do: Sparkles, recite: Mic } as const;
const STEP_KIND = { lesson: "Learn", drill: "Drill", do: "Practise", recite: "Recite again" } as const;
const STEP_ACTION = { lesson: "Open lesson", drill: "Start drill", recite: "Recite now" } as const;

/** A recommendation from the weak spots, as a checklist that ends in Completed. */
export default function PracticePlanPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const id = decodeURIComponent(rawId ?? "");
  const { log, plans, patterns } = useWeakSpots();
  const rec = patterns.recommendations.find((r) => r.id === id) ?? null;
  const steps = useMemo(() => (rec ? planSteps(rec) : []), [rec]);
  const status = rec ? planStatus(rec, plans[id], log) : null;

  // Keep the completion date in step with the checklist
  useEffect(() => {
    if (!status || !plans[id]) return;
    markCompleted(id, status.state === "completed");
  }, [status?.state, id, plans]);

  if (!rec || !status) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-8 space-y-3">
        <Link href="/insights" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> My weak spots
        </Link>
        <p className="rounded-2xl border bg-card/80 p-4 text-sm" data-testid="text-plan-gone">
          {plans[id]?.completedAt
            ? "Plan completed, and this mistake no longer shows up as a pattern in your recordings."
            : "This mistake no longer shows up as a pattern in your recordings."}
        </p>
      </main>
    );
  }

  const tick = (s: PlanStep, on: boolean) => setStepDone(id, s.id, on);
  const pct = status.total ? Math.round((status.doneCount / status.total) * 100) : 0;

  return (
    <main className="max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <Link href="/insights" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> My weak spots
      </Link>

      <header className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid="plan-header">
        <div className="flex flex-wrap items-center gap-2">
          <KindBadge kind={rec.kind} />
          <StatusPill status={status} />
        </div>
        <h1 className="font-serif text-2xl text-primary leading-snug">Practice plan: {rec.title}</h1>
        <p className="text-sm text-muted-foreground">{rec.why}</p>
        <div className="space-y-1">
          <div className="h-2.5 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.doneCount} aria-label="Plan steps done">
            <div className={cn("h-full rounded-full transition-[width] duration-300", status.state === "completed" ? "bg-emerald-600" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums" data-testid="text-plan-progress">
            {status.doneCount} of {status.total} steps done
          </p>
        </div>
        {status.state === "not_started" && (
          <button
            type="button"
            onClick={() => startPlan(id)}
            data-testid="button-start-plan"
            className={cn("min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium", FOCUS_RING)}
          >
            Start this plan
          </button>
        )}
      </header>

      {status.state === "completed" && (
        <section className="rounded-3xl border border-emerald-600/40 bg-emerald-600/10 p-5 flex flex-wrap items-center gap-3" data-testid="banner-plan-completed">
          <CheckCircle2 className="h-8 w-8 text-emerald-700 shrink-0" aria-hidden />
          <div className="flex-1 min-w-[180px]">
            <p className="font-serif text-xl text-emerald-900">Completed</p>
            <p className="text-sm text-emerald-900/80">
              {status.completedAt ? `Finished on ${new Date(status.completedAt).toLocaleDateString()}. ` : ""}
              Keep reciting: if the mistake comes back, the plan will show it.
            </p>
          </div>
          <button
            type="button"
            onClick={() => restartPlan(id)}
            data-testid="button-restart-plan"
            className={cn("min-h-[44px] px-4 rounded-xl border border-emerald-700/40 text-sm text-emerald-900 inline-flex items-center gap-2", FOCUS_RING)}
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> Do it again
          </button>
        </section>
      )}

      <ol className={cn("space-y-2.5", status.state === "not_started" && "opacity-60")} data-testid="list-plan-steps">
        {steps.map((s, i) => {
          const done = status.done.has(s.id);
          const Icon = STEP_ICON[s.kind];
          const locked = status.state === "not_started";
          return (
            <li
              key={s.id}
              className={cn(
                "rounded-2xl border p-3.5 flex items-start gap-3 transition-colors",
                done ? "border-emerald-600/40 bg-emerald-600/5" : "bg-card/90",
              )}
              data-testid={`step-${s.id}`}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={done}
                aria-label={`Step ${i + 1} done`}
                disabled={locked}
                onClick={() => tick(s, !done)}
                className={cn(
                  "h-8 w-8 shrink-0 rounded-full border-2 grid place-items-center transition-colors",
                  done ? "bg-emerald-600 border-emerald-600 text-white" : "border-border bg-background text-transparent",
                  FOCUS_RING,
                )}
              >
                <Check className="h-4 w-4" aria-hidden />
              </button>
              <div className="flex-1 min-w-0 space-y-2">
                <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  Step {i + 1} · {STEP_KIND[s.kind]}
                </p>
                <p className={cn("text-sm", done && "text-muted-foreground")}>{s.label}</p>
                {s.kind === "recite" && !done && !locked && (
                  <p className="text-[11px] text-muted-foreground">Ticks itself when you record this ayah.</p>
                )}
                {s.href && s.kind !== "do" && !locked && (
                  <Link
                    href={s.href}
                    onClick={() => {
                      if (s.kind !== "recite") tick(s, true);
                    }}
                    data-testid={`link-step-${s.id}`}
                    className={cn(
                      "inline-flex min-h-[40px] items-center gap-1.5 px-3.5 rounded-xl text-xs font-medium",
                      done ? "border border-border bg-background" : "bg-primary text-primary-foreground",
                      FOCUS_RING,
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {STEP_ACTION[s.kind as keyof typeof STEP_ACTION]}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
