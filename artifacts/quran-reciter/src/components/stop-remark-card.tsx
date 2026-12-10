import type { ReactElement } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { X } from "lucide-react";
import type { PageStopResult } from "@/lib/waqf";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import { cn } from "@/lib/utils";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

/**
 * The stop (waqf) and restart (ibtida) remark for one word, opened as a small popover
 * anchored to the word on the page: tap the word (or its Stop badge) to open it.
 */
export function StopRemarkPopover({
  stop,
  open,
  onOpenChange,
  children,
}: {
  stop: PageStopResult;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The word on the page: becomes the popover's trigger. */
  children: ReactElement;
}) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger asChild>{children}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="center"
          sideOffset={6}
          collisionPadding={12}
          aria-label={`${stop.badge}: stop remark`}
          data-testid="popover-stop-remark"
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
                stop.color === "green"
                  ? "bg-emerald-600/15 text-emerald-900"
                  : stop.color === "amber"
                    ? "bg-amber-500/20 text-amber-900"
                    : "bg-rose-600/15 text-rose-900",
              )}
            >
              {stop.badge}
            </span>
            <PopoverPrimitive.Close
              aria-label="Close"
              data-testid="button-close-stop"
              className={cn("-mr-1 -mt-1 h-8 w-8 grid place-items-center rounded-lg text-muted-foreground hover:bg-secondary", FOCUS_RING)}
            >
              <X className="h-4 w-4" aria-hidden />
            </PopoverPrimitive.Close>
          </div>

          <p className="text-sm leading-relaxed text-foreground/90">{stop.explanation}</p>

          {stop.ibtida && (
            <p
              className={cn(
                "text-[13px] leading-snug rounded-xl px-2.5 py-1.5",
                stop.ibtida.ok ? "bg-emerald-600/10 text-emerald-900" : "bg-amber-500/15 text-amber-950 font-medium",
              )}
              data-testid="text-stop-ibtida"
            >
              {stop.ibtida.message}
            </p>
          )}

          {stop.qabihSource && <p className="text-[11px] text-muted-foreground">Source: {stop.qabihSource}</p>}

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
            <span>
              {stop.verseKey} · Line {stop.lineNumber}
            </span>
            <ReportAiFeedback
              verseKey={stop.verseKey}
              wordPosition={stop.wordPosition}
              word={stop.wordText}
              mistakeType={stop.ibtida && !stop.ibtida.ok ? "ibtida" : "waqf"}
              remark={stop.ibtida && !stop.ibtida.ok ? `${stop.explanation} ${stop.ibtida.message}` : stop.explanation}
            />
          </div>

          <PopoverPrimitive.Arrow width={14} height={7} className="fill-card drop-shadow-[0_1px_0_hsl(var(--border))]" />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
