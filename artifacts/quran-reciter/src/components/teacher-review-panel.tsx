import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Check, Copy, GraduationCap, Loader2, Share2, AlertCircle } from "lucide-react";
import type { AnalyzeRecitationResult } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";
import {
  createReview,
  loadMyReviews,
  reviewLinks,
  reviewsEnabled,
  wordsFromText,
  type MyReview,
} from "@/lib/reviews";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function CopyButton({ text, label, testId }: { text: string; label: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        } catch {
          window.prompt("Copy this link:", text);
        }
      }}
      className={cn(
        "min-h-[44px] px-3 rounded-xl border border-border bg-background text-xs font-medium inline-flex items-center gap-2",
        FOCUS_RING,
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      {copied ? "Copied" : label}
    </button>
  );
}

export interface TeacherReviewPanelProps {
  verseKey: string;
  textUthmani: string;
  recording: Blob;
  analysis: AnalyzeRecitationResult | null;
}

export function TeacherReviewPanel({ verseKey, textUthmani, recording, analysis }: TeacherReviewPanelProps) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<MyReview | null>(null);
  const [existing, setExisting] = useState<MyReview[]>([]);

  useEffect(() => {
    let alive = true;
    void reviewsEnabled().then((ok) => alive && setEnabled(ok));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setExisting(loadMyReviews().filter((r) => r.verseKey === verseKey));
    setCreated(null);
    setOpen(false);
  }, [verseKey]);

  const words = useMemo(
    () =>
      analysis?.words?.length
        ? analysis.words.map((w) => ({ position: w.position, word: w.word }))
        : wordsFromText(textUthmani),
    [analysis, textUthmani],
  );

  if (!enabled) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const audioBase64 = await blobToBase64(recording);
      const mine = await createReview({
        verseKey,
        textUthmani,
        words,
        audioBase64,
        aiResult: analysis ?? null,
        learnerNote: note.trim(),
      });
      setCreated(mine);
      setExisting(loadMyReviews().filter((r) => r.verseKey === verseKey));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the review link.");
    } finally {
      setBusy(false);
    }
  };

  const links = created ? reviewLinks(created.id, created.key) : null;
  const shareText = `Assalamu alaikum, could you listen to my recitation of ${verseKey} and mark any corrections? `;

  return (
    <div className="rounded-xl border border-border bg-background/70 p-3.5 space-y-3" data-testid="panel-teacher-review">
      {existing.length > 0 && !created && (
        <p className="text-xs text-muted-foreground">
          You've asked for a review of this ayah.{" "}
          <Link href={`/review/${existing[0]!.id}`} className="font-medium text-primary underline underline-offset-2" data-testid="link-existing-review">
            See status and corrections
          </Link>
        </p>
      )}

      {!open && !created && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="button-ask-teacher"
          className={cn(
            "min-h-[44px] w-full px-4 py-2.5 rounded-xl border border-primary/30 bg-primary/5 text-sm font-medium text-foreground inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
            FOCUS_RING,
          )}
        >
          <GraduationCap className="h-4 w-4 text-primary shrink-0" aria-hidden />
          Ask a teacher to review
        </button>
      )}

      {open && !created && (
        <div className="space-y-3">
          <p className="text-sm font-medium">Ask a teacher to review this recording</p>
          <p className="text-xs text-muted-foreground">
            You'll get a private link to send to your teacher. They can listen, mark words and write corrections, and
            you'll see them here. No account needed.
          </p>
          <label className="block text-xs font-medium" htmlFor="review-note">
            Message for your teacher (optional)
          </label>
          <textarea
            id="review-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="e.g. I'm not sure about my ح and ع"
            className="w-full rounded-xl border border-border bg-background p-2.5 text-sm"
            data-testid="input-review-note"
          />
          <label className="flex items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
              data-testid="checkbox-review-consent"
            />
            <span>
              I agree to upload this recording. It's kept for 14 days so my teacher can listen, and anyone with the link
              can hear it. If you're under 18, ask a parent or guardian first.
            </span>
          </label>
          {error && (
            <p role="alert" className="text-xs text-destructive flex items-start gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden /> {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!agreed || busy}
              onClick={() => void submit()}
              data-testid="button-create-review"
              className={cn(
                "min-h-[44px] flex-1 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40",
                FOCUS_RING,
              )}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Create review link
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={cn("min-h-[44px] px-4 rounded-xl border border-border text-sm", FOCUS_RING)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {created && links && (
        <div className="space-y-3" data-testid="panel-review-links">
          <p className="text-sm font-medium text-emerald-800">Review link ready</p>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">Send this link to your teacher</p>
            <p className="text-[11px] break-all rounded-lg bg-muted px-2.5 py-2 font-mono" data-testid="text-teacher-link">
              {links.teacher}
            </p>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={links.teacher} label="Copy teacher link" testId="button-copy-teacher-link" />
              {typeof navigator.share === "function" && (
                <button
                  type="button"
                  onClick={() => void navigator.share({ title: "HURUF recitation review", text: shareText, url: links.teacher }).catch(() => {})}
                  data-testid="button-share-teacher-link"
                  className={cn(
                    "min-h-[44px] px-3 rounded-xl border border-border bg-background text-xs font-medium inline-flex items-center gap-2",
                    FOCUS_RING,
                  )}
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden /> Share
                </button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">Only send it to your teacher: anyone with this link can add corrections.</p>
          </div>
          <Link
            href={`/review/${created.id}`}
            className="inline-flex text-xs font-medium text-primary underline underline-offset-2"
            data-testid="link-my-review"
          >
            Check for corrections later (also under "Teacher reviews" in the menu)
          </Link>
        </div>
      )}
    </div>
  );
}
