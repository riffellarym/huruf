import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { AnalyzeRecitationResult } from "@workspace/api-client-react";
import {
  Mic,
  Square,
  Play,
  Pause,
  RotateCcw,
  ArrowLeftRight,
  Volume2,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import {
  startWavRecording,
  type ActiveRecorder,
  type MicErrorKind,
  type RecordingResult,
} from "@/lib/wav-recorder";
import {
  getSavedRecording,
  saveRecording,
  type SavedRecording,
} from "@/lib/recording-store";
import { cn } from "@/lib/utils";
import { logAnalysis } from "@/lib/mistake-log";
import { TeacherReviewPanel } from "@/components/teacher-review-panel";
import { toMushaf } from "@/lib/mushaf";
import { analysisHeaders, analysisOptions } from "@/lib/analysis-model";

const CONSENT_STORAGE_KEY = "huruf_mic_agreed_v2";
const METER_BARS = 14;
const ANALYSIS_TIMEOUT_MS = 45_000; // allows for the analysis Space waking up

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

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

export interface ReciteSectionProps {
  verseKey: string;
  textUthmani: string;
  hasReferenceAudio: boolean;
  referencePlaying: boolean;
  analysis: AnalyzeRecitationResult | null;
  onAnalysisChange: (result: AnalyzeRecitationResult | null) => void;
  onSelectFlaggedWord: (position: number) => void;
  onStopAllAudio: () => void;
  onPlayReference: (fromStart: boolean, onComplete?: () => void) => void;
  onPauseReference: () => void;
  /** The saved recording (for "My pronunciation" in How to fix it), or null. */
  onRecordingChange?: (blob: Blob | null) => void;
  /** Shown at the right of the sticky record dock (e.g. the Auto-next switch). */
  dockAccessory?: ReactNode;
  /** Shown above the dock's controls when not recording (e.g. the auto-next countdown). */
  dockNotice?: ReactNode;
  /** Corrections one at a time: which flagged words are still hidden, and how to show more. */
  disclosure?: {
    stepMode: boolean;
    hidden: Set<number>;
    revealed: number;
    total: number;
    onNext: () => void;
    onAll: () => void;
    onStepModeChange: (on: boolean) => void;
  };
}

export function ReciteSection({
  verseKey,
  textUthmani,
  hasReferenceAudio,
  referencePlaying,
  analysis,
  onAnalysisChange,
  onRecordingChange,
  onSelectFlaggedWord,
  onStopAllAudio,
  onPlayReference,
  onPauseReference,
  dockAccessory,
  dockNotice,
  disclosure,
}: ReciteSectionProps) {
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
  const [stopNote, setStopNote] = useState<string | null>(null);
  const [micError, setMicError] = useState<{ kind: MicErrorKind; message: string } | null>(null);

  const [saved, setSaved] = useState<SavedRecording | null>(null);
  const [loadingSaved, setLoadingSaved] = useState(true);

  const [myPlaying, setMyPlaying] = useState(false);
  const [comparePhase, setComparePhase] = useState<"idle" | "husary" | "learner">("idle");

  const [analysing, setAnalysing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const myAudioRef = useRef<HTMLAudioElement | null>(null);
  const myAudioUrlRef = useRef<string | null>(null);
  const comparePhaseRef = useRef(comparePhase);
  comparePhaseRef.current = comparePhase;
  const analyzeAbortRef = useRef<AbortController | null>(null);

  const stopMyAudio = useCallback(() => {
    if (myAudioRef.current) {
      myAudioRef.current.pause();
      myAudioRef.current.onended = null;
      myAudioRef.current.onerror = null;
      myAudioRef.current = null;
    }
    setMyPlaying(false);
  }, []);

  const stopCompare = useCallback(() => {
    setComparePhase("idle");
    stopMyAudio();
    onPauseReference();
  }, [stopMyAudio, onPauseReference]);

  const runAnalysis = useCallback(
    async (record: SavedRecording) => {
      if (!textUthmani) return;
      analyzeAbortRef.current?.abort();
      const controller = new AbortController();
      analyzeAbortRef.current = controller;

      setAnalysing(true);
      setAnalysisError(null);
      onAnalysisChange(null);

      const timeoutId = window.setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);

      try {
        const audioBase64 = await blobToBase64(record.blob);
        const res = await fetch(`${import.meta.env.BASE_URL}api/analyze`, {
          method: "POST",
          headers: analysisHeaders(),
          body: JSON.stringify({
            verseKey: record.verseKey,
            textUthmani,
            audioBase64,
            ...analysisOptions(),
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error ?? `Analysis failed (${res.status})`);
        }

        const data = (await res.json()) as AnalyzeRecitationResult;
        if (controller.signal.aborted) return;
        logAnalysis(data, "ayah");
        onAnalysisChange(data);
      } catch (err) {
        if (analyzeAbortRef.current !== controller) return;
        const isTimeout = err instanceof DOMException && err.name === "AbortError";
        setAnalysisError(
          isTimeout
            ? "Analysis took longer than 45 seconds. Your recording is saved — try again."
            : err instanceof Error
              ? err.message
              : "Pronunciation analysis could not complete. Your recording is saved.",
        );
      } finally {
        clearTimeout(timeoutId);
        if (analyzeAbortRef.current === controller) {
          setAnalysing(false);
        }
      }
    },
    [textUthmani, onAnalysisChange],
  );

  useEffect(() => {
    onRecordingChange?.(saved?.blob ?? null);
  }, [saved, onRecordingChange]);

  // Revoke previous object URL when saved recording changes
  useEffect(() => {
    if (myAudioUrlRef.current) {
      URL.revokeObjectURL(myAudioUrlRef.current);
      myAudioUrlRef.current = null;
    }
    if (saved?.blob) {
      myAudioUrlRef.current = URL.createObjectURL(saved.blob);
    }
    return () => {
      if (myAudioUrlRef.current) {
        URL.revokeObjectURL(myAudioUrlRef.current);
        myAudioUrlRef.current = null;
      }
    };
  }, [saved]);

  // Load persisted recording for the active ayah and reset transient state
  useEffect(() => {
    let cancelled = false;
    recorderRef.current?.cancel();
    recorderRef.current = null;
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    stopMyAudio();
    setRecording(false);
    setElapsedMs(0);
    setLevel(0);
    setStopNote(null);
    setMicError(null);
    setComparePhase("idle");
    setAnalysing(false);
    setAnalysisError(null);
    onAnalysisChange(null);
    setLoadingSaved(true);

    getSavedRecording(verseKey).then((rec) => {
      if (cancelled) return;
      setSaved(rec);
      setLoadingSaved(false);
    });

    return () => {
      cancelled = true;
    };
  }, [verseKey, stopMyAudio, onAnalysisChange]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      analyzeAbortRef.current?.abort();
      if (myAudioRef.current) {
        myAudioRef.current.pause();
        myAudioRef.current = null;
      }
    };
  }, []);

  const beginRecording = useCallback(async () => {
    onStopAllAudio();
    stopMyAudio();
    analyzeAbortRef.current?.abort();
    setComparePhase("idle");
    setMicError(null);
    setStopNote(null);
    setAnalysisError(null);
    onAnalysisChange(null);
    setElapsedMs(0);
    setLevel(0);

    const active = await startWavRecording({
      onLevel: (lvl) => setLevel(lvl),
      onElapsed: (ms) => setElapsedMs(ms),
      onError: (kind, message) => {
        recorderRef.current = null;
        setRecording(false);
        setMicError({ kind, message });
      },
      onStop: (result: RecordingResult) => {
        recorderRef.current = null;
        setRecording(false);
        setElapsedMs(result.durationMs);
        if (result.stopReason === "silence") {
          setStopNote("Stopped automatically after 3 seconds of silence.");
        } else if (result.stopReason === "max_duration") {
          setStopNote("Stopped at the 60-second limit.");
        }
        const record: SavedRecording = {
          verseKey,
          blob: result.blob,
          durationMs: result.durationMs,
          createdAt: Date.now(),
        };
        setSaved(record);
        saveRecording(record);
        void runAnalysis(record);
      },
    });

    if (active) {
      recorderRef.current = active;
      setRecording(true);
    }
  }, [onStopAllAudio, stopMyAudio, onAnalysisChange, verseKey, runAnalysis]);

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
      // Ignore storage quota errors
    }
    setHasAgreed(true);
    setShowConsent(false);
    void beginRecording();
  };

  const handleStopRecording = () => {
    recorderRef.current?.stop();
  };

  const playLearnerAudio = useCallback(
    (onEnded?: () => void) => {
      const url = myAudioUrlRef.current;
      if (!url) return;
      onStopAllAudio();
      stopMyAudio();

      const audio = new Audio(url);
      audio.preload = "auto";
      myAudioRef.current = audio;
      setMyPlaying(true);

      const finish = () => {
        if (myAudioRef.current === audio) {
          myAudioRef.current = null;
          setMyPlaying(false);
          onEnded?.();
        }
      };

      audio.onended = finish;
      audio.onerror = finish;
      audio.play().catch(finish);
    },
    [onStopAllAudio, stopMyAudio],
  );

  const handleToggleMyRecitation = () => {
    if (comparePhase !== "idle") {
      stopCompare();
      return;
    }
    if (myPlaying) {
      stopMyAudio();
    } else {
      playLearnerAudio();
    }
  };

  const handlePlayHusary = () => {
    if (comparePhase !== "idle") {
      setComparePhase("idle");
    }
    stopMyAudio();
    if (referencePlaying) {
      onPauseReference();
    } else {
      onPlayReference(true);
    }
  };

  const handleCompare = () => {
    if (comparePhase !== "idle") {
      stopCompare();
      return;
    }
    if (!saved || !hasReferenceAudio) return;

    stopMyAudio();
    setComparePhase("husary");
    onPlayReference(true, () => {
      if (comparePhaseRef.current !== "husary") return;
      setComparePhase("learner");
      playLearnerAudio(() => {
        setComparePhase("idle");
      });
    });
  };

  const counts = analysis?.words.reduce(
    (acc, w) => {
      if (w.status === "correct") acc.correct += 1;
      else if (w.status === "minor") acc.minor += 1;
      else acc.wrong += 1;
      return acc;
    },
    { correct: 0, minor: 0, wrong: 0 },
  );

  const flaggedWords = analysis?.words.filter((w) => w.status !== "correct" && !disclosure?.hidden.has(w.position)) ?? [];
  const stillHidden = disclosure?.hidden.size ?? 0;

  const scrollToMicHelp = () =>
    document.querySelector('[data-testid="panel-mic-error"]')?.scrollIntoView({ behavior: "smooth", block: "center" });

  const allCorrect = Boolean(analysis && analysis.status === "ok" && counts && counts.minor === 0 && counts.wrong === 0);

  const dock = (
    <div
      className="fixed bottom-0 inset-x-0 lg:left-64 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))]"
      data-testid="dock-record"
    >
      <div className="max-w-2xl mx-auto rounded-3xl border bg-card/95 backdrop-blur shadow-[0_-10px_40px_-20px_hsl(164_40%_20%/0.45)] p-3 space-y-2.5">
        {showConsent && !hasAgreed && !recording && (
          <div
            role="region"
            aria-label="Recording privacy notice"
            className="rounded-2xl border border-accent/40 bg-secondary/60 p-3 space-y-2.5"
            data-testid="panel-mic-consent"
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
                data-testid="button-agree-record"
                className={cn(
                  "min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
                  FOCUS_RING,
                )}
              >
                <Mic className="h-4 w-4" aria-hidden />
                Agree and record
              </button>
              <button
                type="button"
                onClick={() => setShowConsent(false)}
                data-testid="button-cancel-consent"
                className={cn(
                  "min-h-[44px] px-4 rounded-xl border border-border bg-background/70 text-sm text-muted-foreground inline-flex items-center justify-center",
                  FOCUS_RING,
                )}
              >
                Not now
              </button>
            </div>
          </div>
        )}

        {micError && !recording && (
          <div role="alert" className="flex items-center gap-2 text-xs text-destructive" data-testid="dock-mic-error">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            <span className="flex-1 min-w-0">{micError.message}</span>
            <button type="button" onClick={scrollToMicHelp} className={cn("min-h-[36px] px-2 rounded-lg underline underline-offset-2", FOCUS_RING)}>
              How to fix
            </button>
          </div>
        )}

        {!recording && dockNotice}

        <div className="flex items-center gap-3">
          {recording ? (
            <button
              type="button"
              onClick={handleStopRecording}
              data-testid="button-stop-recording"
              aria-label="Stop recording"
              className={cn(
                "h-14 w-14 shrink-0 grid place-items-center rounded-full bg-destructive text-destructive-foreground active:scale-95 transition-transform",
                FOCUS_RING,
              )}
            >
              <Square className="h-5 w-5 fill-current" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRecordTap}
              disabled={loadingSaved}
              data-testid="button-record"
              aria-label={saved ? "Record again" : "Record"}
              className={cn(
                "h-14 w-14 shrink-0 grid place-items-center rounded-full bg-primary text-primary-foreground shadow-md active:scale-95 transition-transform disabled:opacity-50",
                FOCUS_RING,
              )}
            >
              {saved ? <RotateCcw className="h-5 w-5" aria-hidden /> : <Mic className="h-6 w-6" aria-hidden />}
            </button>
          )}

          <div className="flex-1 min-w-0" aria-live="polite">
            {recording ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-destructive animate-pulse" aria-hidden />
                    Recording
                  </span>
                  <span className="font-mono text-xs tabular-nums whitespace-nowrap" data-testid="text-recording-timer">
                    {formatTimer(elapsedMs)} <span className="text-muted-foreground">/ 1:00</span>
                  </span>
                </div>
                <div
                  role="meter"
                  aria-label="Microphone input level"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(level * 100)}
                  className="h-6 flex items-center gap-1"
                  data-testid="meter-mic-level"
                >
                  {Array.from({ length: METER_BARS }, (_, i) => {
                    const centerWeight = 1 - Math.abs(i - (METER_BARS - 1) / 2) / ((METER_BARS + 1) / 2);
                    const barHeight = Math.max(18, Math.min(100, Math.round((0.18 + level * (0.45 + centerWeight * 0.75)) * 100)));
                    const lit = level > i / (METER_BARS * 1.4);
                    return (
                      <div
                        key={i}
                        className={cn("flex-1 rounded-full transition-[height,background-color] duration-75", lit ? "bg-accent" : "bg-primary/25")}
                        style={{ height: `${barHeight}%` }}
                      />
                    );
                  })}
                </div>
              </div>
            ) : analysing ? (
              <p className="text-sm text-primary flex items-center gap-2" data-testid="dock-status">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
                Analysing…
              </p>
            ) : analysis && analysis.status === "ok" && counts ? (
              <p className="text-sm leading-tight" data-testid="dock-status">
                {allCorrect ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                    All correct
                  </span>
                ) : (
                  <span className="font-medium">
                    {stillHidden > 0
                      ? `${counts.correct} of ${analysis.words.length} right · ${disclosure!.total} to work on`
                      : [counts.wrong > 0 && `${counts.wrong} to check`, counts.minor > 0 && `${counts.minor} tajweed`].filter(Boolean).join(" · ")}
                  </span>
                )}
                <span className="block text-xs text-muted-foreground">Tap the mic to record again</span>
              </p>
            ) : (
              <p className="text-sm leading-tight" data-testid="dock-status">
                <span className="font-medium">{saved ? "Record again" : "Record yourself"}</span>
                <span className="block text-xs text-muted-foreground truncate">
                  {saved ? `Saved · ${formatTimer(saved.durationMs)}` : `Ayah ${verseKey}`}
                </span>
              </p>
            )}
          </div>

          {dockAccessory}
        </div>
      </div>
    </div>
  );

  return (
    <section
      aria-labelledby="recite-heading"
      className="rise rounded-2xl border bg-card/85 p-5 space-y-4"
      style={{ animationDelay: ".2s" }}
      data-testid="section-recite"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 id="recite-heading" className="font-serif text-lg tracking-wide text-primary">
            Recite
          </h2>
          <p className="text-xs text-muted-foreground">
            Practice aloud and compare with Al-Husary
          </p>
        </div>
        {saved && !recording && (
          <span
            className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground tabular-nums"
            data-testid="text-saved-duration"
          >
            Saved · {formatTimer(saved.durationMs)}
          </span>
        )}
      </div>

      {/* Microphone blocked or unsupported help */}
      {micError && !recording && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/35 bg-destructive/5 p-4 space-y-2.5 text-sm"
          data-testid="panel-mic-error"
        >
          <div className="flex items-start gap-2.5 text-destructive font-medium">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden />
            <span>{micError.message}</span>
          </div>
          {micError.kind === "blocked" ? (
            <div className="text-xs text-muted-foreground space-y-1.5 leading-relaxed pl-7">
              <p>
                <strong className="text-foreground">Safari (iPhone/iPad):</strong> Tap the{" "}
                <span className="font-medium text-foreground">aA</span> or page icon in the address
                bar, choose <span className="font-medium text-foreground">Website Settings</span>,
                and set <span className="font-medium text-foreground">Microphone</span> to Allow
                (or check Settings &rarr; Safari &rarr; Microphone).
              </p>
              <p>
                <strong className="text-foreground">Chrome:</strong> Tap the tune or lock icon next
                to the address bar, open{" "}
                <span className="font-medium text-foreground">Permissions</span>, and allow{" "}
                <span className="font-medium text-foreground">Microphone</span>, then reload.
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground leading-relaxed pl-7">
              Use Safari or Chrome over HTTPS with a working microphone connected to record your
              recitation.
            </p>
          )}
          <div className="pl-7 pt-1">
            <button
              type="button"
              onClick={handleRecordTap}
              data-testid="button-retry-mic"
              className={cn(
                "min-h-[44px] px-4 rounded-xl border border-border bg-background text-xs font-medium text-foreground inline-flex items-center gap-2",
                FOCUS_RING,
              )}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Live recording controls are in the sticky dock */}
      {recording ? (
        <p className="text-sm text-muted-foreground flex items-center gap-2" data-testid="text-recording-inline">
          <span className="h-2 w-2 rounded-full bg-destructive animate-pulse" aria-hidden />
          Recording. Tap Stop at the bottom, or pause for 3 seconds.
        </p>
      ) : saved ? (
        /* Post-recording playback, analysis & comparison controls */
        <div className="space-y-3" data-testid="panel-post-recording">
          {stopNote && <p className="text-xs text-muted-foreground">{stopNote}</p>}

          {/* Analysis loading / error / summary */}
          {analysing && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 flex items-center gap-3 text-sm text-primary"
              data-testid="status-analysing"
            >
              <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
              <span>Analysing…</span>
            </div>
          )}

          {analysisError && !analysing && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/35 bg-destructive/5 p-3.5 space-y-2.5"
              data-testid="panel-analysis-error"
            >
              <div className="flex items-start gap-2.5 text-sm text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                <span>{analysisError}</span>
              </div>
              <button
                type="button"
                onClick={() => void runAnalysis(saved)}
                data-testid="button-retry-analysis"
                className={cn(
                  "min-h-[44px] px-4 rounded-xl border border-border bg-background text-xs font-medium text-foreground inline-flex items-center gap-2",
                  FOCUS_RING,
                )}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                Retry
              </button>
            </div>
          )}

          {analysis && analysis.status === "ok" && counts && !analysing && (
            <div
              className="rounded-xl border border-border bg-background/70 p-3.5 space-y-3"
              data-testid="panel-analysis-summary"
            >
              {disclosure && disclosure.total > 0 && (
                <div className="space-y-2" data-testid="panel-disclosure">
                  <p className="text-sm">
                    <strong className="font-medium text-emerald-800">
                      {counts.correct} of {analysis.words.length} words right.
                    </strong>{" "}
                    {stillHidden > 0
                      ? disclosure.revealed === 0
                        ? `There ${disclosure.total === 1 ? "is 1 thing" : `are ${disclosure.total} things`} to work on. Let's take them one at a time.`
                        : `Correction ${disclosure.revealed} of ${disclosure.total}: it's highlighted above.`
                      : disclosure.stepMode
                        ? "That's everything. Record again when you're ready."
                        : null}
                  </p>
                  {stillHidden > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={disclosure.onNext}
                        className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium", FOCUS_RING)}
                        data-testid="button-next-correction"
                      >
                        {disclosure.revealed === 0 ? "Show the first one" : `Show the next one (${disclosure.revealed + 1} of ${disclosure.total})`}
                      </button>
                      <button type="button" onClick={disclosure.onAll} className={cn("min-h-[44px] px-3 rounded-xl text-sm text-muted-foreground underline underline-offset-2", FOCUS_RING)} data-testid="button-all-corrections">
                        Show all
                      </button>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={disclosure.stepMode}
                      onChange={(e) => disclosure.onStepModeChange(e.target.checked)}
                      className="accent-[hsl(var(--primary))]"
                      data-testid="toggle-step-corrections"
                    />
                    Show corrections one at a time
                  </label>
                </div>
              )}

              <div className={cn("flex flex-wrap items-center gap-2 text-xs font-medium", stillHidden > 0 && "hidden")}>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600/15 text-emerald-800 px-2.5 py-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden />
                  {counts.correct} Correct
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 text-amber-800 px-2.5 py-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
                  {counts.minor} Tajweed
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600/15 text-rose-800 px-2.5 py-1">
                  <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden />
                  {counts.wrong} Check / Missed
                </span>
              </div>

              {stillHidden > 0 && flaggedWords.length === 0 ? null : flaggedWords.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">
                    Tap a flagged word above or below to hear it and see the remark:
                  </p>
                  <div className="flex flex-wrap gap-2" dir="rtl">
                    {flaggedWords.map((w) => (
                      <button
                        key={w.position}
                        type="button"
                        onClick={() => onSelectFlaggedWord(w.position)}
                        data-testid={`button-flagged-${w.position}`}
                        className={cn(
                          "min-h-[44px] px-3 rounded-xl border text-sm inline-flex items-center gap-2 active:scale-[0.98] transition-transform",
                          w.status === "minor"
                            ? "border-amber-500/50 bg-amber-500/10 text-amber-900"
                            : "border-rose-500/50 bg-rose-500/10 text-rose-900",
                          FOCUS_RING,
                        )}
                      >
                        <span className="font-quran text-xl leading-none">{toMushaf(w.word)}</span>
                        <span dir="ltr" className="text-[11px] font-medium">
                          {w.status === "minor"
                            ? "Tajweed"
                            : w.status === "missed"
                              ? "Missed"
                              : "Check"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-emerald-800 font-medium">
                  All words matched the expected recitation.
                </p>
              )}

              <p
                className="text-[11px] text-muted-foreground border-t border-border/60 pt-2"
                data-testid="text-ai-disclaimer"
              >
                AI practice feedback. It can be wrong and does not replace a teacher.
              </p>
            </div>
          )}

          {!analysis && !analysing && !analysisError && (
            <button
              type="button"
              onClick={() => void runAnalysis(saved)}
              data-testid="button-analyse-saved"
              className={cn(
                "min-h-[44px] w-full px-4 py-2.5 rounded-xl border border-accent/50 bg-accent/10 text-sm font-medium text-foreground inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
                FOCUS_RING,
              )}
            >
              <Sparkles className="h-4 w-4 text-accent shrink-0" aria-hidden />
              Analyse saved recording
            </button>
          )}

          {!analysing && (
            <TeacherReviewPanel
              verseKey={saved.verseKey}
              textUthmani={textUthmani}
              recording={saved.blob}
              analysis={analysis}
            />
          )}

          {comparePhase !== "idle" && (
            <div
              className="rounded-xl bg-primary/10 border border-primary/20 px-3.5 py-2.5 text-xs font-medium text-primary flex items-center justify-between"
              data-testid="status-compare-phase"
            >
              <span>
                {comparePhase === "husary"
                  ? "Compare: Playing Al-Husary..."
                  : "Compare: Playing your recitation..."}
              </span>
              <button
                type="button"
                onClick={stopCompare}
                className={cn(
                  "min-h-[44px] -my-2 px-3 rounded-lg text-xs underline underline-offset-2",
                  FOCUS_RING,
                )}
              >
                Stop
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={handleToggleMyRecitation}
              data-testid="button-play-mine"
              className={cn(
                "min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]",
                myPlaying && comparePhase === "idle"
                  ? "bg-accent text-accent-foreground"
                  : "bg-primary text-primary-foreground",
                FOCUS_RING,
              )}
            >
              {myPlaying && comparePhase === "idle" ? (
                <Pause className="h-4 w-4 shrink-0" aria-hidden />
              ) : (
                <Play className="h-4 w-4 shrink-0" aria-hidden />
              )}
              Play my recitation
            </button>

            <button
              type="button"
              onClick={handlePlayHusary}
              disabled={!hasReferenceAudio}
              data-testid="button-play-husary"
              className={cn(
                "min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40 active:scale-[0.98]",
                referencePlaying && comparePhase === "idle"
                  ? "bg-foreground text-background border-foreground"
                  : "bg-secondary text-secondary-foreground border-border",
                FOCUS_RING,
              )}
            >
              {referencePlaying && comparePhase === "idle" ? (
                <Pause className="h-4 w-4 shrink-0" aria-hidden />
              ) : (
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden />
              )}
              Play Al-Husary
            </button>

            <button
              type="button"
              onClick={handleCompare}
              disabled={!hasReferenceAudio}
              data-testid="button-compare"
              className={cn(
                "min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40 active:scale-[0.98]",
                comparePhase !== "idle"
                  ? "bg-accent text-accent-foreground border-accent"
                  : "bg-background/80 text-foreground border-border",
                FOCUS_RING,
              )}
            >
              <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden />
              {comparePhase !== "idle" ? "Stop compare" : "Compare"}
            </button>

          </div>
        </div>
      ) : (
        /* Before the first recording: Record is in the sticky dock */
        <p className="text-xs text-muted-foreground leading-relaxed" data-testid="text-record-hint">
          Listen first, then tap the microphone at the bottom of the screen to record yourself.{" "}
          {hasAgreed
            ? "Audio is uploaded only for analysis and never stored on the server."
            : "Your recording stays on this device and is uploaded only for pronunciation analysis. It is not stored on the server."}
        </p>
      )}
      {createPortal(dock, document.body)}
    </section>
  );
}
