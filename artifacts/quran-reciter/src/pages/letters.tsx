import { useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowLeftRight } from "lucide-react";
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

export default function LettersPage() {
  const [selected, setSelected] = useState<ArabicLetterInfo>(
    ARABIC_LETTERS.find((l) => l.letter === "ح") ?? ARABIC_LETTERS[0],
  );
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
    <div className="paper-grain min-h-[100dvh] flex flex-col">
      {/* Header */}
      <header className="px-5 pt-6 pb-4 max-w-2xl w-full mx-auto flex items-center justify-between gap-3 rise">
        <div>
          <h1 className="font-serif text-[28px] leading-none tracking-[0.18em] text-primary">
            HURUF
          </h1>
          <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground mt-1.5">
            Arabic Letters &amp; Makharij
          </p>
        </div>
        <nav aria-label="Main navigation" className="flex items-center gap-2">
          <Link
            href="/"
            data-testid="link-practice"
            className={cn(
              "min-h-[44px] px-3.5 rounded-xl border border-border bg-card/85 text-sm font-medium text-foreground inline-flex items-center gap-1.5 hover:bg-secondary transition-colors",
              FOCUS_RING,
            )}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Ayah
          </Link>
          <Link
            href="/page"
            data-testid="link-page-mode"
            className={cn(
              "min-h-[44px] px-3 rounded-xl border border-border bg-card/85 text-sm font-medium text-foreground inline-flex items-center gap-1.5 hover:bg-secondary transition-colors",
              FOCUS_RING,
            )}
          >
            Page
            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-accent/20 text-foreground">
              Exp
            </span>
          </Link>
        </nav>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pb-16 space-y-5">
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

        {/* All Arabic letters grid */}
        <section aria-labelledby="all-letters-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="all-letters-heading" className="font-serif text-lg text-primary">
              All Letters
            </h2>
            <span className="text-xs text-muted-foreground">
              Tap any letter to inspect its makhraj
            </span>
          </div>

          <div
            dir="rtl"
            className="grid grid-cols-5 sm:grid-cols-7 gap-2"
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
                    "min-h-[68px] rounded-2xl border flex flex-col items-center justify-between pt-1.5 pb-2 px-1 transition-all active:scale-95",
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card/85 text-foreground border-border hover:bg-secondary/70",
                    FOCUS_RING,
                  )}
                >
                  <span className="font-quran text-[26px] leading-[1.45]">{info.letter}</span>
                  <span
                    dir="ltr"
                    className={cn(
                      "text-[10px] leading-tight truncate max-w-full",
                      isSelected ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {info.nameEn.split(" ")[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 17 Articulation Points quick reference */}
        <section aria-labelledby="points-heading" className="space-y-2.5">
          <h2 id="points-heading" className="font-serif text-lg text-primary">
            17 Articulation Points
          </h2>
          <div className="space-y-2">
            {MAKHARIJ.map((pt) => {
              const active = pt.id === makhraj.id;
              return (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => {
                    const first = ARABIC_LETTERS.find((l) => l.letter === pt.letters[0]);
                    if (first) handleSelectLetter(first);
                  }}
                  className={cn(
                    "w-full min-h-[44px] text-left rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 transition-colors",
                    active
                      ? "bg-primary/10 border-primary/40"
                      : "bg-card/75 border-border hover:bg-secondary/50",
                    FOCUS_RING,
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      <span className="tabular-nums text-muted-foreground mr-2">{pt.id}.</span>
                      {pt.name_en}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                      {pt.tip_en}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" dir="rtl">
                    {pt.letters.map((ch) => (
                      <span key={ch} className="font-quran text-xl text-primary">
                        {ch}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <footer className="pt-4 pb-2 text-center text-xs text-muted-foreground">
          Quran text and audio: Quran Foundation
        </footer>
      </main>
    </div>
  );
}
