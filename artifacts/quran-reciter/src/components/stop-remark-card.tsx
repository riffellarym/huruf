import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { PageStopResult } from "@/lib/waqf";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import { toMushaf } from "@/lib/mushaf";
import { cn } from "@/lib/utils";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

/** The stop (waqf) and restart (ibtida) remark for one word, opened by tapping the word on the page. */
export function StopRemarkCard({ stop, onClose }: { stop: PageStopResult; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-card-title"
      className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      data-testid="dialog-stop-remark"
    >
      <div
        className="bg-card text-foreground w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border shadow-2xl p-5 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Stop &amp; restart</p>
            <span
              id="stop-card-title"
              className={cn(
                "inline-block text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full",
                stop.color === "green"
                  ? "bg-emerald-600/15 text-emerald-900"
                  : stop.color === "amber"
                    ? "bg-amber-500/20 text-amber-900"
                    : "bg-rose-600/15 text-rose-900",
              )}
            >
              {stop.badge}
            </span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            data-testid="button-close-stop"
            className={cn(
              "h-10 w-10 shrink-0 grid place-items-center rounded-xl border border-border bg-background/70",
              FOCUS_RING,
            )}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {stop.verseKey} · Line {stop.lineNumber}
          </span>
          <span dir="rtl" lang="ar" className="font-quran text-3xl text-primary leading-[1.8]">
            {toMushaf(stop.wordText)}
          </span>
        </div>

        <p className="text-sm text-foreground/90 leading-relaxed">{stop.explanation}</p>

        {stop.qabihSource && <p className="text-[11px] text-muted-foreground">Source: {stop.qabihSource}</p>}

        {stop.ibtida && (
          <p
            className={cn(
              "text-sm rounded-xl px-3 py-2",
              stop.ibtida.ok ? "bg-emerald-600/10 text-emerald-900" : "bg-amber-500/15 text-amber-950 font-medium",
            )}
            data-testid="text-stop-ibtida"
          >
            {stop.ibtida.message}
          </p>
        )}

        <ReportAiFeedback
          className="text-muted-foreground"
          verseKey={stop.verseKey}
          wordPosition={stop.wordPosition}
          word={stop.wordText}
          mistakeType={stop.ibtida && !stop.ibtida.ok ? "ibtida" : "waqf"}
          remark={stop.ibtida && !stop.ibtida.ok ? `${stop.explanation} ${stop.ibtida.message}` : stop.explanation}
        />

        <p className="text-[11px] text-muted-foreground border-t border-border/60 pt-2">
          AI practice feedback. It can be wrong and does not replace a teacher.
        </p>
      </div>
    </div>
  );
}
