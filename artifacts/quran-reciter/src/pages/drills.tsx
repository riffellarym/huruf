import { Link } from "wouter";
import { ChevronRight, Info, Sparkles } from "lucide-react";
import rawDrills from "@data/drills.json";
import type { DrillConfig } from "@/pages/drill";
import { cn } from "@/lib/utils";
import { LESSONS } from "@/lib/lessons";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const DRILLS: DrillConfig[] = rawDrills as DrillConfig[];


export default function DrillsPage() {
  // Grouped by the lesson each drill practises, in lesson order
  const grouped = LESSONS.map((lesson) => ({
    lesson,
    drills: DRILLS.filter((d) => (d.lesson ?? "qalqalah") === lesson.id),
  })).filter((g) => g.drills.length > 0);

  return (
    <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-6 pb-16 space-y-5">
      <div className="rise space-y-1">
        <div className="flex items-center gap-2 text-primary">
          <Sparkles className="h-5 w-5 text-accent" aria-hidden />
          <h1 className="font-serif text-2xl tracking-wide" data-testid="heading-practice-rule">
            Practice a rule
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Short passages to practise one rule at a time, grouped by lesson. The letters to watch are
          highlighted; record yourself and HURUF checks just that rule.
        </p>
      </div>

      <div className="space-y-5" data-testid="list-rule-drills">
        {grouped.map(({ lesson, drills }) => (
          <section key={lesson.id} className="rise rounded-2xl border bg-card/85 p-5 space-y-3" data-testid={`group-drills-${lesson.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Lesson {lesson.number} · {lesson.title}
              </h2>
              <Link href={`/lessons/${lesson.id}`} className={cn("text-xs font-medium text-primary underline underline-offset-2 shrink-0 rounded", FOCUS_RING)}>
                Read the lesson
              </Link>
            </div>
            <div className="space-y-2.5">
              {drills.map((d) => (
                <Link
                  key={d.id}
                  href={`/drills/${d.id}`}
                  data-testid={`link-drill-${d.id}`}
                  className={cn(
                    "min-h-[56px] rounded-xl border border-border bg-background/80 px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-secondary/75 transition-colors",
                    FOCUS_RING,
                  )}
                >
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-sm font-medium text-foreground leading-snug">
                      {d.title_en}
                    </p>
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {d.explanation_en}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="text-xs font-medium text-primary">
                        {d.surah_name_en} ({d.surah}:{d.ayah_start}–{d.ayah_end})
                      </span>
                      {!d.reviewed && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-900 border border-amber-500/25"
                          data-testid={`badge-not-reviewed-${d.id}`}
                        >
                          <Info className="h-3 w-3 shrink-0" aria-hidden />
                          Not yet reviewed by a teacher
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" aria-hidden />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>

      <footer className="pt-2 pb-2 text-center text-xs text-muted-foreground">
        Quran text and audio: Quran Foundation
      </footer>
    </main>
  );
}
