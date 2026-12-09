import { Link } from "wouter";
import { ArrowRight, Award, Check, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { LESSONS, LEVELS, type TrackLevel } from "@/lib/track";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export interface TrackBannerProps {
  level: TrackLevel;
  verseKey: string;
  hasResult: boolean;
  passed: "ai" | "teacher" | undefined;
  justPassed: boolean;
  nextVerseKey: string | null;
  onNext: () => void;
  onTeacherPass: () => void;
}

/** Shown on Ayah Practice when it was opened from the learning track. */
export function TrackBanner({ level, verseKey, hasResult, passed, justPassed, nextVerseKey, onNext, onTeacherPass }: TrackBannerProps) {
  const info = LEVELS[level];
  const [surah, ayah] = verseKey.split(":").map(Number);
  const lesson = LESSONS.find((l) => l.surah === surah);

  return (
    <section
      className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 space-y-2.5"
      aria-label="Learning track"
      data-testid="banner-track"
    >
      <div className="flex items-start gap-2.5">
        <Award className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
        <div className="flex-1 min-w-0 text-sm">
          <p className="font-medium">
            Level {level}: {info.title} <span className="font-quran text-base" lang="ar">{info.titleAr}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {lesson ? `${lesson.nameSimple}, ayah ${ayah} of ${lesson.ayat}` : "This ayah isn't part of the track lessons"}
            {level === 1 && " · tajweed comments are hidden at this level"}
          </p>
        </div>
        <Link href="/track" className={cn("text-xs font-medium text-primary underline underline-offset-2 rounded", FOCUS_RING)} data-testid="link-back-to-track">
          Track
        </Link>
      </div>

      {passed ? (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800">
            <Check className="h-4 w-4" aria-hidden />
            {justPassed ? "Passed! Well done." : passed === "teacher" ? "Passed (checked by your teacher)" : "Passed"}
          </span>
          {nextVerseKey ? (
            <button
              type="button"
              onClick={onNext}
              data-testid="button-track-next"
              className={cn("min-h-[40px] px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}
            >
              Next ayah <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : (
            <Link href="/track" className={cn("min-h-[40px] px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium inline-flex items-center", FOCUS_RING)}>
              Back to the track
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs flex items-start gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" aria-hidden />
            {hasResult
              ? "Not yet: tap the red words to see how to fix them, then recite again."
              : `${info.passRule} Listen first, then record.`}
          </p>
          {hasResult && (
            <button
              type="button"
              onClick={onTeacherPass}
              data-testid="button-teacher-pass"
              className={cn("text-[11px] underline underline-offset-2 text-muted-foreground rounded", FOCUS_RING)}
            >
              My teacher checked it and it's right: mark as passed
            </button>
          )}
        </div>
      )}
    </section>
  );
}
