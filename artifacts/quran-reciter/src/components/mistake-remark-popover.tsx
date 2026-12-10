import type { ReactElement } from "react";
import { Link } from "wouter";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { ChevronRight, GraduationCap, X } from "lucide-react";
import type { WordAnalysis } from "@workspace/api-client-react";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import { extractBaseLetter } from "@/lib/makharij";
import { lessonsForMistakes } from "@/lib/mistake-lessons";
import { cn } from "@/lib/utils";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

type Mistake = WordAnalysis["mistakes"][number];

const TYPE_LABEL: Record<string, string> = {
  "wrong letter": "Wrong letter",
  "wrong vowel": "Wrong vowel",
  dropped: "Sound dropped",
  added: "Sound added",
  "skipped word": "Word skipped",
  madd: "Madd length",
  ghunnah: "Ghunnah",
  qalqalah: "Qalqalah",
  tafkhim: "Should be heavy",
  tarqiq: "Should be light",
};

/** A few words on the page itself saying what went wrong, e.g. "ز for ر", "madd", "skipped". */
export function mistakeShortLabel(mistakes: Mistake[]): string {
  const m = mistakes[0];
  if (!m) return "";
  let label: string;
  if (m.type === "wrong letter") {
    const heard = extractBaseLetter(m.heardLetter);
    const want = extractBaseLetter(m.expectedLetter);
    label = heard && want ? `${heard} for ${want}` : "letter";
  } else {
    label =
      {
        "wrong vowel": "vowel",
        dropped: "dropped",
        added: "added",
        "skipped word": "skipped",
        madd: "madd",
        ghunnah: "ghunnah",
        qalqalah: "qalqalah",
        tafkhim: "heavy",
        tarqiq: "light",
      }[m.type] ?? m.type;
  }
  return mistakes.length > 1 ? `${label} +${mistakes.length - 1}` : label;
}

/** The pronunciation and tajweed remarks for one word, as a popover anchored to the word. */
export function MistakeRemarkPopover({
  word,
  wordText,
  verseKey,
  open,
  onOpenChange,
  children,
}: {
  word: WordAnalysis;
  wordText: string;
  verseKey: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactElement;
}) {
  const lessons = lessonsForMistakes(word.mistakes).slice(0, 2);
  const serious = word.status === "wrong" || word.status === "missed";
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger asChild>{children}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="center"
          sideOffset={6}
          collisionPadding={12}
          aria-label="Pronunciation remark"
          data-testid="popover-mistake-remark"
          className={cn(
            "z-50 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border bg-card p-3.5 text-foreground shadow-xl outline-none space-y-2",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
            "data-[state=open]:zoom-in-95 data-[side=top]:slide-in-from-bottom-2 data-[side=bottom]:slide-in-from-top-2",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <span
              className={cn(
                "text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full",
                serious ? "bg-rose-600/15 text-rose-900" : "bg-amber-500/20 text-amber-900",
              )}
            >
              {serious ? "Mistake" : "Tajweed"}
            </span>
            <PopoverPrimitive.Close
              aria-label="Close"
              className={cn("-mr-1 -mt-1 h-8 w-8 grid place-items-center rounded-lg text-muted-foreground hover:bg-secondary", FOCUS_RING)}
            >
              <X className="h-4 w-4" aria-hidden />
            </PopoverPrimitive.Close>
          </div>

          <p dir="rtl" lang="ar" className="font-quran text-2xl leading-[1.8] text-primary text-right">
            {wordText}
          </p>

          <ul className="space-y-2">
            {word.mistakes.map((m, i) => (
              <li key={i} className="space-y-0.5">
                <p className="text-sm">
                  <span className="font-semibold">{TYPE_LABEL[m.type] ?? m.type}</span>
                  {m.type === "wrong letter" && extractBaseLetter(m.expectedLetter) && (
                    <span className="text-muted-foreground">
                      {" "}
                      · you said{" "}
                      <bdi lang="ar" className="font-quran text-base text-rose-700">
                        {extractBaseLetter(m.heardLetter) ?? "?"}
                      </bdi>
                      , it needs{" "}
                      <bdi lang="ar" className="font-quran text-base text-emerald-700">
                        {extractBaseLetter(m.expectedLetter)}
                      </bdi>
                    </span>
                  )}
                </p>
                <p className="text-[13px] leading-snug text-foreground/85">{m.remark}</p>
                <ReportAiFeedback
                  className="text-muted-foreground"
                  verseKey={verseKey}
                  wordPosition={word.position}
                  word={word.word}
                  mistakeType={m.type}
                  remark={m.remark}
                />
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-1.5 text-[12px]">
            <Link
              href={`/?verse=${verseKey}&focus=${encodeURIComponent(word.word)}`}
              className={cn("inline-flex items-center gap-1 font-medium text-primary hover:underline", FOCUS_RING)}
              data-testid="link-practise-ayah"
            >
              Practise this ayah <ChevronRight className="h-3 w-3" aria-hidden />
            </Link>
            {lessons.map((l) => (
              <a
                key={l.href}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn("inline-flex items-center gap-1 text-primary hover:underline", FOCUS_RING)}
              >
                <GraduationCap className="h-3.5 w-3.5 text-accent" aria-hidden /> {l.label}
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ))}
          </div>

          <PopoverPrimitive.Arrow width={14} height={7} className="fill-card" />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
