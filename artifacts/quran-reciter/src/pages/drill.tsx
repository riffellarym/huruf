import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import type {
  AnalyzeRecitationResult,
  VerseWord,
  WordAnalysis,
} from "@workspace/api-client-react";
import {
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  Mic,
  Square,
  ShieldCheck,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Info,
  RefreshCw,
} from "lucide-react";
import { HowToFixPanel } from "@/components/how-to-fix-panel";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import {
  startWavRecording,
  type ActiveRecorder,
  type MicErrorKind,
  type RecordingResult,
} from "@/lib/wav-recorder";
import { cn } from "@/lib/utils";
import { TajweedLegend, tajweedClass } from "@/components/tajweed-text";
import { categoriesIn, useTajweedColors } from "@/lib/tajweed";
import { logAnalysis } from "@/lib/mistake-log";

const CONSENT_STORAGE_KEY = "huruf_mic_agreed_v2";
const ANALYSIS_TIMEOUT_MS = 25_000;
const METER_BARS = 14;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export type DrillRule =
  | "qalqalah_end"
  | "qalqalah_middle"
  | "ghunnah"
  | "madd"
  | "tafkhim_tarqiq"
  | "noon_sakinah"
  | "meem_sakinah"
  | "lam_shamsiyyah"
  | "makharij"
  | "heavy_light";

export interface DrillConfig {
  id: string;
  rule: DrillRule;
  title_en: string;
  explanation_en: string;
  surah: number;
  surah_name_en: string;
  ayah_start: number;
  ayah_end: number;
  source: string;
  reviewed: boolean;
  /** Lesson this drill practises (id in data/lessons.json). */
  lesson?: string;
  target_classes?: string[];
  target_letters?: string;
  /** Mistake types that count against the target letters. */
  score?: string[];
}

interface TajweedSegment {
  text: string;
  tajweedClass: string | null;
  isTarget: boolean;
}

interface DrillWordItem extends VerseWord {
  segments: TajweedSegment[];
  targetMarkCount: number;
}

interface DrillVerseItem {
  verseKey: string;
  verseNumber: number;
  textUthmani: string;
  words: DrillWordItem[];
  targetMarkCount: number;
}

interface DrillDetailResponse {
  drill: DrillConfig;
  verses: DrillVerseItem[];
  totalTargetMarks: number;
  recitation: {
    reciterId: number;
    reciterName: string;
    audioUrl: string;
    timestampFromMs: number;
    timestampToMs: number;
  } | null;
}

const RULE_DISPLAY_NAME: Record<DrillRule, string> = {
  qalqalah_end: "Qalqalah",
  qalqalah_middle: "Qalqalah",
  ghunnah: "Ghunnah",
  madd: "Madd",
  tafkhim_tarqiq: "Heavy & light ra",
  noon_sakinah: "Noon sakinah & tanween",
  meem_sakinah: "Meem sakinah",
  lam_shamsiyyah: "Lam shamsiyyah",
  makharij: "Makharij",
  heavy_light: "Heavy & light letters",
};

function isTargetMistakeForRule(rule: DrillRule, mistakeType: string, score?: string[]): boolean {
  if (score) return score.includes(mistakeType);
  if (rule === "qalqalah_end" || rule === "qalqalah_middle") return mistakeType === "qalqalah";
  if (rule === "ghunnah") return mistakeType === "ghunnah";
  if (rule === "madd") return mistakeType === "madd";
  if (rule === "tafkhim_tarqiq") return mistakeType === "tafkhim" || mistakeType === "tarqiq";
  return false;
}

function formatTimer(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read audio"));
    reader.readAsDataURL(blob);
  });
}

