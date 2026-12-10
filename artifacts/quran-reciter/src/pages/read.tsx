import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowLeft, Bookmark, Check, ChevronLeft, ChevronRight, CheckCircle2, RefreshCw } from "lucide-react";
import {
  computeKhatmSchedule,
  getLocalTodayIso,
  loadKhatmState,
  quotaLabel,
  saveKhatmState,
  type KhatmState,
  type PageRef,
} from "@/lib/khatm-store";
import { syncPushTodayCompleted } from "@/lib/push-client";
import type { PageDetail } from "@/lib/waqf";
import { mushafOf } from "@/lib/mushaf";
import { TajweedLegend, TajweedText } from "@/components/tajweed-text";
import { categoriesIn } from "@/lib/tajweed";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

async function fetchPage(pageNumber: number): Promise<PageDetail> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/verses/by-page/${pageNumber}`);
  if (!res.ok) throw new Error(`Could not load page ${pageNumber}`);
  return (await res.json()) as PageDetail;
}

const pageRangeText = (pages: PageRef[]) =>
  pages.length === 0
    ? ""
    : pages.length === 1
      ? `p. ${pages[0].page}`
      : `p. ${pages[0].page}–${pages[pages.length - 1].page}`;

/** A reading session: only the pages of one day (or one prayer's part of it) in the Ramadan plan. */
export default function ReadPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const qc = useQueryClient();

  const [khatm, setKhatm] = useState<KhatmState | null>(null);
  useEffect(() => {
    void loadKhatmState().then(setKhatm);
  }, []);
  const summary = useMemo(
    () => (khatm?.plan ? computeKhatmSchedule(khatm.plan, khatm.readPages, []) : null),
    [khatm],
  );

  const dayNumber = Number(params.get("day")) || summary?.todaySchedule.dayNumber || 1;
  const part = params.get("part"); // a prayer name, or null for the whole day
  const day = summary?.days.find((d) => d.dayNumber === dayNumber) ?? null;
  const split = part && khatm?.plan?.splitByPrayers ? day?.prayerSplits.find((s) => s.prayer === part) ?? null : null;
  const pages: PageRef[] = split ? split.pages : day?.pages ?? [];
  const title = `Day ${dayNumber}${split ? ` · After ${split.prayer}` : ""}`;

  // Start on the requested page, else the first unread one
  const [idx, setIdx] = useState<number | null>(null);
  useEffect(() => {
    if (idx !== null || !khatm || pages.length === 0) return;
    const at = Number(params.get("at"));
    const atIdx = pages.findIndex((p) => p.page === at);
    const firstUnread = pages.findIndex((p) => !khatm.readPages[p.key]);
    setIdx(atIdx >= 0 ? atIdx : firstUnread >= 0 ? firstUnread : 0);
  }, [idx, khatm, pages, params]);
  const [finished, setFinished] = useState(false);
  // A new session (another part or day) starts fresh
  useEffect(() => {
    setIdx(null);
    setFinished(false);
  }, [search]);

  const current = idx !== null ? pages[idx] ?? null : null;
  const pageQ = useQuery({
    queryKey: ["mushaf-page", current?.page],
    queryFn: () => fetchPage(current!.page),
    enabled: Boolean(current),
    staleTime: 60 * 60 * 1000,
  });
  // Have the next page ready
  useEffect(() => {
    const next = idx !== null ? pages[idx + 1] : undefined;
    if (next) void qc.prefetchQuery({ queryKey: ["mushaf-page", next.page], queryFn: () => fetchPage(next.page), staleTime: 60 * 60 * 1000 });
  }, [idx, pages, qc]);

  const save = (next: KhatmState) => {
    setKhatm(next);
    void saveKhatmState(next);
    const plan = next.plan;
    if (plan?.remindersEnabled && plan.pushEndpoint) {
      const s = computeKhatmSchedule(plan, next.readPages, []);
      const done = s.todaySchedule.pages.every((p) => Boolean(next.readPages[p.key]));
      void syncPushTodayCompleted(plan.pushEndpoint, done ? getLocalTodayIso() : null);
    }
  };

  // Your place is kept as you read
  useEffect(() => {
    if (!khatm || !current || khatm.bookmark?.page === current.page) return;
    save({ ...khatm, bookmark: { page: current.page, savedAt: Date.now() } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.page]);

  const go = (i: number) => {
    setIdx(i);
    setFinished(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const markReadAndNext = () => {
    if (!khatm || !current || idx === null) return;
    const readPages = khatm.readPages[current.key] ? khatm.readPages : { ...khatm.readPages, [current.key]: Date.now() };
    save({ ...khatm, readPages });
    if (idx < pages.length - 1) go(idx + 1);
    else {
      setFinished(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const toggleRead = () => {
    if (!khatm || !current) return;
    const readPages = { ...khatm.readPages };
    if (readPages[current.key]) delete readPages[current.key];
    else readPages[current.key] = Date.now();
    save({ ...khatm, readPages });
  };

  const readCount = khatm ? pages.filter((p) => khatm.readPages[p.key]).length : 0;

  // The part that comes after this one
  const nextPart = useMemo(() => {
    if (!day || !split) return null;
    const i = day.prayerSplits.findIndex((s) => s.prayer === split.prayer);
    return day.prayerSplits.slice(i + 1).find((s) => s.pages.length > 0) ?? null;
  }, [day, split]);

  if (khatm && !khatm.plan) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-10 text-center space-y-3">
        <p className="font-serif text-xl text-primary">No Ramadan plan yet</p>
        <Link href="/khatm" className={cn("inline-flex min-h-[44px] items-center px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium", FOCUS_RING)}>
          Set up a plan
        </Link>
      </main>
    );
  }

  const page = pageQ.data;
  const isRead = Boolean(current && khatm?.readPages[current.key]);

  return (
    <main className="max-w-2xl mx-auto px-4 pt-5 pb-36 space-y-4">
      {/* What you're reading, and how much */}
      <header className="space-y-3" data-testid="read-header">
        <Link href="/khatm" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Ramadan plan
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-serif text-2xl text-primary" data-testid="text-read-title">{title}</h1>
            <p className="text-sm text-muted-foreground" data-testid="text-read-quota">
              {quotaLabel(pages.length, pages.length)} to read · {pageRangeText(pages)}
            </p>
          </div>
          {current && !finished && (
            <p className="font-serif text-lg text-primary tabular-nums" data-testid="text-read-position">
              Page {(idx ?? 0) + 1} <span className="text-sm text-muted-foreground">of {pages.length}</span>
            </p>
          )}
        </div>
        {/* One dot per page: filled = read, ring = the one open */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pages in this session">
          {pages.map((p, i) => {
            const r = Boolean(khatm?.readPages[p.key]);
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => go(i)}
                aria-label={`Page ${p.page}${r ? ", read" : ""}`}
                aria-current={i === idx && !finished ? "page" : undefined}
                data-testid={`dot-read-${p.page}`}
                className={cn(
                  "h-7 min-w-7 px-1.5 rounded-full text-[11px] font-medium tabular-nums border transition-colors",
                  r ? "bg-emerald-600 border-emerald-600 text-white" : "bg-background border-border text-muted-foreground",
                  i === idx && !finished && "ring-2 ring-accent ring-offset-1 ring-offset-background",
                  FOCUS_RING,
                )}
              >
                {p.page}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          {readCount} of {pages.length} read
        </p>
      </header>

      {finished ? (
        <section className="rise rounded-3xl border bg-card/90 p-6 text-center space-y-4" data-testid="section-read-done">
          <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" aria-hidden />
          <div>
            <p className="font-serif text-2xl text-primary">
              {readCount === pages.length ? "Done" : `${readCount} of ${pages.length} read`}
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              {title}: {quotaLabel(pages.length, pages.length)} ({pageRangeText(pages)})
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {nextPart && (
              <button
                type="button"
                onClick={() => {
                  navigate(`/read?day=${dayNumber}&part=${nextPart.prayer}`);
                  window.scrollTo({ top: 0 });
                }}
                data-testid="button-next-part"
                className={cn("min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium", FOCUS_RING)}
              >
                Next: after {nextPart.prayer} ({quotaLabel(nextPart.pages.length, nextPart.pages.length)})
              </button>
            )}
            <Link href="/khatm" className={cn("min-h-[44px] px-5 rounded-xl border border-border bg-background text-sm font-medium inline-flex items-center", FOCUS_RING)}>
              Back to the plan
            </Link>
          </div>
        </section>
      ) : (
        <section className="rise relative rounded-[28px] quran-card text-primary-foreground overflow-hidden" data-testid="section-read-page">
          <div className="absolute inset-2 rounded-[22px] border border-accent/40 pointer-events-none" />
          <div className="relative px-5 sm:px-7 pt-6 pb-7 space-y-4">
            {current && (
              <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.2em] text-primary-foreground/65">
                <span>Page {current.page}</span>
                {page && page.verses.length > 0 && (
                  <span>
                    {page.verses[0].verseKey}–{page.verses[page.verses.length - 1].verseKey}
                  </span>
                )}
              </div>
            )}
            {!current || pageQ.isLoading ? (
              <div className="space-y-3 py-6">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-10 rounded-xl bg-primary-foreground/10 animate-pulse" />
                ))}
              </div>
            ) : pageQ.isError ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-primary-foreground/80">Could not load page {current.page}.</p>
                <button
                  type="button"
                  onClick={() => pageQ.refetch()}
                  className={cn("min-h-[44px] rounded-full border border-accent/60 px-5 text-sm inline-flex items-center gap-2", FOCUS_RING)}
                >
                  <RefreshCw className="h-4 w-4" /> Try again
                </button>
              </div>
            ) : page ? (
              <>
                <div className="mushaf-page space-y-2 px-3 py-3 sm:px-4" dir="rtl" lang="ar" data-testid="read-lines">
                  {page.lines.map((line) => (
                    <div key={line.lineNumber} className="flex flex-wrap items-center justify-start gap-x-1.5 gap-y-2 border-b border-black/10 pb-2 last:border-b-0">
                      {line.words.map((w) =>
                        w.charType === "end" ? (
                          <span key={w.id} className="inline-grid place-items-center mx-0.5 h-8 min-w-8 px-1 rounded-full border border-accent/70 text-[hsl(30_70%_38%)] font-quran text-[18px]">
                            {w.textUthmani}
                          </span>
                        ) : (
                          <span key={w.id} className="px-0.5 font-quran text-[28px] sm:text-[32px] leading-[1.95]">
                            <TajweedText parts={w.tajweed} text={mushafOf(w)} />
                          </span>
                        ),
                      )}
                    </div>
                  ))}
                </div>
                <TajweedLegend present={categoriesIn(page.lines.flatMap((l) => l.words))} className="text-primary-foreground/85" />
              </>
            ) : null}
          </div>
        </section>
      )}

      {/* Sticky controls */}
      {current && !finished && (
        <div className="fixed bottom-0 inset-x-0 lg:left-64 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))]" data-testid="dock-read">
          <div className="max-w-2xl mx-auto rounded-3xl border bg-card/95 backdrop-blur shadow-[0_-10px_40px_-20px_hsl(164_40%_20%/0.45)] p-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => idx !== null && idx > 0 && go(idx - 1)}
              disabled={!idx}
              aria-label="Previous page"
              data-testid="button-read-prev"
              className={cn("h-12 w-12 shrink-0 grid place-items-center rounded-xl bg-secondary text-secondary-foreground disabled:opacity-35", FOCUS_RING)}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={toggleRead}
              aria-pressed={isRead}
              aria-label={isRead ? "Read (tap to undo)" : "Mark read without moving on"}
              data-testid="button-read-toggle"
              className={cn(
                "h-12 w-12 shrink-0 grid place-items-center rounded-xl border transition-colors",
                isRead ? "bg-emerald-700 border-emerald-700 text-white" : "border-border bg-background text-muted-foreground",
                FOCUS_RING,
              )}
            >
              <Check className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={markReadAndNext}
              data-testid="button-read-next"
              className={cn("flex-1 h-12 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2", FOCUS_RING)}
            >
              {idx !== null && idx < pages.length - 1 ? (
                <>
                  {isRead ? "Next page" : "Mark read & next"}
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  {isRead ? "Finish" : "Mark read & finish"}
                </>
              )}
            </button>
          </div>
          <p className="max-w-2xl mx-auto mt-1 text-center text-[11px] text-muted-foreground flex items-center justify-center gap-1">
            <Bookmark className="h-3 w-3" aria-hidden />
            Your place is saved as you read
          </p>
        </div>
      )}
    </main>
  );
}
