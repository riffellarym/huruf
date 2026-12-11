import { Link } from "wouter";
import { ArrowRight, BookOpen, CheckCircle2, ListChecks, Lock, Mic, RotateCcw } from "lucide-react";
import { useFoundation } from "@/pages/foundation-level";
import { levelCleared, levelProgress, levelUnlocked, resetFoundation, stepsOf, type FoundationTrack } from "@/lib/foundation-tracks";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** A foundation track's levels: locked until the one before is cleared. */
export function FoundationTrackView({ track }: { track: FoundationTrack }) {
  const store = useFoundation();
  const cleared = track.levels.filter((l) => levelCleared(levelProgress(store, track.id, l.id))).length;
  return (
    <div className="space-y-3" data-testid={`foundation-${track.id}`}>
      <p className="text-sm text-muted-foreground">{track.description}</p>
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{cleared} of {track.levels.length} levels cleared</span>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${(cleared / track.levels.length) * 100}%` }} />
        </div>
      </div>
      <ol className="space-y-2.5">
        {track.levels.map((l, i) => {
          const p = levelProgress(store, track.id, l.id);
          const st = stepsOf(track.id, l, p);
          const open = levelUnlocked(store, track, i);
          const done = levelCleared(p);
          const started = p.lesson || st.practisedCount > 0 || p.quiz;
          return (
            <li key={l.id}>
              <Link
                href={open ? `/track/${track.id}/${l.id}` : "#"}
                aria-disabled={!open}
                onClick={(e) => !open && e.preventDefault()}
                data-testid={`level-${track.id}-${l.id}`}
                className={cn(
                  "flex items-center gap-3 rounded-2xl border p-3.5 transition-colors",
                  done ? "border-emerald-600/40 bg-emerald-600/5" : open ? "bg-card/90 hover:border-accent" : "bg-muted/50 opacity-75 cursor-not-allowed",
                  FOCUS_RING,
                )}
              >
                <span
                  className={cn(
                    "h-10 w-10 shrink-0 rounded-xl grid place-items-center text-sm font-semibold",
                    done ? "bg-emerald-600 text-white" : open ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {done ? <CheckCircle2 className="h-5 w-5" /> : open ? i + 1 : <Lock className="h-4 w-4" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold">{l.title}</span>
                  <span className="block text-xs text-muted-foreground">{l.subtitle}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span className="font-letter text-base text-foreground" dir="rtl">
                      {track.id === "pairs" ? l.items.join("  ") : track.id === "letters" ? l.items.join(" ") : ""}
                    </span>
                    {open && (
                      <>
                        <span className={cn("inline-flex items-center gap-1", st.lesson === "done" && "text-emerald-700")}><BookOpen className="h-3 w-3" /> Lesson</span>
                        <span className={cn("inline-flex items-center gap-1", st.practice === "done" && "text-emerald-700")}><Mic className="h-3 w-3" /> {st.practisedCount}/{st.practiceTotal}</span>
                        <span className={cn("inline-flex items-center gap-1", st.quiz === "done" && "text-emerald-700")}>
                          <ListChecks className="h-3 w-3" /> {p.quiz ? `${p.quiz.best}/${p.quiz.total}` : "Quiz"}
                        </span>
                      </>
                    )}
                  </span>
                </span>
                {open && (
                  <span className="text-xs font-medium text-primary inline-flex items-center gap-1 shrink-0">
                    {done ? "Review" : started ? "Continue" : "Start"} <ArrowRight className="h-4 w-4" />
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => window.confirm(`Reset your ${track.title} track progress on this device?`) && resetFoundation(track.id)}
        className={cn("text-xs text-muted-foreground underline underline-offset-2 inline-flex items-center gap-1 rounded", FOCUS_RING)}
      >
        <RotateCcw className="h-3 w-3" /> Reset {track.title} progress
      </button>
    </div>
  );
}