async function fetchDrillDetail(id: string): Promise<DrillDetailResponse> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/drills/${encodeURIComponent(id)}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Could not load drill (${res.status})`);
  }
  return (await res.json()) as DrillDetailResponse;
}

export default function DrillPage() {
  const [, params] = useRoute("/drills/:id");
  const drillId = params?.id ?? "";

  const drillQ = useQuery({
    queryKey: ["drill-detail", drillId],
    queryFn: () => fetchDrillDetail(drillId),
    enabled: Boolean(drillId),
    retry: false,
  });

  const data = drillQ.data;
  const drill = data?.drill;

  // Flatten spoken words across all ayat in the drill with a 1-based global index
  const flatWords = useMemo(() => {
    const list: Array<{ globalPos: number; verseKey: string; word: DrillWordItem }> = [];
    for (const v of data?.verses ?? []) {
      for (const w of v.words) {
        if (w.charType === "word") {
          list.push({ globalPos: list.length + 1, verseKey: v.verseKey, word: w });
        }
      }
    }
    return list;
  }, [data]);

  const fullTextUthmani = useMemo(
    () => flatWords.map((fw) => fw.word.textUthmani).join(" "),
    [flatWords],
  );

  // Reference audio (Al-Husary at 0.75x and 1x)
  const refAudioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number>(0);
  const [speed, setSpeed] = useState<0.75 | 1>(1);
  const [colorsOn] = useTajweedColors();
  const [playingRef, setPlayingRef] = useState(false);

  // Consent & recording
  const [hasAgreed, setHasAgreed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CONSENT_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [showConsent, setShowConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [micError, setMicError] = useState<{ kind: MicErrorKind; message: string } | null>(null);
  const [lastRecording, setLastRecording] = useState<RecordingResult | null>(null);

  // Analysis
  const [analysing, setAnalysing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeRecitationResult | null>(null);

  // How-to-fix modal state
  const [fixTarget, setFixTarget] = useState<{
    verseKey: string;
    word: DrillWordItem;
    wordAnalysis: WordAnalysis;
  } | null>(null);

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recordSectionRef = useRef<HTMLDivElement | null>(null);

  const stopRefAudio = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (refAudioRef.current) {
      refAudioRef.current.pause();
    }
    setPlayingRef(false);
  }, []);

  useEffect(() => {
    if (refAudioRef.current) {
      refAudioRef.current.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      refAudioRef.current?.pause();
      recorderRef.current?.cancel();
      abortRef.current?.abort();
    };
  }, []);

  const playHusary = useCallback(
    async (rate: 0.75 | 1) => {
      const rec = data?.recitation;
      if (!rec) return;
      setSpeed(rate);
      cancelAnimationFrame(rafRef.current);

      let a = refAudioRef.current;
      if (!a || a.dataset.src !== rec.audioUrl) {
        a?.pause();
        a = new Audio(rec.audioUrl);
        a.dataset.src = rec.audioUrl;
        a.preload = "auto";
        refAudioRef.current = a;
      }

      a.currentTime = rec.timestampFromMs / 1000;
      a.playbackRate = rate;

      const tick = () => {
        const cur = refAudioRef.current;
        if (!cur || !data?.recitation) return;
        if (cur.currentTime * 1000 >= data.recitation.timestampToMs || cur.ended) {
          cur.pause();
          setPlayingRef(false);
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      try {
        await a.play();
        a.playbackRate = rate;
        setPlayingRef(true);
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        setPlayingRef(false);
      }
    },
    [data],
  );

  const runDrillAnalysis = useCallback(
    async (rec: RecordingResult) => {
      if (!drill || !fullTextUthmani) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setAnalysing(true);
      setAnalysisError(null);
      setAnalysis(null);

      const timeoutId = window.setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);

      try {
        const audioBase64 = await blobToBase64(rec.blob);
        const res = await fetch(`${import.meta.env.BASE_URL}api/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            verseKey: `${drill.surah}:${drill.ayah_start}`,
            textUthmani: fullTextUthmani,
            audioBase64,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error ?? `Analysis failed (${res.status})`);
        }
        const json = (await res.json()) as AnalyzeRecitationResult;
        logAnalysis(json, "drill");
        if (controller.signal.aborted) return;
        setAnalysis(json);
      } catch (err) {
        if (abortRef.current !== controller) return;
        const isTimeout = err instanceof DOMException && err.name === "AbortError";
        setAnalysisError(
          isTimeout
            ? "Analysis timed out. Your recording is saved — try again."
            : err instanceof Error
              ? err.message
              : "Could not complete analysis. Try again.",
        );
      } finally {
        clearTimeout(timeoutId);
        if (abortRef.current === controller) {
          setAnalysing(false);
        }
      }
    },
    [drill, fullTextUthmani],
  );

  const beginRecording = useCallback(async () => {
    stopRefAudio();
    abortRef.current?.abort();
    setMicError(null);
    setAnalysisError(null);
    setAnalysis(null);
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
          void runDrillAnalysis(rec);
        },
      },
      { maxDurationMs: 60_000, silenceDurationMs: 3_000 },
    );

    if (active) {
      recorderRef.current = active;
      setRecording(true);
    }
  }, [stopRefAudio, runDrillAnalysis]);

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

  // Map globalPos -> WordAnalysis
  const analysisByGlobalPos = useMemo(() => {
    const map = new Map<number, WordAnalysis>();
    for (const w of analysis?.words ?? []) {
      map.set(w.position, w);
    }
    return map;
  }, [analysis]);

  // Score ONLY on the highlighted target letters from the API's tajweed markup
  const drillScore = useMemo(() => {
    if (!analysis || !drill || !data) return null;
    const total = data.totalTargetMarks;
    let missedTargetMarks = 0;

    const targetRuleIssues: Array<{
      globalPos: number;
      verseKey: string;
      word: DrillWordItem;
      wordAnalysis: WordAnalysis;
      remark: string;
      mistakeType: string;
    }> = [];
    const otherIssues: Array<{
      globalPos: number;
      verseKey: string;
      word: DrillWordItem;
      wordAnalysis: WordAnalysis;
      remark: string;
    }> = [];

    for (const fw of flatWords) {
      const wa = analysisByGlobalPos.get(fw.globalPos);
      if (!wa) continue;

      const targetMistakes = wa.mistakes.filter((m) => isTargetMistakeForRule(drill.rule, m.type, drill.score));
      const nonTargetMistakes = wa.mistakes.filter((m) => !isTargetMistakeForRule(drill.rule, m.type, drill.score));

      if (fw.word.targetMarkCount > 0) {
        if (wa.status === "missed") {
          missedTargetMarks += fw.word.targetMarkCount;
          targetRuleIssues.push({
            globalPos: fw.globalPos,
            verseKey: fw.verseKey,
            word: fw.word,
            wordAnalysis: wa,
            remark: wa.mistakes[0]?.remark ?? "This word was not heard.",
            mistakeType: wa.mistakes[0]?.type ?? "missed",
          });
        } else if (targetMistakes.length > 0) {
          missedTargetMarks += Math.min(fw.word.targetMarkCount, targetMistakes.length);
          targetRuleIssues.push({
            globalPos: fw.globalPos,
            verseKey: fw.verseKey,
            word: fw.word,
            wordAnalysis: wa,
            remark: targetMistakes[0].remark,
            mistakeType: targetMistakes[0].type,
          });
        }
      } else if (targetMistakes.length > 0) {
        targetRuleIssues.push({
          globalPos: fw.globalPos,
          verseKey: fw.verseKey,
          word: fw.word,
          wordAnalysis: wa,
          remark: targetMistakes[0].remark,
          mistakeType: targetMistakes[0].type,
        });
      }

      if (nonTargetMistakes.length > 0 && wa.status !== "missed") {
        otherIssues.push({
          globalPos: fw.globalPos,
          verseKey: fw.verseKey,
          word: fw.word,
          wordAnalysis: wa,
          remark: nonTargetMistakes[0].remark,
        });
      }
    }

    const applied = Math.max(0, total - missedTargetMarks);
    return {
      total,
      applied,
      ruleLabel: RULE_DISPLAY_NAME[drill.rule],
      targetRuleIssues,
      otherIssues,
    };
  }, [analysis, drill, data, flatWords, analysisByGlobalPos]);

  // Build globalPos lookup by word id
  const globalPosByWordId = useMemo(() => {
    const map = new Map<number, { globalPos: number; verseKey: string }>();
    for (const fw of flatWords) {
      map.set(fw.word.id, { globalPos: fw.globalPos, verseKey: fw.verseKey });
    }
    return map;
  }, [flatWords]);

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-16 space-y-4">
        <div className="rise">
          <Link
            href="/drills"
            data-testid="link-back-drills"
            className={cn(
              "min-h-[44px] px-3.5 rounded-xl border border-border bg-card/85 text-sm font-medium text-foreground inline-flex items-center gap-2 hover:bg-secondary transition-colors",
              FOCUS_RING,
            )}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            All drills
          </Link>
        </div>
        {drillQ.isLoading ? (
          <div className="rounded-3xl border bg-card/85 p-6 space-y-4 animate-pulse">
            <div className="h-6 w-2/3 rounded bg-muted" />
            <div className="h-16 rounded bg-muted" />
            <div className="h-40 rounded-2xl bg-primary/20" />
          </div>
        ) : drillQ.isError || !data || !drill ? (
          <div className="rounded-2xl border bg-card/90 p-6 text-center space-y-3">
            <p className="text-sm text-destructive">
              {drillQ.error instanceof Error ? drillQ.error.message : "Drill could not be loaded."}
            </p>
            <button
              type="button"
              onClick={() => drillQ.refetch()}
              className={cn(
                "min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm inline-flex items-center gap-2",
                FOCUS_RING,
              )}
            >
              <RefreshCw className="h-4 w-4" />
              Try again
            </button>
          </div>
        ) : (
          <>
            {/* Drill header & rule explanation */}
            <section className="rise rounded-2xl border bg-card/90 p-5 space-y-3" data-testid="card-drill-info">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] px-2.5 py-1 rounded-full bg-primary/10 text-primary">
                  {drill.surah_name_en} · {drill.surah}:{drill.ayah_start}–{drill.ayah_end}
                </span>
                {!drill.reviewed && (
                  <span
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-900 border border-amber-500/30"
                    data-testid="badge-not-reviewed"
                  >
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    Not yet reviewed by a teacher
                  </span>
                )}
              </div>

              <h2 className="font-serif text-xl text-primary leading-snug" data-testid="text-drill-title">
                {drill.title_en}
              </h2>

              <p className="text-sm text-foreground/90 leading-relaxed" data-testid="text-drill-explanation">
                {drill.explanation_en}
              </p>

              <p className="text-xs text-muted-foreground">
                Target rule highlights: <strong className="text-foreground">{data.totalTargetMarks}</strong> marked by Quran Foundation tajweed data.
              </p>
            </section>

            {/* Ayat with ONLY target letters highlighted */}
            <section
              className="rise relative rounded-[28px] quran-card text-primary-foreground overflow-hidden shadow-[0_24px_50px_-28px_hsl(220_55%_10%/0.75)]"
              data-testid="section-drill-ayat"
            >
              <div className="absolute inset-2 rounded-[22px] border border-accent/40 pointer-events-none" />
              <div className="relative px-5 sm:px-7 pt-6 pb-7 space-y-4">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.2em] text-primary-foreground/65">
                  <span>
                    {drill.surah_name_en} · {drill.surah}:{drill.ayah_start}–{drill.ayah_end}
                  </span>
                  <span>Target letters highlighted</span>
                </div>

                <div dir="rtl" lang="ar" className="mushaf-page space-y-3 px-3 py-3 sm:px-4" data-testid="drill-verses-text">
                  {data.verses.map((v) => (
                    <div
                      key={v.verseKey}
                      className="flex flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-black/10 pb-3 last:border-b-0 last:pb-0"
                    >
                      {v.words.map((w) => {
                        if (w.charType === "end") {
                          return (
                            <span
                              key={w.id}
                              className="inline-grid place-items-center mx-0.5 h-9 min-w-9 px-1 rounded-full border border-accent/70 text-[hsl(30_70%_38%)] font-quran text-[18px]"
                            >
                              {w.textUthmani}
                            </span>
                          );
                        }

                        const meta = globalPosByWordId.get(w.id);
                        const wa = meta ? analysisByGlobalPos.get(meta.globalPos) : undefined;
                        const hasTargetMissed =
                          wa &&
                          (wa.status === "missed" ||
                            wa.mistakes.some((m) => isTargetMistakeForRule(drill.rule, m.type, drill.score)));
                        const hasAnyIssue = wa && wa.status !== "correct";
                        const canOpenFix = Boolean(hasAnyIssue && meta);

                        return (
                          <button
                            key={w.id}
                            type="button"
                            disabled={!canOpenFix && !w.audioUrl}
                            onClick={() => {
                              if (canOpenFix && wa && meta) {
                                setFixTarget({ verseKey: meta.verseKey, word: w, wordAnalysis: wa });
                              } else if (w.audioUrl) {
                                const a = new Audio(w.audioUrl);
                                a.playbackRate = speed;
                                a.play().catch(() => {});
                              }
                            }}
                            data-testid={`drill-word-${w.id}`}
                            className={cn(
                              "min-h-[44px] px-1.5 py-0.5 rounded-xl font-quran text-[32px] sm:text-[36px] leading-[1.9] inline-flex items-baseline transition-colors",
                              hasTargetMissed
                                ? "bg-amber-400/25 ring-1 ring-amber-500/70"
                                : wa && wa.status === "correct" && w.targetMarkCount > 0
                                  ? "bg-emerald-500/15 ring-1 ring-emerald-600/50"
                                  : wa && (wa.status === "wrong" || wa.status === "missed")
                                    ? "bg-rose-500/20 ring-1 ring-rose-500/70"
                                    : "hover:bg-black/5",
                              FOCUS_RING,
                            )}
                          >
                            {w.segments.map((seg, idx) => (
                              <span
                                key={idx}
                                className={cn(
                                  !seg.isTarget && colorsOn && tajweedClass(seg.tajweedClass),
                                  seg.isTarget &&
                                    (hasTargetMissed
                                      ? "text-rose-700 underline decoration-rose-500 decoration-2 underline-offset-8"
                                      : wa && wa.status === "correct"
                                        ? "text-emerald-700 underline decoration-emerald-600 decoration-2 underline-offset-8"
                                        : cn(
                                            colorsOn && tajweedClass(seg.tajweedClass)
                                              ? tajweedClass(seg.tajweedClass)
                                              : "text-[hsl(30_70%_38%)]",
                                            "underline decoration-accent decoration-[3px] underline-offset-8",
                                          )),
                                )}
                              >
                                {seg.text}
                              </span>
                            ))}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <TajweedLegend
                  present={categoriesIn(data.verses.flatMap((v) => v.words))}
                  className="pt-1 text-primary-foreground/85"
                />
              </div>
            </section>

            {/* Listen to Al-Husary at 0.75x and 1x */}
            {data.recitation && (
              <section className="rise rounded-2xl border bg-card/90 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                    Listen first
                  </p>
                  <p className="text-sm font-medium text-foreground truncate">
                    {data.recitation.reciterName}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {playingRef ? (
                    <button
                      type="button"
                      onClick={stopRefAudio}
                      data-testid="button-drill-pause-husary"
                      className={cn(
                        "min-h-[44px] px-4 rounded-xl bg-foreground text-background text-sm font-medium inline-flex items-center gap-2",
                        FOCUS_RING,
                      )}
                    >
                      <Pause className="h-4 w-4" aria-hidden />
                      Pause
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void playHusary(0.75)}
                        data-testid="button-drill-play-075x"
                        className={cn(
                          "min-h-[44px] px-4 rounded-xl border border-border bg-secondary text-secondary-foreground text-sm font-medium inline-flex items-center gap-2",
                          FOCUS_RING,
                        )}
                      >
                        <Play className="h-4 w-4" aria-hidden />
                        0.75x
                      </button>
                      <button
                        type="button"
                        onClick={() => void playHusary(1)}
                        data-testid="button-drill-play-1x"
                        className={cn(
                          "min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2",
                          FOCUS_RING,
                        )}
                      >
                        <Play className="h-4 w-4" aria-hidden />
                        1x
                      </button>
                    </>
                  )}
                </div>
              </section>
            )}

            {/* Record & analyse */}
            <section
              ref={recordSectionRef}
              className="rise rounded-2xl border bg-card/90 p-5 space-y-4"
              data-testid="section-drill-recite"
            >
              <div>
                <h3 className="font-serif text-lg text-primary">Your turn</h3>
                <p className="text-xs text-muted-foreground">
                  Recite the ayat above to check your {RULE_DISPLAY_NAME[drill.rule].toLowerCase()}.
                </p>
              </div>

              {showConsent && !hasAgreed && !recording && (
                <div className="rounded-xl border border-accent/40 bg-secondary/60 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" aria-hidden />
                    <p className="text-sm leading-relaxed text-foreground">
                      Your recording stays on this device and is uploaded only for pronunciation analysis.
                      It is not stored on the server.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleAgreeAndRecord}
                      className={cn(
                        "min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2",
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
                        "min-h-[44px] px-4 rounded-xl border border-border bg-background/70 text-sm text-muted-foreground",
                        FOCUS_RING,
                      )}
                    >
                      Not now
                    </button>
                  </div>
                </div>
              )}

              {micError && !recording && (
                <div role="alert" className="rounded-xl border border-destructive/35 bg-destructive/5 p-3.5 text-sm text-destructive flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                  <span>{micError.message}</span>
                </div>
              )}

              {recording ? (
                <div className="rounded-xl border border-accent/50 bg-primary/5 p-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-destructive animate-pulse" aria-hidden />
                      <span className="text-sm font-medium">Recording</span>
                    </div>
                    <span className="font-mono text-sm tabular-nums">
                      {formatTimer(elapsedMs)} <span className="text-muted-foreground">/ 1:00</span>
                    </span>
                  </div>
                  <div className="h-11 rounded-xl bg-background/80 border border-border/70 px-3 flex items-center justify-between gap-1.5">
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
                    data-testid="button-drill-stop"
                    className={cn(
                      "min-h-[44px] w-full px-5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center justify-center gap-2",
                      FOCUS_RING,
                    )}
                  >
                    <Square className="h-4 w-4 fill-current" aria-hidden />
                    Stop
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {analysing && (
                    <div
                      role="status"
                      className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 flex items-center gap-3 text-sm text-primary"
                    >
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
                      <span>Analysing…</span>
                    </div>
                  )}

                  {analysisError && !analysing && (
                    <div role="alert" className="rounded-xl border border-destructive/35 bg-destructive/5 p-3.5 space-y-2.5">
                      <p className="text-sm text-destructive">{analysisError}</p>
                      {lastRecording && (
                        <button
                          type="button"
                          onClick={() => void runDrillAnalysis(lastRecording)}
                          className={cn(
                            "min-h-[44px] px-4 rounded-xl border border-border bg-background text-xs font-medium inline-flex items-center gap-2",
                            FOCUS_RING,
                          )}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                          Retry
                        </button>
                      )}
                    </div>
                  )}

                  {/* Target-rule score & results first */}
                  {drillScore && !analysing && (
                    <div
                      className="rounded-xl border border-border bg-background/80 p-4 space-y-3"
                      data-testid="panel-drill-score"
                    >
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2
                          className={cn(
                            "h-5 w-5 shrink-0",
                            drillScore.applied === drillScore.total
                              ? "text-emerald-700"
                              : "text-amber-700",
                          )}
                          aria-hidden
                        />
                        <p className="text-base font-semibold text-foreground" data-testid="text-drill-score">
                          {drillScore.ruleLabel} applied {drillScore.applied} of {drillScore.total} times
                        </p>
                      </div>

                      {drillScore.targetRuleIssues.length > 0 ? (
                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground">
                            Tap a missed {drillScore.ruleLabel.toLowerCase()} word to open “How to fix it”:
                          </p>
                          <div className="space-y-1.5">
                            {drillScore.targetRuleIssues.map((item) => (
                              <div key={item.globalPos} className="space-y-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setFixTarget({
                                    verseKey: item.verseKey,
                                    word: item.word,
                                    wordAnalysis: item.wordAnalysis,
                                  })
                                }
                                data-testid={`button-drill-fix-${item.word.id}`}
                                className={cn(
                                  "w-full min-h-[44px] rounded-xl border border-amber-500/45 bg-amber-500/10 px-3.5 py-2 text-left flex items-center justify-between gap-3 hover:bg-amber-500/15 transition-colors",
                                  FOCUS_RING,
                                )}
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-amber-950">{item.remark}</p>
                                  <p className="text-[11px] text-amber-900/75">{item.verseKey}</p>
                                </div>
                                <span dir="rtl" className="font-quran text-2xl text-primary shrink-0">
                                  {item.word.textUthmani}
                                </span>
                              </button>
                              <ReportAiFeedback
                                className="text-amber-950 ml-1"
                                verseKey={item.verseKey}
                                wordPosition={item.word.position}
                                word={item.word.textUthmani}
                                mistakeType={item.mistakeType}
                                remark={item.remark}
                              />
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-emerald-800 font-medium">
                          Every highlighted {drillScore.ruleLabel.toLowerCase()} letter sounded right.
                        </p>
                      )}

                      {drillScore.otherIssues.length > 0 && (
                        <div className="border-t border-border/60 pt-2.5 space-y-1.5">
                          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                            Other notes
                          </p>
                          <div className="flex flex-wrap gap-2" dir="rtl">
                            {drillScore.otherIssues.map((item) => (
                              <button
                                key={item.globalPos}
                                type="button"
                                onClick={() =>
                                  setFixTarget({
                                    verseKey: item.verseKey,
                                    word: item.word,
                                    wordAnalysis: item.wordAnalysis,
                                  })
                                }
                                className={cn(
                                  "min-h-[44px] px-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-950 inline-flex items-center gap-2 text-xs",
                                  FOCUS_RING,
                                )}
                              >
                                <span className="font-quran text-xl">{item.word.textUthmani}</span>
                                <span dir="ltr">{item.wordAnalysis.mistakes[0]?.type ?? "Check"}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-[11px] text-muted-foreground border-t border-border/60 pt-2">
                        AI practice feedback. It can be wrong and does not replace a teacher.
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleRecordTap}
                    disabled={analysing}
                    data-testid="button-drill-record"
                    className={cn(
                      "min-h-[44px] w-full px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50",
                      FOCUS_RING,
                    )}
                  >
                    <Mic className="h-4 w-4" aria-hidden />
                    {lastRecording ? "Record drill again" : "Record drill"}
                  </button>

                  <p className="text-xs text-muted-foreground">
                    Your recording stays on this device and is uploaded only for pronunciation analysis.
                    It is not stored on the server.
                  </p>
                </div>
              )}
            </section>
          </>
        )}

        <footer className="pt-2 pb-2 text-center text-xs text-muted-foreground">
          Quran text and audio: Quran Foundation
        </footer>
      </main>

      {/* Reuse existing How to fix it panel when tapping any missed/flagged word */}
      {fixTarget && (
        <HowToFixPanel
          verseKey={fixTarget.verseKey}
          word={fixTarget.word}
          wordAnalysis={fixTarget.wordAnalysis}
          ayahRecording={lastRecording?.blob ?? null}
          onClose={() => setFixTarget(null)}
          onStopAllAudio={stopRefAudio}
          onReciteAyahAgain={() => {
            recordSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
        />
      )}
    </div>
  );
}
