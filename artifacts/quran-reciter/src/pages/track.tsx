import { useState } from "react";
import { Link, useSearch } from "wouter";
import { FoundationTrackView } from "@/components/foundation-track";
import { VocabTrack } from "@/components/vocab-track";
import { loadMeaning } from "@/lib/meaning-quiz";
import { FOUNDATION_TRACKS, trackById } from "@/lib/foundation-tracks";
import { Award, Check, Lightbulb, Lock, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  LESSONS,
  LEVELS,
  lessonVerses,
  levelComplete,
  loadProgress,
  passedCount,
  resetProgress,
  totalVerses,
  trackUrl,
  unlockLevel2,
  type TrackLevel,
  type TrackProgress,
} from "@/lib/track";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function LevelCard({ level, progress, onUnlock }: { level: TrackLevel; progress: TrackProgress; onUnlock: () => void }) {
  const meaning = loadMeaning();
  const info = LEVELS[level];
  const locked = level === 2 && !progress.level2Unlocked;
  const done = passedCount(progress, level);
  const complete = levelComplete(progress, level);

  return (
    <section
      className={cn("rounded-2xl border bg-card/80 p-4 space-y-4", locked && "opacity-90")}
      aria-labelledby={`level-${level}-title`}
      data-testid={`card-level-${level}`}
    >
      <header className="flex items-start gap-3">
        <span
          className={cn(
            "h-10 w-10 shrink-0 rounded-xl grid place-items-center text-base font-semibold",
            complete ? "bg-emerald-600 text-white" : locked ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground",
          )}
          aria-hidden
        >
          {complete ? <Check className="h-5 w-5" /> : locked ? <Lock className="h-4 w-4" /> : level}
        </span>
        <div className="flex-1 min-w-0">
          <h2 id={`level-${level}-title`} className="text-base font-semibold">
            Level {level}: {info.title} <span className="font-quran text-lg ml-1" lang="ar">{info.titleAr}</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">{info.summary}</p>
        </div>
      </header>

      <div>
        <div className="flex justify-between text-xs mb-1">
          <span className="text-muted-foreground">{info.passRule}</span>
          <span className="font-medium tabular-nums">{done}/{totalVerses} ayat</span>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={totalVerses} aria-valuenow={done} aria-label={`Level ${level} progress`}>
          <div className="h-full bg-primary transition-all" style={{ width: `${(100 * done) / totalVerses}%` }} />
        </div>
      </div>

      <details className="text-xs">
        <summary className="cursor-pointer font-medium">What this level checks</summary>
        <ul className="mt-2 space-y-1 list-disc pl-5 text-muted-foreground">
          {info.checks.map((c) => <li key={c}>{c}</li>)}
        </ul>
      </details>

      {locked ? (
        <div className="rounded-xl border border-dashed border-border p-3 space-y-2 text-xs">
          <p>Unlocks when you pass every ayah in Level 1.</p>
          <button
            type="button"
            onClick={onUnlock}
            className={cn("min-h-[40px] px-3 rounded-lg border border-border bg-background font-medium", FOCUS_RING)}
            data-testid="button-unlock-level-2"
          >
            My teacher says I'm ready: unlock Level 2
          </button>
        </div>
      ) : (
        <ol className="space-y-3">
          {LESSONS.map((lesson, i) => {
            const n = passedCount(progress, level, lesson);
            return (
              <li key={lesson.surah} className="rounded-xl border border-border bg-background p-3" data-testid={`lesson-${level}-${lesson.surah}`}>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <p className="text-sm font-medium">
                    <span className="text-muted-foreground mr-1.5">{i + 1}.</span>
                    {lesson.nameSimple} <span className="font-quran text-base ml-1" lang="ar">{lesson.nameArabic}</span>
                  </p>
                  <span className="flex items-center gap-2">
                    <Link
                      href={`/track/meaning/${lesson.surah}`}
                      className={cn(
                        "min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1",
                        meaning[lesson.surah]?.passedAt ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-900" : "border-border hover:border-primary/40",
                        FOCUS_RING,
                      )}
                      data-testid={`link-meaning-${level}-${lesson.surah}`}
                    >
                      {meaning[lesson.surah]?.passedAt ? <Check className="h-3 w-3" aria-hidden /> : <Lightbulb className="h-3 w-3" aria-hidden />}
                      Meaning quiz
                    </Link>
                    <span className={cn("text-[11px] tabular-nums", n === lesson.ayat ? "text-emerald-700 font-medium" : "text-muted-foreground")}>
                      {n}/{lesson.ayat}
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {lessonVerses(lesson).map((vk) => {
                    const how = progress.passed[level][vk];
                    const ayah = vk.split(":")[1];
                    return (
                      <Link
                        key={vk}
                        href={trackUrl(level, vk)}
                        aria-label={`Ayah ${ayah}${how ? ", passed" : ""}`}
                        data-testid={`link-track-${level}-${vk}`}
                        className={cn(
                          "min-h-[40px] min-w-[40px] px-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1",
                          how ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-900" : "border-border hover:border-primary/40",
                          FOCUS_RING,
                        )}
                      >
                        {how && <Check className="h-3 w-3" aria-hidden />}
                        {ayah}
                      </Link>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default function TrackPage() {
  const [progress, setProgress] = useState<TrackProgress>(loadProgress);
  const search = useSearch();
  const [tab, setTab] = useState<string>(() => {
    const t = new URLSearchParams(search).get("t") ?? "";
    return t === "words" ? "words" : trackById(t)?.id ?? "ayat";
  });
  const foundation = trackById(tab);

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Award className="h-5 w-5 text-primary" aria-hidden /> Learning track
          </h1>
        </header>

        {/* Which track */}
        <div role="tablist" aria-label="Tracks" className="grid grid-cols-3 sm:grid-cols-6 gap-1 rounded-2xl bg-muted p-1" data-testid="track-tabs">
          {[{ id: "ayat", title: "Ayat" }, ...FOUNDATION_TRACKS, { id: "words", title: "My words" }].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                window.history.replaceState(null, "", t.id === "ayat" ? window.location.pathname : `?t=${t.id}`);
              }}
              data-testid={`track-tab-${t.id}`}
              className={cn("min-h-[44px] rounded-xl text-sm font-medium", tab === t.id ? "bg-card shadow-sm" : "text-muted-foreground", FOCUS_RING)}
            >
              {t.title}
            </button>
          ))}
        </div>

        {tab === "words" ? (
          <VocabTrack />
        ) : foundation ? (
          <FoundationTrackView track={foundation} />
        ) : (
        <>
        <p className="text-sm text-muted-foreground">
          Learn step by step: first fix clear mistakes (اللحن الجلي), then the tajweed (اللحن الخفي). Tap an ayah to
          practise it; the app only comments on what your level checks.
        </p>

        <LevelCard level={1} progress={progress} onUnlock={() => setProgress(unlockLevel2())} />
        <LevelCard level={2} progress={progress} onUnlock={() => setProgress(unlockLevel2())} />

        <p className="text-[11px] text-muted-foreground">
          Progress is saved on this device. The AI can be wrong: if your teacher confirms an ayah is right, you can mark
          it as passed from the practice screen.
        </p>
        <button
          type="button"
          onClick={() => {
            if (window.confirm("Reset all learning track progress on this device?")) setProgress(resetProgress());
          }}
          className={cn("text-xs text-muted-foreground underline underline-offset-2 inline-flex items-center gap-1 rounded", FOCUS_RING)}
          data-testid="button-reset-track"
        >
          <RotateCcw className="h-3 w-3" aria-hidden /> Reset progress
        </button>
        </>
        )}
      </main>
    </div>
  );
}
