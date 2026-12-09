import { useEffect, useId, useState } from "react";
import { AlertCircle, Check, Flag, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { REASON_LABEL, feedbackEnabled, reportAiFeedback, type FeedbackReason } from "@/lib/ai-feedback";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

export interface ReportAiFeedbackProps {
  verseKey: string;
  wordPosition: number;
  word: string;
  mistakeType: string;
  remark: string;
  className?: string;
}

/** "This feedback is wrong" link + short form, shown under an AI remark. */
export function ReportAiFeedback({ className, ...props }: ReportAiFeedbackProps) {
  const groupId = useId();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<FeedbackReason>("rule_not_applicable");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let alive = true;
    void feedbackEnabled().then((ok) => alive && setEnabled(ok));
    return () => {
      alive = false;
    };
  }, []);

  if (!enabled) return null;

  if (sent) {
    return (
      <p className={cn("text-[11px] inline-flex items-center gap-1.5 opacity-90", className)} data-testid="text-report-sent">
        <Check className="h-3 w-3" aria-hidden /> Thanks, your report will be checked.
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="button-report-ai"
        className={cn("text-[11px] underline underline-offset-2 opacity-80 hover:opacity-100 inline-flex items-center gap-1 rounded", FOCUS_RING, className)}
      >
        <Flag className="h-3 w-3" aria-hidden /> This feedback is wrong
      </button>
    );
  }

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await reportAiFeedback({ ...props, reason, comment: comment.trim() });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("rounded-lg bg-background text-foreground p-3 space-y-2.5 mt-1 text-left", className)} data-testid="form-report-ai">
      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium mb-1">What's wrong with this feedback?</legend>
        {(Object.keys(REASON_LABEL) as FeedbackReason[]).map((r) => (
          <label key={r} className="flex items-center gap-2 text-xs">
            <input
              type="radio"
              name={`reason-${groupId}`}
              checked={reason === r}
              onChange={() => setReason(r)}
              data-testid={`radio-reason-${r}`}
            />
            {REASON_LABEL[r]}
          </label>
        ))}
      </fieldset>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={1000}
        rows={2}
        placeholder="Optional: explain, e.g. the ل here comes after a kasra, so it's light"
        aria-label="Explain (optional)"
        className="w-full rounded-lg border border-border bg-background p-2 text-xs"
        data-testid="input-report-comment"
      />
      {error && (
        <p role="alert" className="text-[11px] text-destructive flex items-start gap-1.5">
          <AlertCircle className="h-3 w-3 shrink-0 mt-0.5" aria-hidden /> {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          data-testid="button-send-report"
          className={cn("min-h-[40px] px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50", FOCUS_RING)}
        >
          {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />} Send report
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={cn("min-h-[40px] px-3 rounded-lg border border-border text-xs", FOCUS_RING)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
