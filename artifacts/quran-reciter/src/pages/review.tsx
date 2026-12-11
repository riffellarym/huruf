import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { AlertCircle, Check, GraduationCap, Loader2, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import {
  STATUS_LABEL,
  fetchReview,
  loadMyReviews,
  reviewAudioUrl,
  reviewLinks,
  submitTeacherReview,
  type PublicReview,
  type TeacherStatus,
  type TeacherWordNote,
} from "@/lib/reviews";
import { toMushaf } from "@/lib/mushaf";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const STATUS_STYLE: Record<TeacherStatus, string> = {
  correct: "border-emerald-600/40 bg-emerald-600/10 text-emerald-900",
  minor: "border-amber-500/50 bg-amber-500/10 text-amber-900",
  wrong: "border-rose-500/50 bg-rose-500/10 text-rose-900",
  missed: "border-rose-500/50 bg-rose-500/10 text-rose-900 line-through",
};
const STATUSES: TeacherStatus[] = ["correct", "minor", "wrong", "missed"];

function aiFlags(review: PublicReview): Map<number, string> {
  const map = new Map<number, string>();
  for (const w of review.aiResult?.words ?? []) {
    if (w.status && w.status !== "correct") {
      map.set(w.position, w.mistakes?.map((m) => m.remark).filter(Boolean).join("; ") || w.status);
    }
  }
  return map;
}

/** AI remarks on one word, for the teacher to report when the AI got it wrong. */
function aiMistakesAt(review: PublicReview, position: number): Array<{ type: string; remark: string }> {
  const w = review.aiResult?.words?.find((x) => x.position === position);
  return (w?.mistakes ?? [])
    .filter((m): m is { remark: string; type?: string } => Boolean(m.remark))
    .map((m) => ({ type: m.type ?? w?.status ?? "unknown", remark: m.remark }));
}

function TeacherForm({ review, teacherKey }: { review: PublicReview; teacherKey: string }) {
  const queryClient = useQueryClient();
  const flags = useMemo(() => aiFlags(review), [review]);
  const [notes, setNotes] = useState<Map<number, TeacherWordNote>>(() => {
    const m = new Map<number, TeacherWordNote>();
    for (const n of review.review?.words ?? []) m.set(n.position, n);
    return m;
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [overall, setOverall] = useState(review.review?.overall ?? "");
  const { user } = useAuth();
  const [name, setName] = useState(review.review?.reviewerName ?? (user?.role === "teacher" || user?.role === "admin" ? user.name : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const noteFor = (pos: number): TeacherWordNote => notes.get(pos) ?? { position: pos, status: "correct" };
  const update = (pos: number, patch: Partial<TeacherWordNote>) => {
    setSaved(false);
    setNotes((prev) => new Map(prev).set(pos, { ...noteFor(pos), ...patch }));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const words = [...notes.values()].filter(
        (n) => n.status !== "correct" || n.comment?.trim() || n.expectedLetter || n.heardLetter,
      );
      await submitTeacherReview(review.id, { key: teacherKey, reviewerName: name, overall, words });
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ["review", review.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the corrections.");
    } finally {
      setBusy(false);
    }
  };

  const sel = selected !== null ? review.words.find((w) => w.position === selected) : undefined;

  return (
    <section className="rounded-2xl border bg-card/80 p-4 space-y-4" aria-labelledby="teacher-heading" data-testid="panel-teacher-form">
      <div>
        <h2 id="teacher-heading" className="text-base font-semibold flex items-center gap-2">
          <GraduationCap className="h-4 w-4 text-primary" aria-hidden /> Your corrections
        </h2>
        <p className="text-xs text-muted-foreground mt-1">
          Tap a word to mark it and add a note. Words you don't touch count as correct.
          {flags.size > 0 && " A dot shows where the AI flagged something, as a hint only."}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 justify-start" dir="rtl">
        {review.words.map((w) => {
          const n = noteFor(w.position);
          return (
            <button
              key={w.position}
              type="button"
              onClick={() => setSelected(w.position)}
              aria-pressed={selected === w.position}
              aria-label={`${w.word}: ${STATUS_LABEL[n.status]}`}
              data-testid={`button-review-word-${w.position}`}
              className={cn(
                "relative min-h-[48px] px-3 rounded-xl border font-quran text-2xl leading-none",
                STATUS_STYLE[n.status],
                selected === w.position && "ring-2 ring-primary",
                FOCUS_RING,
              )}
            >
              {toMushaf(w.word)}
              {flags.has(w.position) && (
                <span className="absolute -top-1 -left-1 h-2.5 w-2.5 rounded-full bg-accent" aria-hidden title="AI flag" />
              )}
            </button>
          );
        })}
      </div>

      {sel && (
        <div className="rounded-xl border border-border bg-background p-3 space-y-3" data-testid="panel-word-editor">
          <p className="text-sm">
            <span className="font-quran text-2xl" dir="rtl">{toMushaf(sel.word)}</span>
            {flags.get(sel.position) && (
              <span className="block text-[11px] text-muted-foreground mt-1">
                <Sparkles className="inline h-3 w-3 mr-1" aria-hidden />AI hint: {flags.get(sel.position)}
              </span>
            )}
          </p>
          {aiMistakesAt(review, sel.position).map((m, i) => (
            <ReportAiFeedback
              key={`${sel.position}-${i}`}
              className="text-muted-foreground"
              verseKey={review.verseKey}
              wordPosition={sel.position}
              word={sel.word}
              mistakeType={m.type}
              remark={m.remark}
            />
          ))}
          <div role="radiogroup" aria-label="Word status" className="flex flex-wrap gap-2">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={noteFor(sel.position).status === s}
                onClick={() => update(sel.position, { status: s })}
                data-testid={`button-status-${s}`}
                className={cn(
                  "min-h-[40px] px-3 rounded-lg border text-xs font-medium",
                  noteFor(sel.position).status === s ? STATUS_STYLE[s] + " ring-1 ring-current" : "border-border",
                  FOCUS_RING,
                )}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs space-y-1">
              <span className="block font-medium">Should be (letter)</span>
              <input
                value={noteFor(sel.position).expectedLetter ?? ""}
                onChange={(e) => update(sel.position, { expectedLetter: e.target.value })}
                maxLength={8}
                dir="rtl"
                className="w-full rounded-lg border border-border bg-background p-2 font-quran text-xl"
                data-testid="input-expected-letter"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="block font-medium">Heard (letter)</span>
              <input
                value={noteFor(sel.position).heardLetter ?? ""}
                onChange={(e) => update(sel.position, { heardLetter: e.target.value })}
                maxLength={8}
                dir="rtl"
                className="w-full rounded-lg border border-border bg-background p-2 font-quran text-xl"
                data-testid="input-heard-letter"
              />
            </label>
          </div>
          <label className="block text-xs space-y-1">
            <span className="block font-medium">Note for this word</span>
            <textarea
              value={noteFor(sel.position).comment ?? ""}
              onChange={(e) => update(sel.position, { comment: e.target.value })}
              maxLength={500}
              rows={2}
              placeholder="e.g. Make the ح from the middle of the throat, not like ه"
              className="w-full rounded-lg border border-border bg-background p-2 text-sm"
              data-testid="input-word-comment"
            />
          </label>
        </div>
      )}

      <label className="block text-xs space-y-1">
        <span className="block font-medium">Overall feedback</span>
        <textarea
          value={overall}
          onChange={(e) => { setOverall(e.target.value); setSaved(false); }}
          maxLength={2000}
          rows={3}
          className="w-full rounded-xl border border-border bg-background p-2.5 text-sm"
          data-testid="input-overall"
        />
      </label>
      <label className="block text-xs space-y-1">
        <span className="block font-medium">Your name (optional)</span>
        <input
          value={name}
          onChange={(e) => { setName(e.target.value); setSaved(false); }}
          maxLength={80}
          className="w-full rounded-xl border border-border bg-background p-2.5 text-sm"
          data-testid="input-reviewer-name"
        />
      </label>

      {error && (
        <p role="alert" className="text-xs text-destructive flex items-start gap-2">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden /> {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy}
        data-testid="button-submit-review"
        className={cn(
          "min-h-[48px] w-full rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50",
          FOCUS_RING,
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : saved ? <Check className="h-4 w-4" aria-hidden /> : null}
        {saved ? "Corrections sent. You can still edit them." : review.review ? "Update corrections" : "Send corrections"}
      </button>
      {saved && (user?.role === "teacher" || user?.role === "admin") && (
        <Link href="/teacher/requests" className="block text-center text-xs font-medium text-primary underline underline-offset-2" data-testid="link-back-requests">
          Back to correction requests
        </Link>
      )}
    </section>
  );
}

function Corrections({ review }: { review: PublicReview }) {
  const r = review.review!;
  const byPos = new Map(r.words.map((n) => [n.position, n]));
  const flagged = r.words.filter((n) => n.status !== "correct" || n.comment);
  return (
    <section className="rounded-2xl border bg-card/80 p-4 space-y-4" aria-labelledby="corrections-heading" data-testid="panel-corrections">
      <div>
        <h2 id="corrections-heading" className="text-base font-semibold flex items-center gap-2">
          <GraduationCap className="h-4 w-4 text-primary" aria-hidden /> Teacher's corrections
        </h2>
        <p className="text-xs text-muted-foreground mt-1">
          {r.reviewerName ? `From ${r.reviewerName}` : "From your teacher"} · {new Date(r.reviewedAt).toLocaleDateString()}
        </p>
      </div>
      <div className="flex flex-wrap gap-2" dir="rtl">
        {review.words.map((w) => {
          const status = byPos.get(w.position)?.status ?? "correct";
          return (
            <span
              key={w.position}
              className={cn("min-h-[44px] px-3 inline-flex items-center rounded-xl border font-quran text-2xl", STATUS_STYLE[status])}
              aria-label={`${w.word}: ${STATUS_LABEL[status]}`}
            >
              {toMushaf(w.word)}
            </span>
          );
        })}
      </div>
      {flagged.length > 0 ? (
        <ul className="space-y-2">
          {flagged.map((n) => {
            const w = review.words.find((x) => x.position === n.position);
            return (
              <li key={n.position} className="rounded-xl border border-border bg-background p-3 text-sm space-y-1" data-testid={`item-correction-${n.position}`}>
                <p className="flex items-center gap-2">
                  <span className="font-quran text-2xl" dir="rtl">{toMushaf(w?.word ?? "")}</span>
                  <span className={cn("text-[11px] font-medium rounded-full border px-2 py-0.5", STATUS_STYLE[n.status])}>{STATUS_LABEL[n.status]}</span>
                </p>
                {(n.expectedLetter || n.heardLetter) && (
                  <p className="text-xs">
                    {n.heardLetter && <>You said <span className="font-quran text-lg">{n.heardLetter}</span>. </>}
                    {n.expectedLetter && <>It should be <span className="font-quran text-lg">{n.expectedLetter}</span>.</>}
                  </p>
                )}
                {n.comment && <p className="text-xs text-foreground/80">{n.comment}</p>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-emerald-800 font-medium">Your teacher marked every word as correct.</p>
      )}
      {r.overall && (
        <div className="rounded-xl bg-primary/5 border border-primary/15 p-3 text-sm whitespace-pre-wrap" data-testid="text-overall">
          {r.overall}
        </div>
      )}
      <Link href="/lessons/letters" className="inline-flex text-xs font-medium text-primary underline underline-offset-2">
        Review letters and their makharij
      </Link>
    </section>
  );
}

export default function ReviewPage() {
  const [, params] = useRoute("/review/:id");
  const id = params?.id ?? "";
  const teacherKey = useMemo(() => new URLSearchParams(window.location.search).get("k") ?? "", []);
  const mine = useMemo(() => loadMyReviews().find((r) => r.id === id), [id]);

  const q = useQuery({
    queryKey: ["review", id],
    queryFn: () => fetchReview(id),
    enabled: !!id,
    retry: false,
    refetchInterval: teacherKey ? false : 60_000,
  });

  useEffect(() => {
    document.title = teacherKey ? "Review a recitation · HURUF" : "Teacher review · HURUF";
  }, [teacherKey]);

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
        {q.isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading recording…
          </div>
        )}
        {q.isError && (
          <div role="alert" className="rounded-2xl border border-destructive/35 bg-destructive/5 p-4 text-sm text-destructive">
            {(q.error as Error).message}
          </div>
        )}
        {q.data && (
          <>
            <header className="space-y-1">
              <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                {teacherKey ? "Recitation review" : "Teacher review"} · {q.data.verseKey}
              </p>
              <h1 className="text-xl font-semibold">
                {teacherKey ? "Listen and mark any corrections" : q.data.review ? "Your teacher replied" : "Waiting for your teacher"}
              </h1>
            </header>

            <section className="rounded-2xl border bg-card/80 p-4 space-y-3">
              <p className="font-quran text-3xl leading-loose text-right" dir="rtl" data-testid="text-review-ayah">
                {toMushaf(q.data.textUthmani)}
              </p>
              {q.data.audioExpired ? (
                <p className="text-xs text-muted-foreground">The recording was removed after 14 days. The corrections stay here.</p>
              ) : (
                <audio controls preload="metadata" src={reviewAudioUrl(id)} className="w-full" data-testid="audio-review" />
              )}
              {q.data.learnerNote && (
                <p className="text-sm rounded-xl bg-muted px-3 py-2">
                  <span className="text-xs font-medium block text-muted-foreground">Message from the learner</span>
                  {q.data.learnerNote}
                </p>
              )}
            </section>

            {teacherKey ? (
              <TeacherForm review={q.data} teacherKey={teacherKey} />
            ) : q.data.review ? (
              <Corrections review={q.data} />
            ) : (
              <section className="rounded-2xl border bg-card/80 p-4 space-y-2 text-sm" data-testid="panel-waiting">
                <p>Your teacher hasn't sent corrections yet. This page checks again every minute.</p>
                {mine && (
                  <p className="text-xs text-muted-foreground break-all">
                    Teacher link: <span className="font-mono">{reviewLinks(mine.id, mine.key).teacher}</span>
                  </p>
                )}
              </section>
            )}

            <p className="text-[11px] text-muted-foreground">
              Recording deleted automatically on {new Date(q.data.expiresAt).toLocaleDateString()}.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
