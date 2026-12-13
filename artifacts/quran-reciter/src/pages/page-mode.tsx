import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Mic,
  Square,
  Play,
  Pause,
  RotateCcw,
  ShieldCheck,
  AlertCircle,
  Loader2,
  FlaskConical,
  RefreshCw,
  Bookmark,
  Check,
  Moon,
} from "lucide-react";
import { Link } from "wouter";
import {
  computeKhatmSchedule,
  getLocalTodayIso,
  loadKhatmState,
  quotaLabel,
  roundToMark,
  saveKhatmState,
  togglePageInPlan,
  type KhatmState,
} from "@/lib/khatm-store";
import { syncPushTodayCompleted } from "@/lib/push-client";
import {
  startWavRecording,
  type ActiveRecorder,
  type MicErrorKind,
  type RecordingResult,
} from "@/lib/wav-recorder";
import {
  buildIndexedPageWords,
  WAQF_SIGN_INFO,
  type PageDetail,
  type PageStopResult,
  type WaqfSignKind,
} from "@/lib/waqf";
import { StopRemarkPopover } from "@/components/stop-remark-card";
import { MistakeRemarkPopover, mistakeShortLabel } from "@/components/mistake-remark-popover";
import { analyseFullPage, type PageAnalysisResult } from "@/lib/page-analysis";
import { cn } from "@/lib/utils";
import { TajweedLegend, TajweedText } from "@/components/tajweed-text";
import { categoriesIn } from "@/lib/tajweed";
import { mushafOf, toMushaf } from "@/lib/mushaf";

const CONSENT_STORAGE_KEY = "huruf_mic_agreed_v2";
const PAGE_MAX_DURATION_MS = 180_000; // 3 minutes
const METER_BARS = 14;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const WAQF_LEGEND_ORDER: WaqfSignKind[] = [
  "must_stop",
  "stop_preferred",
  "either",
  "continue_preferred",
  "dont_stop",
  "muanaqah",
];

