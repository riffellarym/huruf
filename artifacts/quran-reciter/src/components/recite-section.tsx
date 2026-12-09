import { useCallback, useEffect, useRef, useState } from "react";
import { useAnalyzeRecitation } from "@workspace/api-client-react";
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
  Sparkles,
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

const CONSENT_STORAGE_KEY = "huruf_mic_agreed_v1";
const METER_BARS = 14;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function formatTimer(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export interface ReciteSectionProps {
  verseKey: string;
  textUthmani: string;
  hasReferenceAudio: boolean;
  referencePlaying: boolean;
  onStopAllAudio: () => void;
  onPlayReference: (fromStart: boolean, onComplete?: () => void) => void;
  onPauseReference: () => void;
}

export function ReciteSection({
  verseKey,
  textUthmani,
  hasReferenceAudio,
  referencePlaying,
  onStopAllAudio,
  onPlayReference,
  onPauseReference,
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
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const myAudioRef = useRef<HTMLAudioElement | null>(null);
  const myAudioUrlRef = useRef<string | null>(null);
  const comparePhaseRef = useRef(comparePhase);
  comparePhaseRef.current = comparePhase;

  const analyzeMutation = useAnalyzeRecitation();
  const analyzeMutateRef = useRef(analyzeMutation.mutate);
  analyzeMutateRef.current = analyzeMutation.mutate;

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
    stopMyAudio();
    setRecording(false);
    setElapsedMs(0);
    setLevel(0);
    setStopNote(null);
    setMicError(null);
    setComparePhase("idle");
    setFeedbackStatus(null);
    setLoadingSaved(true);

    getSavedRecording(verseKey).then((rec) => {
      if (cancelled) return;
      setSaved(rec);
      setLoadingSaved(false);
    });

    return () => {
      cancelled = true;
    };
  }, [verseKey, stopMyAudio]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      if (myAudioRef.current) {
        myAudioRef.current.pause();
        myAudioRef.current = null;
      }
    };
  }, []);

  // Check analysis endpoint status when a saved recording exists (without uploading audio)
  useEffect(() => {
    if (!saved || !textUthmani) return;
    analyzeMutateRef.current(
      { data: { verseKey, textUthmani, audioBase64: null } },
      {
        onSuccess: (res) => {
          setFeedbackStatus(res.status);
        },
      },
    );
  }, [saved, verseKey, textUthmani]);

  // If reference playback stops externally while in compare "husary" phase, clear compare state
  useEffect(() => {
    if (!referencePlaying && comparePhase === "husary") {
      // Handled via onComplete when natural end; if user manually paused reference, reset compare
    }
  }, [referencePlaying, comparePhase]);

  const beginRecording = useCallback(async () => {
    onStopAllAudio();
    stopMyAudio();
    setComparePhase("idle");
    setMicError(null);
    setStopNote(null);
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
      },
    });

    if (active) {
      recorderRef.current = active;
      setRecording(true);
    }
  }, [onStopAllAudio, stopMyAudio, verseKey]);

  const handleRecordTap = () => {
    if (!hasAgreed) {
      setShowConsent(true);
      return;
    }
    beginRecording();
  };

  const handleAgreeAndRecord = () => {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, "true");
    } catch {
      // Ignore storage quota errors
    }
    setHasAgreed(true);
    setShowConsent(false);
    beginRecording();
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

      {/* First-time privacy agreement */}
      {showConsent && !hasAgreed && !recording && (
        <div
          role="region"
          aria-label="Recording privacy notice"
          className="rounded-xl border border-accent/40 bg-secondary/60 p-4 space-y-3"
          data-testid="panel-mic-consent"
        >
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" aria-hidden />
            <p className="text-sm leading-relaxed text-foreground">
              Your recording stays on this device and is not uploaded.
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
              Agree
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

      {/* Live recording UI */}
      {recording ? (
        <div
          className="rounded-xl border border-accent/50 bg-primary/5 p-4 space-y-4"
          data-testid="panel-recording-active"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-destructive animate-pulse" aria-hidden />
              <span className="text-sm font-medium text-foreground">Recording</span>
            </div>
            <span
              className="font-mono text-sm tabular-nums text-foreground"
              data-testid="text-recording-timer"
            >
              {formatTimer(elapsedMs)} <span className="text-muted-foreground">/ 1:00</span>
            </span>
          </div>

          {/* Live level meter */}
          <div
            role="meter"
            aria-label="Microphone input level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(level * 100)}
            className="h-12 rounded-xl bg-background/80 border border-border/70 px-3 flex items-center justify-between gap-1.5"
            data-testid="meter-mic-level"
          >
            {Array.from({ length: METER_BARS }, (_, i) => {
              const centerWeight = 1 - Math.abs(i - (METER_BARS - 1) / 2) / ((METER_BARS + 1) / 2);
              const barHeight = Math.max(
                14,
                Math.min(100, Math.round((0.14 + level * (0.45 + centerWeight * 0.75)) * 100)),
              );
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

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Stops on tap, after 3s of silence, or at 60s.
            </p>
            <button
              type="button"
              onClick={handleStopRecording}
              data-testid="button-stop-recording"
              className={cn(
                "min-h-[44px] px-5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
                FOCUS_RING,
              )}
            >
              <Square className="h-4 w-4 fill-current" aria-hidden />
              Stop
            </button>
          </div>
        </div>
      ) : saved ? (
        /* Post-recording playback & comparison controls */
        <div className="space-y-3" data-testid="panel-post-recording">
          {stopNote && <p className="text-xs text-muted-foreground">{stopNote}</p>}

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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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

            <button
              type="button"
              onClick={handleRecordTap}
              data-testid="button-try-again"
              className={cn(
                "min-h-[44px] px-4 py-2.5 rounded-xl border border-border bg-background/60 text-sm font-medium text-foreground inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
                FOCUS_RING,
              )}
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden />
              Try again
            </button>
          </div>

          {feedbackStatus === "not_available" && (
            <div
              className="rounded-xl bg-muted/60 px-3.5 py-2.5 flex items-center gap-2 text-xs text-muted-foreground"
              data-testid="text-feedback-coming-soon"
            >
              <Sparkles className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden />
              <span>Pronunciation feedback coming soon</span>
            </div>
          )}
        </div>
      ) : (
        /* Initial Record CTA */
        !showConsent && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleRecordTap}
              disabled={loadingSaved}
              data-testid="button-record"
              className={cn(
                "min-h-[44px] w-full sm:w-auto px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform disabled:opacity-50",
                FOCUS_RING,
              )}
            >
              <Mic className="h-4 w-4 shrink-0" aria-hidden />
              Record
            </button>
            <p className="text-xs text-muted-foreground">
              {hasAgreed
                ? "Saved locally on this device · 16 kHz WAV"
                : "Your recording stays on this device and is not uploaded."}
            </p>
          </div>
        )
      )}
    </section>
  );
}
