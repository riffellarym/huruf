import { useState } from "react";
import { ArrowLeft, ArrowLeftRight } from "lucide-react";
import { Link } from "wouter";
import { MakhrajDiagram } from "@/components/makhraj-diagram";
import {
  ARABIC_LETTERS,
  MAKHARIJ,
  getConfusedLetters,
  getLetterInfo,
  getMakhrajById,
  type ArabicLetterInfo,
} from "@/lib/makharij";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** The 17 articulation points; `compact` is the narrow left-column version. */
function PointsList({
  activeId,
  onPick,
  compact = false,
}: {
  activeId: number;
  onPick: (info: ArabicLetterInfo) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      {MAKHARIJ.map((pt) => {
        const active = pt.id === activeId;
        return (
          <button
            key={pt.id}
            type="button"
            onClick={() => {
              const first = ARABIC_LETTERS.find((l) => l.letter === pt.letters[0]);
              if (first) onPick(first);
            }}
            aria-current={active ? "true" : undefined}
            data-testid={`button-point-${pt.id}${compact ? "-side" : ""}`}
            className={cn(
              "w-full min-h-[44px] text-left border flex items-center justify-between gap-2 transition-colors",
              compact ? "rounded-xl px-2.5 py-2" : "rounded-2xl px-4 py-3 gap-3",
              active ? "bg-primary/10 border-primary/40" : "bg-card/75 border-border hover:bg-secondary/50",
              FOCUS_RING,
            )}
          >
            <div className="min-w-0">
              <p className={cn("font-medium text-foreground", compact ? "text-xs leading-snug" : "text-sm")}>
                <span className="tabular-nums text-muted-foreground mr-1.5">{pt.id}.</span>
                {pt.name_en}
              </p>
              {!compact && <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{pt.tip_en}</p>}
            </div>
            <div className="flex items-center gap-1 shrink-0" dir="rtl">
              {pt.letters.map((ch) => (
                <span key={ch} className={cn("font-quran text-primary", compact ? "text-lg" : "text-xl")}>
                  {ch}
                </span>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export default function LettersPage() {
  // ?letter=ح opens that letter (links from "My weak spots")
  const [selected, setSelected] = useState<ArabicLetterInfo>(() => {
    const wanted = new URLSearchParams(window.location.search).get("letter");
    return (
      ARABIC_LETTERS.find((l) => l.letter === wanted) ??
      ARABIC_LETTERS.find((l) => l.letter === "ح") ??
      ARABIC_LETTERS[0]
    );
  });
  const [compareLetter, setCompareLetter] = useState<string | null>(null);

  const makhraj = getMakhrajById(selected.makhrajId) ?? MAKHARIJ[0];
  const confused = getConfusedLetters(selected.letter);
  const compareInfo = compareLetter ? getLetterInfo(compareLetter) : null;
  const compareMakhraj = compareInfo ? getMakhrajById(compareInfo.makhrajId) : null;

  const handleSelectLetter = (info: ArabicLetterInfo) => {
    setSelected(info);
    setCompareLetter(null);
  };

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-6 pb-16 space-y-5">
      <div className="rise space-y-1">
        <Link href="/lessons" className={cn("inline-flex items-center gap-1.5 text-sm text-primary rounded mb-2", FOCUS_RING)} data-testid="link-letters-to-lessons">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Tajweed lessons
        </Link>
        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Tajweed lessons · Explorer</p>
        <h1 className="font-serif text-2xl tracking-wide text-primary">
          Letters &amp; Makharij
        </h1>
        <p className="text-sm text-muted-foreground">
          Explore all 17 articulation points and compare commonly confused letters. Goes with{" "}
          <Link href="/lessons/makharij" className="text-primary underline underline-offset-2">lesson 3: Makharij</Link>{" "}
          and <Link href="/lessons/sifat" className="text-primary underline underline-offset-2">lesson 4: Sifat</Link>.
        </p>
      </div>
      <div className="flex items-start gap-3 lg:gap-4">
        {/* Wide screens: the 17 points on the left, staying in view */}
        <aside
          aria-labelledby="points-side-heading"
          className="hidden lg:block w-[13.5rem] xl:w-[15rem] shrink-0 sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain rounded-3xl border bg-card/60 p-2.5 space-y-2"
          data-testid="aside-points"
        >
          <div className="px-1">
            <h2 id="points-side-heading" className="font-serif text-base text-primary">17 Articulation Points</h2>
            <p className="text-xs text-muted-foreground">Tap a point to see its letters</p>
          </div>
          <PointsList activeId={makhraj.id} onPick={handleSelectLetter} compact />
        </aside>
        <div className="flex-1 min-w-0 space-y-5">
        {/* Selected letter's makhraj card */}
        <section
          aria-labelledby="selected-letter-heading"
          className="rise rounded-3xl border bg-card/90 p-5 space-y-4 shadow-sm"
          data-testid="card-letter-makhraj"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 pb-2">
                <span dir="rtl" lang="ar" className="font-quran text-[36px] leading-[1.3]">
                  {selected.letter}
                </span>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                  {makhraj.region}
                </p>
                <h2
                  id="selected-letter-heading"
                  className="font-serif text-xl text-primary mt-0.5"
                >
                  {selected.nameEn}{" "}
                  <span dir="rtl" className="font-quran text-2xl text-accent ml-1">
                    {selected.nameAr}
                  </span>
                </h2>
              </div>
            </div>
          </div>

          {/* Diagram (single or side-by-side when comparing a confused letter) */}
          {compareInfo && compareMakhraj && compareMakhraj.id !== makhraj.id ? (
            <div className="space-y-2.5" data-testid="panel-letter-compare">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground font-medium">
                  Comparing {selected.letter} vs {compareInfo.letter}
                </p>
                <button
                  type="button"
                  onClick={() => setCompareLetter(null)}
                  className={cn(
                    "min-h-[44px] px-3 rounded-lg text-xs text-primary underline underline-offset-2",
                    FOCUS_RING,
                  )}
                >
                  Close comparison
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-primary">
                    {selected.nameEn} (
                    <span dir="rtl" className="font-quran text-base mx-0.5">
                      {selected.letter}
                    </span>
                    )
                  </p>
                  <MakhrajDiagram activeId={makhraj.id} accent="expected" compact />
                  <p className="text-xs text-muted-foreground leading-relaxed">{makhraj.tip_en}</p>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-destructive">
                    {compareInfo.nameEn} (
                    <span dir="rtl" className="font-quran text-base mx-0.5">
                      {compareInfo.letter}
                    </span>
                    )
                  </p>
                  <MakhrajDiagram activeId={compareMakhraj.id} accent="heard" compact />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {compareMakhraj.tip_en}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              <MakhrajDiagram
                activeId={makhraj.id}
                accent="expected"
                onSelectPoint={(pt) => {
                  const firstLetter = pt.letters[0];
                  const found = ARABIC_LETTERS.find((l) => l.letter === firstLetter);
                  if (found) handleSelectLetter(found);
                }}
              />
              <p className="text-sm text-foreground/90 leading-relaxed" data-testid="text-letter-tip">
                {makhraj.tip_en}
              </p>
            </>
          )}

          {/* Shared letters & common confusions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/60">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Same point:</span>
              <div className="flex gap-1.5" dir="rtl">
                {makhraj.letters.map((ch) => (
                  <span
                    key={ch}
                    className={cn(
                      "font-quran text-lg px-2 py-0.5 rounded-lg border",
                      ch === selected.letter
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-secondary/70 text-foreground border-border",
                    )}
                  >
                    {ch}
                  </span>
                ))}
              </div>
            </div>

            {confused.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Often confused with:</span>
                {confused.map((ch) => {
                  const isComparing = compareLetter === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setCompareLetter(isComparing ? null : ch)}
                      data-testid={`button-confused-${ch}`}
                      className={cn(
                        "min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors",
                        isComparing
                          ? "bg-accent text-accent-foreground border-accent"
                          : "bg-background text-foreground border-border hover:bg-secondary",
                        FOCUS_RING,
                      )}
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                      <span dir="rtl" className="font-quran text-lg leading-none">
                        {ch}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 17 articulation points: below the card on smaller screens (left column on wide ones) */}
        <section aria-labelledby="points-heading" className="space-y-2.5 lg:hidden">
          <h2 id="points-heading" className="font-serif text-lg text-primary">
            17 Articulation Points
          </h2>
          <PointsList activeId={makhraj.id} onPick={handleSelectLetter} />
        </section>

        </div>
          {/* All Arabic letters: a column on the right that stays in view */}
          <aside
            aria-labelledby="all-letters-heading"
            className="w-[84px] sm:w-[160px] lg:w-[13.5rem] xl:w-[16.5rem] shrink-0 sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain rounded-3xl border bg-card/60 p-2 lg:p-3 space-y-2"
          >
            <div className="px-1">
              <h2 id="all-letters-heading" className="font-serif text-base lg:text-lg text-primary">
                Letters
              </h2>
              <p className="hidden lg:block text-xs text-muted-foreground">Tap a letter to see its makhraj</p>
            </div>
            <div
              dir="rtl"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1.5 lg:gap-2"
              data-testid="grid-letters"
            >
            {ARABIC_LETTERS.map((info) => {
              const isSelected = info.letter === selected.letter;
              return (
                <button
                  key={info.letter}
                  type="button"
                  onClick={() => handleSelectLetter(info)}
                  aria-pressed={isSelected}
                  data-testid={`button-letter-${info.letter}`}
                  className={cn(
                    "min-h-[74px] rounded-2xl border flex flex-col items-center pt-1 pb-1.5 px-1 transition-all active:scale-95",
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card/85 text-foreground border-border hover:bg-secondary/70",
                    FOCUS_RING,
                  )}
                >
                  {/* the letter gets its own box, tall enough for deep tails (ع ج ي) */}
                  <span className="font-quran text-[26px] h-[44px] leading-[44px] block">
                    {info.letter}
                  </span>
                  <span
                    dir="ltr"
                    className={cn(
                      "mt-auto pt-0.5 text-[10px] leading-tight truncate max-w-full",
                      isSelected ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {info.nameEn.split(" ")[0]}
                  </span>
                </button>
              );
            })}
            </div>
          </aside>
      </div>

        <footer className="pt-4 pb-2 text-center text-xs text-muted-foreground">
          Quran text and audio: Quran Foundation
        </footer>
    </main>
  );
}