function formatTimer(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

async function fetchPage(pageNumber: number): Promise<PageDetail> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/verses/by-page/${pageNumber}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    const err = new Error(body.error ?? `Could not load page ${pageNumber}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as PageDetail;
}

export default function PageMode() {
  const [pageNumber, setPageNumber] = useState(() => {
    if (typeof window === "undefined") return 1;
    const p = Number(new URLSearchParams(window.location.search).get("page"));
    return Number.isInteger(p) && p >= 1 && p <= 604 ? p : 1;
  });

  // Ramadan plan: today's quota, mark this page read, bookmark it
  const [khatm, setKhatm] = useState<KhatmState | null>(null);
  useEffect(() => {
    void loadKhatmState().then(setKhatm);
  }, []);
  const khatmToday = useMemo(
    () => (khatm?.plan ? computeKhatmSchedule(khatm.plan, khatm.readPages, []) : null),
    [khatm],
  );
  const saveKhatm = (next: KhatmState) => {
    setKhatm(next);
    void saveKhatmState(next);
    const plan = next.plan;
    if (plan?.remindersEnabled && plan.pushEndpoint) {
      const s = computeKhatmSchedule(plan, next.readPages, []);
      const done = s.todaySchedule.pages.every((p) => Boolean(next.readPages[p.key]));
      void syncPushTodayCompleted(plan.pushEndpoint, done ? getLocalTodayIso() : null);
    }
  };

  const pageQ = useQuery({
    queryKey: ["mushaf-page", pageNumber],
    queryFn: () => fetchPage(pageNumber),
    retry: false,
  });

  const page = pageQ.data;
  const errStatus = (pageQ.error as { status?: number } | null)?.status;
  const notInPrelive = pageQ.isError && errStatus === 404;

  const indexedWords = useMemo(() => (page ? buildIndexedPageWords(page) : []), [page]);

  // Consent (shared with Ayah mode)
  const [hasAgreed, setHasAgreed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CONSENT_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [showConsent, setShowConsent] = useState(false);

  // Recording & playback state
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [micError, setMicError] = useState<{ kind: MicErrorKind; message: string } | null>(null);
  const [lastRecording, setLastRecording] = useState<RecordingResult | null>(null);
  const [playingMine, setPlayingMine] = useState(false);

  // Analysis state
  const [analysing, setAnalysing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [result, setResult] = useState<PageAnalysisResult | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  // What the page shows after an analysis: the stops (waqf/ibtida) or the pronunciation & tajweed mistakes
  const [view, setView] = useState<"stops" | "mistakes">("stops");
  const [selectedMistakeWordId, setSelectedMistakeWordId] = useState<number | null>(null);

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const stopPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingMine(false);
  }, []);

  // Reset state when changing Mushaf page
  useEffect(() => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    stopPlayback();
    setRecording(false);
    setElapsedMs(0);
    setLevel(0);
    setMicError(null);
    setLastRecording(null);
    setAnalysing(false);
    setProgress(null);
    setAnalysisError(null);
    setResult(null);
    setSelectedStopId(null);
  }, [pageNumber, stopPlayback]);

  // Manage object URL for playback
  useEffect(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (lastRecording?.blob) {
      audioUrlRef.current = URL.createObjectURL(lastRecording.blob);
    }
    return () => {
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, [lastRecording]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      abortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const runPageAnalysis = useCallback(
    async (rec: RecordingResult) => {
      if (indexedWords.length === 0) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setAnalysing(true);
      setAnalysisError(null);
      setResult(null);
      setProgress({ done: 0, total: 1 });

      try {
        const res = await analyseFullPage({
          words: indexedWords,
          samples16k: rec.samples16k,
          signal: controller.signal,
          onProgress: (done, total) => setProgress({ done, total }),
        });
        if (controller.signal.aborted) return;
        setResult(res);
      } catch (err) {
        if (abortRef.current !== controller) return;
        setAnalysisError(
          err instanceof Error
            ? err.message
            : "Could not finish analysing this page. Your recording is kept — try again.",
        );
      } finally {
        if (abortRef.current === controller) {
          setAnalysing(false);
        }
      }
    },
    [indexedWords],
  );

  const beginRecording = useCallback(async () => {
    stopPlayback();
    abortRef.current?.abort();
    setMicError(null);
    setAnalysisError(null);
    setResult(null);
    setElapsedMs(0);
    setLevel(0);

    const active = await startWavRecording(
      {
        onLevel: (lvl) => setLevel(lvl),
        onElapsed: (ms) => setElapsedMs(ms),
        onError: (kind, message) => {
          recorderRef.current = null;
          setRecording(false);
          setMicError({ kind, message });
        },
        onStop: (rec) => {
          recorderRef.current = null;
          setRecording(false);
          setElapsedMs(rec.durationMs);
          setLastRecording(rec);
          void runPageAnalysis(rec);
        },
      },
      {
        maxDurationMs: PAGE_MAX_DURATION_MS,
        silenceDurationMs: null, // Do not auto-stop on breath pauses while reciting a full page
      },
    );

    if (active) {
      recorderRef.current = active;
      setRecording(true);
    }
  }, [stopPlayback, runPageAnalysis]);

  const handleRecordTap = () => {
    if (!hasAgreed) {
      setShowConsent(true);
      return;
    }
    void beginRecording();
  };

  const handleAgreeAndRecord = () => {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, "true");
    } catch {
      // ignore
    }
    setHasAgreed(true);
    setShowConsent(false);
    void beginRecording();
  };

  const togglePlayback = () => {
    if (playingMine) {
      stopPlayback();
      return;
    }
    const url = audioUrlRef.current;
    if (!url) return;
    const a = new Audio(url);
    audioRef.current = a;
    setPlayingMine(true);
    const done = () => {
      if (audioRef.current === a) {
        audioRef.current = null;
        setPlayingMine(false);
      }
    };
    a.onended = done;
    a.onerror = done;
    a.play().catch(done);
  };

  // Map wordId -> stop result(s) for rendering markers on the Mushaf page
  const stopByWordId = useMemo(() => {
    const map = new Map<number, PageStopResult>();
    for (const s of result?.stops ?? []) {
      map.set(s.wordId, s);
    }
    return map;
  }, [result]);

  const verseRangeLabel = useMemo(() => {
    if (!page || page.verses.length === 0) return "";
    const first = page.verses[0].verseKey;
    const last = page.verses[page.verses.length - 1].verseKey;
    return first === last ? first : `${first} – ${last}`;
  }, [page]);

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-4 pt-6 pb-16 space-y-4">
      <div className="rise space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-serif text-2xl tracking-wide text-primary">
            Page practice
          </h1>
          <span
            className="inline-flex items-center gap-1 rounded-full border border-accent/60 bg-accent/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-foreground"
            data-testid="badge-experimental"
          >
            <FlaskConical className="h-3 w-3 text-accent" aria-hidden />
            Experimental
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Recite a full Mushaf page and check waqf (stopping) and ibtida (restarting).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="min-w-0 space-y-4">
        {/* Mushaf page picker */}
        <section className="rise rounded-2xl border bg-card/85 p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              disabled={pageNumber <= 1}
              aria-label="Previous Mushaf page"
              data-testid="button-prev-page"
              className={cn(
                "h-11 w-11 shrink-0 grid place-items-center rounded-xl bg-secondary text-secondary-foreground disabled:opacity-35 active:scale-95 transition-transform",
                FOCUS_RING,
              )}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div className="flex-1 flex items-center justify-center gap-2">
              <label htmlFor="page-number-input" className="text-xs uppercase tracking-wider text-muted-foreground">
                Mushaf Page
              </label>
              <input
                id="page-number-input"
                type="number"
                min={1}
                max={604}
                value={pageNumber}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isInteger(n) && n >= 1 && n <= 604) {
                    setPageNumber(n);
                  }
                }}
                data-testid="input-page-number"
                className={cn(
                  "w-20 h-11 rounded-xl border border-border bg-background/80 text-center text-sm font-medium tabular-nums",
                  FOCUS_RING,
                )}
              />
              <span className="text-xs text-muted-foreground">/ 604</span>
            </div>

            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.min(604, p + 1))}
              disabled={pageNumber >= 604}
              aria-label="Next Mushaf page"
              data-testid="button-next-page"
              className={cn(
                "h-11 w-11 shrink-0 grid place-items-center rounded-xl bg-secondary text-secondary-foreground disabled:opacity-35 active:scale-95 transition-transform",
                FOCUS_RING,
              )}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground mr-1">Quick pages:</span>
            {[
              { p: 1, label: "Page 1 (Al-Fatihah)" },
              { p: 2, label: "Page 2 (2:1–5)" },
              { p: 3, label: "Page 3 (2:6–16)" },
            ].map((item) => (
              <button
                key={item.p}
                type="button"
                onClick={() => setPageNumber(item.p)}
                data-testid={`button-quick-page-${item.p}`}
                className={cn(
                  "min-h-[36px] px-3 rounded-lg border transition-colors",
                  pageNumber === item.p
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background/70 text-foreground border-border hover:bg-secondary",
                  FOCUS_RING,
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* Ramadan plan bar */}
        {khatm?.plan && khatmToday && (() => {
          const plan = khatm.plan;
          const today = khatmToday.todaySchedule;
          const pageRead = roundToMark(plan, khatm.readPages, pageNumber) === null;
          const inToday = today.pages.some((p) => p.page === pageNumber);
          const bookmarked = khatm.bookmark?.page === pageNumber;
          return (
            <section className="rise rounded-2xl border border-accent/40 bg-secondary/50 p-3 space-y-2.5" data-testid="section-plan-bar">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <Link href="/khatm" className={cn("inline-flex items-center gap-1.5 font-medium text-primary hover:underline underline-offset-2", FOCUS_RING)}>
                  <Moon className="h-4 w-4" aria-hidden />
                  Ramadan plan · Day {today.dayNumber}
                </Link>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Today's quota: {quotaLabel(today.pages.length, today.pages.length)} ({today.pageRangeLabel.replace("Pages ", "p. ").replace("Page ", "p. ")}) · {today.readCount} read
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden>
                <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${today.pages.length ? Math.round((today.readCount / today.pages.length) * 100) : 0}%` }} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={pageRead}
                  onClick={() => saveKhatm({ ...khatm, readPages: togglePageInPlan(plan, khatm.readPages, pageNumber) })}
                  data-testid="button-plan-mark-read"
                  className={cn(
                    "min-h-[40px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors",
                    pageRead ? "bg-emerald-700 text-white" : "bg-primary text-primary-foreground",
                    FOCUS_RING,
                  )}
                >
                  <Check className="h-4 w-4" aria-hidden />
                  {pageRead ? `Page ${pageNumber} read` : `Mark page ${pageNumber} read`}
                </button>
                <button
                  type="button"
                  aria-pressed={bookmarked}
                  onClick={() => saveKhatm({ ...khatm, bookmark: bookmarked ? null : { page: pageNumber, savedAt: Date.now() } })}
                  data-testid="button-plan-bookmark"
                  className={cn(
                    "min-h-[40px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5",
                    bookmarked ? "border-accent bg-accent/20 text-foreground" : "border-border bg-background/70 text-foreground",
                    FOCUS_RING,
                  )}
                >
                  <Bookmark className={cn("h-4 w-4", bookmarked && "fill-accent text-primary")} aria-hidden />
                  {bookmarked ? "Bookmarked" : "Bookmark this page"}
                </button>
                {khatm.bookmark && !bookmarked && (
                  <button
                    type="button"
                    onClick={() => setPageNumber(khatm.bookmark!.page)}
                    data-testid="button-go-bookmark"
                    className={cn("min-h-[40px] px-2 text-xs text-primary underline underline-offset-2", FOCUS_RING)}
                  >
                    Go to bookmark (p. {khatm.bookmark.page})
                  </button>
                )}
                {!inToday && today.pages.length > 0 && (
                  <span className="text-xs text-muted-foreground">Not in today's pages</span>
                )}
              </div>
            </section>
          );
        })()}

        {/* Mushaf page rendered line by line */}
        <section
          className="rise relative rounded-[28px] quran-card text-primary-foreground overflow-hidden shadow-[0_24px_50px_-28px_hsl(220_55%_10%/0.75)]"
          data-testid="section-mushaf-page"
        >
          <div className="absolute inset-2 rounded-[22px] border border-accent/40 pointer-events-none" />
          <div className="relative px-5 sm:px-7 pt-6 pb-7 space-y-5">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.2em] text-primary-foreground/65">
              <span>Page {pageNumber} · Mushaf 1</span>
              <span>{verseRangeLabel}</span>
            </div>

            {/* Show the stops or the pronunciation & tajweed mistakes on the page */}
            <div
              role="radiogroup"
              aria-label="Show on the page"
              className="grid grid-cols-2 gap-1 rounded-2xl bg-primary-foreground/10 p-1"
              data-testid="toggle-page-view"
            >
              {(
                [
                  ["stops", "Stops", result?.stops.length],
                  [
                    "mistakes",
                    "Pronunciation & tajweed",
                    result ? Object.values(result.wordResultsById).filter((x) => x.mistakes.length > 0).length : undefined,
                  ],
                ] as const
              ).map(([v, label, n]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={view === v}
                  onClick={() => {
                    setView(v);
                    setSelectedStopId(null);
                    setSelectedMistakeWordId(null);
                  }}
                  data-testid={`toggle-view-${v}`}
                  className={cn(
                    "min-h-10 rounded-xl px-3 text-sm font-medium transition-colors",
                    view === v ? "bg-primary-foreground text-primary" : "text-primary-foreground/80 hover:bg-primary-foreground/10",
                    FOCUS_RING,
                  )}
                >
                  {label}
                  {typeof n === "number" && <span className="ml-1.5 text-xs opacity-70">({n})</span>}
                </button>
              ))}
            </div>

            {pageQ.isLoading ? (
              <div className="space-y-3 py-6">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-10 rounded-xl bg-primary-foreground/10 animate-pulse" />
                ))}
              </div>
            ) : notInPrelive ? (
              <div className="py-8 text-center space-y-3" data-testid="status-page-not-prelive">
                <p className="font-serif text-lg italic">Page {pageNumber} is not in pre-live.</p>
                <p className="text-sm text-primary-foreground/75 max-w-sm mx-auto">
                  The connected Quran Foundation pre-live API serves Al-Fatihah and Al-Baqarah (pages 1–49).
                </p>
                <button
                  type="button"
                  onClick={() => setPageNumber(2)}
                  className={cn(
                    "min-h-[44px] rounded-full bg-accent text-accent-foreground px-5 text-sm font-medium",
                    FOCUS_RING,
                  )}
                >
                  Open Page 2
                </button>
              </div>
            ) : pageQ.isError ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-primary-foreground/80">Could not load this page.</p>
                <button
                  type="button"
                  onClick={() => pageQ.refetch()}
                  className={cn(
                    "min-h-[44px] rounded-full border border-accent/60 px-5 text-sm inline-flex items-center gap-2",
                    FOCUS_RING,
                  )}
                >
                  <RefreshCw className="h-4 w-4" /> Try again
                </button>
              </div>
            ) : page ? (
              <div className="mushaf-page space-y-2 px-3 py-3 sm:px-4" dir="rtl" lang="ar" data-testid="mushaf-lines">
                {page.lines.map((line) => (
                  <div
                    key={line.lineNumber}
                    data-testid={`mushaf-line-${line.lineNumber}`}
                    className="flex flex-wrap items-center justify-start gap-x-1.5 gap-y-2 border-b border-black/10 pb-2 last:border-b-0"
                  >
                    {line.words.map((w) => {
                      if (w.charType === "end") {
                        return (
                          <span
                            key={w.id}
                            className="inline-grid place-items-center mx-0.5 h-8 min-w-8 px-1 rounded-full border border-accent/70 text-[hsl(30_70%_38%)] font-quran text-[18px]"
                          >
                            {w.textUthmani}
                          </span>
                        );
                      }

                      const stop = view === "stops" ? stopByWordId.get(w.id) : undefined;
                      const wordResult = view === "mistakes" ? result?.wordResultsById[w.id] : undefined;
                      const flagged = wordResult && wordResult.mistakes.length > 0 ? wordResult : undefined;
                      const markerBg =
                        stop?.color === "green"
                          ? "bg-emerald-400 text-emerald-950"
                          : stop?.color === "amber"
                            ? "bg-amber-300 text-amber-950"
                            : stop?.color === "red"
                              ? "bg-rose-400 text-rose-950"
                              : null;

                      const wordEl = (
                        <span
                          key={w.id}
                          {...(stop
                            ? {
                                // the popover trigger toggles on click; Enter/Space opens it from the keyboard
                                role: "button",
                                tabIndex: 0,
                                "aria-label": `${stop.badge}: show the stop remark`,
                                onKeyDown: (e: React.KeyboardEvent) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setSelectedStopId(stop.id);
                                  }
                                },
                                "data-testid": `word-stop-${w.id}`,
                              }
                            : flagged
                              ? {
                                  role: "button",
                                  tabIndex: 0,
                                  "aria-label": `${mistakeShortLabel(flagged.mistakes)}: show the remark`,
                                  onKeyDown: (e: React.KeyboardEvent) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      setSelectedMistakeWordId(w.id);
                                    }
                                  },
                                  "data-testid": `word-mistake-${w.id}`,
                                }
                              : {})}
                          className={cn(
                            "relative inline-flex items-baseline gap-1 rounded-lg px-1.5 py-0.5 font-quran text-[28px] sm:text-[32px] leading-[1.95] transition-colors",
                            (stop || flagged) && "cursor-pointer hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                            flagged && w.id === selectedMistakeWordId && "ring-2 ring-accent",
                            stop?.id === selectedStopId && "ring-2 ring-accent",
                            wordResult?.status === "wrong" || wordResult?.status === "missed"
                              ? "bg-rose-500/20"
                              : wordResult?.status === "minor"
                                ? "bg-amber-400/20"
                                : "",
                          )}
                        >
                          <TajweedText parts={w.tajweed} text={mushafOf(w)} />
                          {stop && markerBg && (
                            <span
                              dir="ltr"
                              title={stop.badge}
                              data-testid={`marker-stop-${w.id}`}
                              className={cn(
                                "font-sans text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full leading-none self-center",
                                markerBg,
                              )}
                            >
                              {stop.missedStop ? "Missed م" : "Stop"}
                            </span>
                          )}
                          {flagged && (
                            // what went wrong, on the page itself
                            <span
                              dir="ltr"
                              data-testid={`marker-mistake-${w.id}`}
                              className={cn(
                                "font-sans text-[11px] font-semibold px-1.5 py-0.5 rounded-full leading-none self-center whitespace-nowrap",
                                flagged.status === "minor" ? "bg-amber-300 text-amber-950" : "bg-rose-400 text-rose-950",
                              )}
                            >
                              {mistakeShortLabel(flagged.mistakes)}
                            </span>
                          )}
                        </span>
                      );
                      if (flagged) {
                        return (
                          <MistakeRemarkPopover
                            key={w.id}
                            word={flagged}
                            wordText={mushafOf(w)}
                            verseKey={w.verseKey}
                            open={selectedMistakeWordId === w.id}
                            onOpenChange={(o) => setSelectedMistakeWordId(o ? w.id : null)}
                          >
                            {wordEl}
                          </MistakeRemarkPopover>
                        );
                      }
                      return stop ? (
                        <StopRemarkPopover
                          key={w.id}
                          stop={stop}
                          open={selectedStopId === stop.id}
                          onOpenChange={(o) => setSelectedStopId(o ? stop.id : null)}
                        >
                          {wordEl}
                        </StopRemarkPopover>
                      ) : (
                        wordEl
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : null}
            {page && (
              <TajweedLegend
                present={categoriesIn(page.lines.flatMap((l) => l.words))}
                className="mt-4 text-primary-foreground/85"
              />
            )}
          </div>
        </section>

        {/* Results view: Stops & Ibtida list */}
        {result && (
          <section
            aria-labelledby="stops-heading"
            className="rise rounded-2xl border bg-card/90 p-5 space-y-4"
            data-testid="section-stops-results"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="stops-heading" className="font-serif text-lg text-primary">
                {view === "stops" ? <>Stops &amp; Restarts ({result.stops.length})</> : "Pronunciation & tajweed"}
              </h2>
              <span className="text-xs text-muted-foreground">
                {result.segmentsCount} segment{result.segmentsCount === 1 ? "" : "s"} analysed
              </span>
            </div>

            {result.failedSegments > 0 && (
              <p className="text-xs text-amber-800 bg-amber-500/10 rounded-xl px-3 py-2">
                {result.failedSegments} segment(s) could not be analysed; the stops found are still marked on the page.
              </p>
            )}

            {view === "mistakes" ? (
              (() => {
                const ws = Object.values(result.wordResultsById);
                const serious = ws.filter((x) => x.status === "wrong" || x.status === "missed").length;
                const minor = ws.filter((x) => x.status === "minor").length;
                return serious + minor === 0 ? (
                  <p className="text-sm text-muted-foreground">No pronunciation or tajweed remarks on this page.</p>
                ) : (
                  <div className="space-y-2" data-testid="mistakes-summary">
                    <div className="flex flex-wrap gap-2 text-xs">
                      {serious > 0 && (
                        <span className="rounded-full px-2.5 py-1 font-semibold bg-rose-600/15 text-rose-900">
                          {serious} mistake{serious === 1 ? "" : "s"}
                        </span>
                      )}
                      {minor > 0 && (
                        <span className="rounded-full px-2.5 py-1 font-semibold bg-amber-500/20 text-amber-900">
                          {minor} tajweed
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Each marked word says what went wrong. Tap it for the full remark.
                    </p>
                  </div>
                );
              })()
            ) : result.stops.length === 0 ? (
              <p className="text-sm text-muted-foreground">No pauses of 0.6 s or more were detected.</p>
            ) : (
              <div className="space-y-2" data-testid="stops-summary">
                <div className="flex flex-wrap gap-2 text-xs">
                  {(
                    [
                      ["green", "good", "bg-emerald-600/15 text-emerald-900"],
                      ["amber", "note", "bg-amber-500/20 text-amber-900"],
                      ["red", "to fix", "bg-rose-600/15 text-rose-900"],
                    ] as const
                  ).map(([color, label, cls]) => {
                    const n = result.stops.filter((x) => x.color === color).length;
                    return n > 0 ? (
                      <span key={color} className={cn("rounded-full px-2.5 py-1 font-semibold", cls)}>
                        {n} {label}
                      </span>
                    ) : null;
                  })}
                </div>
                <p className="text-sm text-muted-foreground">
                  Tap a word marked <span className="font-semibold">Stop</span> on the page to see what the stop and the
                  restart after it were like.
                </p>
              </div>
            )}

            <p
              className="text-[11px] text-muted-foreground border-t border-border/60 pt-2.5"
              data-testid="text-page-ai-disclaimer"
            >
              AI practice feedback. It can be wrong and does not replace a teacher.
            </p>
          </section>
        )}

          <footer className="pt-2 pb-2 text-center text-xs text-muted-foreground">
            Quran text and audio: Quran Foundation
          </footer>
        </div>

        {/* Sticky Right Panel: Recite Full Page + Waqf Signs Guide */}
        <aside
          className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto space-y-4"
          data-testid="panel-waqf-guide-right"
        >
          {/* Full-page recording & analysis controls */}
          {page && !notInPrelive && (
            <section
              aria-labelledby="page-recite-heading"
              className="rise rounded-2xl border bg-card/90 p-4 space-y-3 shadow-xs"
              data-testid="section-page-recite"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 id="page-recite-heading" className="font-serif text-base text-primary">
                    Recite full page
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Up to 3 min · splits at pauses (&ge; 0.6 s)
                  </p>
                </div>
                {lastRecording && !recording && (
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    {formatTimer(lastRecording.durationMs)}
                  </span>
                )}
              </div>

              {/* Same privacy consent notice */}
              {showConsent && !hasAgreed && !recording && (
                <div
                  role="region"
                  aria-label="Recording privacy notice"
                  className="rounded-xl border border-accent/40 bg-secondary/60 p-3 space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
                    <p className="text-xs leading-relaxed text-foreground">
                      Your recording stays on this device and is uploaded only for pronunciation analysis.
                      It is not stored on the server.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleAgreeAndRecord}
                      data-testid="button-page-agree"
                      className={cn(
                        "min-h-[44px] flex-1 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2",
                        FOCUS_RING,
                      )}
                    >
                      <Mic className="h-4 w-4" aria-hidden />
                      Agree
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowConsent(false)}
                      className={cn(
                        "min-h-[44px] px-3 rounded-xl border border-border bg-background/70 text-xs text-muted-foreground",
                        FOCUS_RING,
                      )}
                    >
                      Not now
                    </button>
                  </div>
                </div>
              )}

              {micError && !recording && (
                <div role="alert" className="rounded-xl border border-destructive/35 bg-destructive/5 p-3 text-xs text-destructive flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                  <span>{micError.message}</span>
                </div>
              )}

              {recording ? (
                <div className="rounded-xl border border-accent/50 bg-primary/5 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-destructive animate-pulse" aria-hidden />
                      <span className="text-xs font-medium">Recording page</span>
                    </div>
                    <span className="font-mono text-xs tabular-nums" data-testid="text-page-timer">
                      {formatTimer(elapsedMs)} <span className="text-muted-foreground">/ 3:00</span>
                    </span>
                  </div>

                  <div className="h-9 rounded-xl bg-background/80 border border-border/70 px-2.5 flex items-center justify-between gap-1">
                    {Array.from({ length: METER_BARS }, (_, i) => {
                      const barHeight = Math.max(14, Math.min(100, Math.round((0.14 + level * 0.9) * 100)));
                      const lit = level > i / (METER_BARS * 1.4);
                      return (
                        <div
                          key={i}
                          className={cn(
                            "flex-1 rounded-full transition-[height,background-color] duration-75",
                            lit ? "bg-accent" : "bg-primary/25",
                          )}
                          style={{ height: `${barHeight}%` }}
                        />
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => recorderRef.current?.stop()}
                    data-testid="button-page-stop"
                    className={cn(
                      "min-h-[44px] w-full px-4 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center justify-center gap-2",
                      FOCUS_RING,
                    )}
                  >
                    <Square className="h-4 w-4 fill-current" aria-hidden />
                    Stop
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {analysing && (
                    <div
                      role="status"
                      className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5 flex items-center gap-2.5 text-xs text-primary"
                      data-testid="status-page-analysing"
                    >
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
                      <span>
                        {progress && progress.total > 1
                          ? `Analysing segment ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
                          : "Analysing page recitation…"}
                      </span>
                    </div>
                  )}

                  {analysisError && !analysing && (
                    <div role="alert" className="rounded-xl border border-destructive/35 bg-destructive/5 p-3 space-y-2">
                      <p className="text-xs text-destructive">{analysisError}</p>
                      {lastRecording && (
                        <button
                          type="button"
                          onClick={() => void runPageAnalysis(lastRecording)}
                          className={cn(
                            "min-h-[44px] w-full px-3 rounded-xl border border-border bg-background text-xs font-medium inline-flex items-center justify-center gap-2",
                            FOCUS_RING,
                          )}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                          Retry
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={handleRecordTap}
                      disabled={analysing}
                      data-testid="button-page-record"
                      className={cn(
                        "min-h-[44px] w-full px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50",
                        FOCUS_RING,
                      )}
                    >
                      <Mic className="h-4 w-4" aria-hidden />
                      {lastRecording ? "Record page again" : "Record page"}
                    </button>

                    {lastRecording && (
                      <button
                        type="button"
                        onClick={togglePlayback}
                        data-testid="button-page-play-mine"
                        className={cn(
                          "min-h-[44px] w-full px-4 rounded-xl border border-border bg-secondary text-secondary-foreground text-sm font-medium inline-flex items-center justify-center gap-2",
                          FOCUS_RING,
                        )}
                      >
                        {playingMine ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        {playingMine ? "Pause" : "Play recording"}
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground leading-snug">
                    Your recording stays on this device and is uploaded only for pronunciation analysis.
                    It is not stored on the server.
                  </p>
                </div>
              )}
            </section>
          )}

          {/* Plain-English Waqf Signs Guide */}
          <section
            aria-labelledby="waqf-guide-heading"
            className="rounded-2xl border bg-card/90 p-4 space-y-2.5 shadow-xs"
          >
            <div>
              <h2 id="waqf-guide-heading" className="font-serif text-base text-primary">
                Waqf Signs Guide
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Always-visible reference while reciting
              </p>
            </div>
            <div className="space-y-2">
              {WAQF_LEGEND_ORDER.map((kind) => {
                const info = WAQF_SIGN_INFO[kind];
                return (
                  <div
                    key={kind}
                    className="rounded-xl border border-border/70 bg-background/75 p-2.5 flex items-start gap-2.5"
                  >
                    <span
                      dir="rtl"
                      className="h-8 w-8 shrink-0 rounded-lg bg-primary/10 text-primary font-quran text-lg grid place-items-center"
                    >
                      {info.displaySign}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground leading-tight">{info.label}</p>
                      <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                        {info.plainEnglish}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
