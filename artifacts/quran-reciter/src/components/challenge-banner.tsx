import { Link } from "wouter";
import { ArrowRight, Check, Mountain, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { CATEGORIES, RA_GROUPS, type ChallengeItem, type ChallengeProgressEntry } from "@/lib/challenges";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export interface ChallengeBannerProps {
  item: ChallengeItem;
  verseKey: string;
  progress: ChallengeProgressEntry | undefined;
  /** Result of the latest analysed recitation of this ayah, if any. */
  lastResult: { passed: boolean; mastered: boolean } | null;
  focusFound: boolean;
  onGo: (verseKey: string) => void;
}

/** Shown on Ayah Practice when it was opened from the Challenges page. */
export function ChallengeBanner({ item, verseKey, progress, lastResult, focusFound, onGo }: ChallengeBannerProps) {
  const cat = CATEGORIES.find((c) => c.id === item.category)!;
  const raGroup = item.sub ? RA_GROUPS.find((g) => g.id === item.sub) : undefined;
  const idx = item.refs.indexOf(verseKey);
  const nextRef = idx >= 0 ? item.refs[idx + 1] : undefined;
  const passedHere = progress?.passedRefs.includes(verseKey);

  return (
    <section
      className="rounded-2xl border border-accent/40 bg-accent/10 p-3.5 space-y-2.5"
      aria-label="Challenge"
      data-testid="banner-challenge"
    >
      <div className="flex items-start gap-2.5">
        <Mountain className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden />
        <div className="flex-1 min-w-0 text-sm space-y-0.5">
          <p className="font-medium">
            Challenge: {cat.label}
            {raGroup && <span className="text-muted-foreground font-normal"> · {raGroup.label}</span>}
          </p>
          {item.targets.length > 0 ? (
            <p dir="rtl" lang="ar" className="font-quran text-2xl leading-[1.6] text-primary text-right">
              {item.targets.join("  /  ")}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Recite the whole ayah without a mistake.</p>
          )}
          {item.note && <p className="text-xs text-muted-foreground">{item.note}</p>}
          {item.targets.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {focusFound
                ? "The word in focus is highlighted in the ayah below."
                : "Look for this word in the ayah below."}
            </p>
          )}
        </div>
        <Link
          href={`/challenges?tab=${item.category}`}
          className={cn("text-xs font-medium text-primary underline underline-offset-2 rounded", FOCUS_RING)}
          data-testid="link-back-to-challenges"
        >
          Challenges
        </Link>
      </div>

      {item.refs.length > 1 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Ayat in this challenge">
          {item.refs.map((r) => {
            const done = progress?.passedRefs.includes(r);
            return (
              <button
                key={r}
                type="button"
                onClick={() => onGo(r)}
                aria-current={r === verseKey ? "true" : undefined}
                className={cn(
                  "min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1",
                  r === verseKey ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card",
                  FOCUS_RING,
                )}
              >
                {done && <Check className="h-3 w-3" aria-hidden />}
                {r}
              </button>
            );
          })}
        </div>
      )}

      {progress?.mastered ? (
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800" role="status" data-testid="text-challenge-mastered">
          <Trophy className="h-4 w-4" aria-hidden />
          {lastResult?.mastered ? "Mastered! Every word in focus was correct." : "Mastered"}
        </p>
      ) : lastResult ? (
        <div className="flex flex-wrap items-center gap-2" role="status" data-testid="text-challenge-result">
          {lastResult.passed ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800">
              <Check className="h-4 w-4" aria-hidden /> This ayah is done.
            </span>
          ) : (
            <span className="text-sm text-amber-900">
              Not yet: tap a flagged word to see how to fix it, then try again.
            </span>
          )}
          {lastResult.passed && nextRef && (
            <button
              type="button"
              onClick={() => onGo(nextRef)}
              data-testid="button-challenge-next"
              className={cn("min-h-[40px] px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}
            >
              Next ayah {nextRef} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
      ) : passedHere ? (
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800">
          <Check className="h-4 w-4" aria-hidden /> You've already done this ayah.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">Listen first, then record your recitation below.</p>
      )}
    </section>
  );
}
