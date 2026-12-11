import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AnalyzeRecitationResult,
  VerseWord,
  WordAnalysis,
} from "@workspace/api-client-react";
import {
  X,
  Volume2,
  Mic,
  Square,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  BookOpen,
  ExternalLink,
  GraduationCap,
} from "lucide-react";
import { lessonsForMistakes } from "@/lib/mistake-lessons";
import { MakhrajDiagram } from "@/components/makhraj-diagram";
import {
  extractBaseLetter,
  getMakhrajForLetter,
  TAJWEED_RULES,
  type TajweedRuleKey,
} from "@/lib/makharij";
import {
  startWavRecording,
  type ActiveRecorder,
  type RecordingResult,
} from "@/lib/wav-recorder";
import { cn } from "@/lib/utils";
import { logAnalysis } from "@/lib/mistake-log";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import { mushafOf } from "@/lib/mushaf";
import { analysisHeaders, analysisOptions } from "@/lib/analysis-model";
import { WordHeard } from "@/components/model-heard-panel";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const ANALYSIS_TIMEOUT_MS = 45_000; // allows for the analysis Space waking up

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

function formatTimer(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/** Highlight occurrences of a target Arabic base letter inside an Uthmani word. */
function renderHighlightedWord(wordText: string, targetLetter: string | null) {
  if (!targetLetter) return <span>{wordText}</span>;

  // Group each base character with its following Arabic combining marks (U+064B..U+065F, U+0670, U+06D6..U+06ED)
  const clusters: string[] = [];
  for (const ch of wordText) {
    const code = ch.charCodeAt(0);
    const isCombining =
      (code >= 0x064b && code <= 0x065f) ||
      code === 0x0670 ||
      (code >= 0x06d6 && code <= 0x06ed) ||
      ch === "\u0640";
    if (isCombining && clusters.length > 0) {
      clusters[clusters.length - 1] += ch;
    } else {
      clusters.push(ch);
    }
  }

  return (
    <>
      {clusters.map((cluster, idx) => {
        const base = extractBaseLetter(cluster);
        const match = base === targetLetter;
        return (
          <span
            key={idx}
            className={cn(
              match && "bg-amber-300/60",
            )}
          >
            {cluster}
          </span>
        );
      })}
    </>
  );
}

export interface HowToFixPanelProps {
  verseKey: string;
  word: VerseWord;
  wordAnalysis: WordAnalysis;
  onClose: () => void;
  onReciteAyahAgain: () => void;
  onStopAllAudio: () => void;
  /** The learner's recording that was analysed; the word is cut from it with startSec/endSec. */
  ayahRecording?: Blob | null;
}

export function HowToFixPanel({
  verseKey,
  word,
  wordAnalysis,
  onClose,
  onReciteAyahAgain,
  onStopAllAudio,
  ayahRecording,
}: HowToFixPanelProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<ActiveRecorder | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [playingSpeed, setPlayingSpeed] = useState<1 | 0.75 | null>(null);
  const [playingMine, setPlayingMine] = useState<"word" | "compare" | "try" | null>(null);
  const [lastTry, setLastTry] = useState<Blob | null>(null);
  const playingMineRef = useRef(playingMine);
  useEffect(() => {
    playingMineRef.current = playingMine;
  }, [playingMine]);
  const mySpan =
    ayahRecording && typeof wordAnalysis.startSec === "number" && typeof wordAnalysis.endSec === "number"
      ? { start: wordAnalysis.startSec, end: wordAnalysis.endSec }
      : null;
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [drillResult, setDrillResult] = useState<{
    passed: boolean;
    remark?: string;
    mistakeType?: string;
    error?: string;
  } | null>(null);

  const primaryMistake = wordAnalysis.mistakes[0];
  const isTajweedIssue =
    primaryMistake?.type === "madd" ||
    primaryMistake?.type === "ghunnah" ||
    primaryMistake?.type === "qalqalah" ||
    primaryMistake?.type === "tafkhim" ||
    primaryMistake?.type === "tarqiq";

  const expectedBase = extractBaseLetter(primaryMistake?.expectedLetter);
  const heardBase = extractBaseLetter(primaryMistake?.heardLetter);
  const expectedMakhraj = getMakhrajForLetter(expectedBase);
  const heardMakhraj = getMakhrajForLetter(heardBase);
  const isLetterSwap =
    !isTajweedIssue &&
    Boolean(expectedBase && heardBase && expectedBase !== heardBase);
  const showSideBySide =
    isLetterSwap &&
    Boolean(expectedMakhraj && heardMakhraj && expectedMakhraj.id !== heardMakhraj.id);

  const stopWordAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setPlayingSpeed(null);
    setPlayingMine(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stopWordAudio();
      recorderRef.current?.cancel();
      abortRef.current?.abort();
    };
  }, [onClose, stopWordAudio]);

  const listenAtSpeed = (rate: 1 | 0.75, then?: () => void) => {
    if (!word.audioUrl) return;
    onStopAllAudio();
    stopWordAudio();
    const a = new Audio(word.audioUrl);
    a.playbackRate = rate;
    audioRef.current = a;
    setPlayingSpeed(rate);
    const done = () => {
      if (audioRef.current === a) {
        audioRef.current = null;
        setPlayingSpeed(null);
        then?.(); // only when it played to the end, not when interrupted
      }
    };
    a.onended = done;
    a.onerror = done;
    a.play().catch(done);
  };

  /** Play the learner's own audio: a slice of the ayah recording, or a whole clip. */
  const playMine = (blob: Blob, kind: "word" | "compare" | "try", span: { start: number; end: number } | null) => {
    onStopAllAudio();
    stopWordAudio();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    audioRef.current = a;
    setPlayingMine(kind);
    let timer: number | undefined;
    const done = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      if (audioRef.current === a) {
        audioRef.current = null;
        setPlayingMine(null);
      }
    };
    a.onended = done;
    a.onerror = done;
    const begin = () => {
      if (span) a.currentTime = span.start;
      a.play()
        .then(() => {
          if (span) timer = window.setTimeout(() => { a.pause(); done(); }, (span.end - span.start) * 1000 + 60);
        })
        .catch(done);
    };
    if (a.readyState >= 1) begin();
    else a.onloadedmetadata = begin;
  };

  const compareWithHusary = () => {
    if (!ayahRecording || !mySpan) return;
    if (!word.audioUrl) return playMine(ayahRecording, "compare", mySpan);
    listenAtSpeed(1, () =>
      window.setTimeout(() => {
        if (playingMineRef.current === "compare") playMine(ayahRecording, "compare", mySpan);
      }, 350),
    );
    setPlayingMine("compare");
  };

  const analyseWordClip = useCallback(
    async (result: RecordingResult) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setAnalysing(true);
      setDrillResult(null);

      const timeoutId = window.setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);
      try {
        setLastTry(result.blob);
        const audioBase64 = await blobToBase64(result.blob);
        const res = await fetch(`${import.meta.env.BASE_URL}api/analyze`, {
          method: "POST",
          headers: analysisHeaders(),
          body: JSON.stringify({
            verseKey,
            textUthmani: word.textUthmani,
            audioBase64,
            // one word on its own, like its word-by-word reference: judged in its connected form
            wordMode: true,
            ...analysisOptions(),
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Analysis failed (${res.status})`);
        }
        const data = (await res.json()) as AnalyzeRecitationResult;
        logAnalysis(data, "word");
        if (controller.signal.aborted) return;
        const firstWord = data.words[0];
        if (!firstWord || firstWord.status === "correct") {
          setDrillResult({ passed: true });
        } else {
          setDrillResult({
            passed: false,
            remark: firstWord.mistakes[0]?.remark ?? "Try pronouncing the word again clearly.",
            mistakeType: firstWord.mistakes[0]?.type ?? firstWord.status,
          });
        }
      } catch (err) {
        if (abortRef.current !== controller) return;
        const isTimeout = err instanceof DOMException && err.name === "AbortError";
        setDrillResult({
          passed: false,
          error: isTimeout
            ? "Analysis timed out after 45 seconds. Try again."
            : "Could not analyse this attempt. Try again.",
        });
      } finally {
        clearTimeout(timeoutId);
        if (abortRef.current === controller) {
          setAnalysing(false);
        }
      }
    },
    [verseKey, word.textUthmani],
  );

  const startWordPractice = async () => {
    onStopAllAudio();
    stopWordAudio();
    setMicError(null);
    setDrillResult(null);
    setElapsedMs(0);
    setLevel(0);

    const active = await startWavRecording({
      onLevel: (lvl) => setLevel(lvl),
      onElapsed: (ms) => setElapsedMs(ms),
      onError: (_kind, msg) => {
        recorderRef.current = null;
        setRecording(false);
        setMicError(msg);
      },
      onStop: (res) => {
        recorderRef.current = null;
        setRecording(false);
        void analyseWordClip(res);
      },
    });
    if (active) {
      recorderRef.current = active;
      setRecording(true);
    }
  };

  const tajweedRule =
    isTajweedIssue && primaryMistake
      ? TAJWEED_RULES[primaryMistake.type as TajweedRuleKey]
      : null;

  // Lessons to review for this word's mistakes (e.g. madd → the madd lesson).
  const reviewLessons = lessonsForMistakes(wordAnalysis.mistakes);

  // Report link for the "how to fix it" cards, about the mistake the card explains.
  const cardReport = primaryMistake ? (
    <div className="pt-1 text-muted-foreground">
      <ReportAiFeedback
        verseKey={verseKey}
        wordPosition={wordAnalysis.position}
        word={wordAnalysis.word}
        mistakeType={primaryMistake.type}
        remark={primaryMistake.remark}
      />
    </div>
  ) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-to-fix-title"
      className="fixed inset-0 z-50 bg-foreground/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      data-testid="panel-how-to-fix"
    >
      <div className="bg-card text-foreground w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border shadow-2xl p-5 sm:p-6 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              How to fix it
            </p>
            <h2 id="how-to-fix-title" className="font-serif text-xl text-primary mt-0.5">
              {word.transliteration ?? word.textUthmani}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            data-testid="button-close-fix"
            className={cn(
              "h-11 w-11 shrink-0 grid place-items-center rounded-xl border border-border bg-background/70 text-foreground",
              FOCUS_RING,
            )}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {/* 1. What happened */}
        <div className="rounded-2xl bg-primary text-primary-foreground p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span
              className={cn(
                "text-[11px] uppercase tracking-wider font-semibold px-2.5 py-0.5 rounded-full",
                wordAnalysis.status === "minor"
                  ? "bg-amber-300/25 text-amber-100"
                  : "bg-rose-300/25 text-rose-100",
              )}
            >
              {primaryMistake?.type ?? wordAnalysis.status}
            </span>
            {word.translation && (
              <span className="text-xs text-primary-foreground/70 truncate">
                {word.translation}
              </span>
            )}
          </div>

          <p
            dir="rtl"
            lang="ar"
            className="font-quran text-[36px] leading-[1.9] text-center py-1"
            data-testid="text-fix-word"
          >
            {renderHighlightedWord(mushafOf(word), expectedBase)}
          </p>

          <div className="rounded-xl bg-primary-foreground/10 px-3.5 py-2.5 text-sm space-y-1">
            {isLetterSwap ? (
              <p className="font-medium text-primary-foreground" data-testid="text-what-happened">
                You said{" "}
                <span dir="rtl" className="font-quran text-xl text-rose-200 mx-0.5">
                  {heardBase}
                </span>
                , the word needs{" "}
                <span dir="rtl" className="font-quran text-xl text-accent mx-0.5">
                  {expectedBase}
                </span>
                .
              </p>
            ) : null}
            {wordAnalysis.mistakes.map((m, i) => (
              <div key={i} className="space-y-1">
                <p className="text-primary-foreground/90 text-xs leading-relaxed">{m.remark}</p>
                <ReportAiFeedback
                  verseKey={verseKey}
                  wordPosition={wordAnalysis.position}
                  word={wordAnalysis.word}
                  mistakeType={m.type}
                  remark={m.remark}
                />
              </div>
            ))}
          </div>
        </div>

        {/* 2. Where it comes from (Diagram OR Tajweed plain-English explanation) */}
        {tajweedRule ? (
          <div
            className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-4 space-y-2"
            data-testid="panel-tajweed-rule"
          >
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-center gap-2 text-primary font-medium text-sm">
                <BookOpen className="h-4 w-4 text-accent shrink-0" aria-hidden />
                <span>{tajweedRule.title}</span>
              </div>
              <span dir="rtl" className="font-quran text-lg text-primary">
                {tajweedRule.arabicTitle}
              </span>
            </div>
            <p className="text-sm text-foreground/90 leading-relaxed">{tajweedRule.summary}</p>
            <p className="text-xs text-muted-foreground leading-relaxed">{tajweedRule.howTo}</p>
            {cardReport}
          </div>
        ) : showSideBySide && expectedMakhraj && heardMakhraj ? (
          <div className="space-y-2.5" data-testid="panel-makhraj-swap">
            <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              Where each sound comes from
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-destructive">
                  What you said ({" "}
                  <span dir="rtl" className="font-quran text-base">
                    {heardBase}
                  </span>{" "}
                  )
                </p>
                <MakhrajDiagram activeId={heardMakhraj.id} accent="heard" compact />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {heardMakhraj.tip_en}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-primary">
                  Where it should come from ({" "}
                  <span dir="rtl" className="font-quran text-base">
                    {expectedBase}
                  </span>{" "}
                  )
                </p>
                <MakhrajDiagram activeId={expectedMakhraj.id} accent="expected" compact />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {expectedMakhraj.tip_en}
                </p>
              </div>
            </div>
            {cardReport}
          </div>
        ) : expectedMakhraj ? (
          <div className="space-y-2.5" data-testid="panel-makhraj-single">
            <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              Where it comes from
            </h3>
            <MakhrajDiagram activeId={expectedMakhraj.id} accent="expected" />
            <p className="text-sm text-foreground/90 leading-relaxed">{expectedMakhraj.tip_en}</p>
            {cardReport}
          </div>
        ) : null}

        {wordAnalysis.inspect && (
          <details className="rounded-2xl border border-dashed p-3.5" data-testid="panel-word-heard">
            <summary className="cursor-pointer text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              What the model heard (admin)
            </summary>
            <div className="mt-2">
              <WordHeard w={wordAnalysis} compact />
            </div>
          </details>
        )}

        {reviewLessons.length > 0 && (
          <div className="rounded-2xl border bg-secondary/40 p-3.5 space-y-2" data-testid="panel-review-lesson">
            <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              Review the lesson
            </h3>
            <div className="flex flex-wrap gap-2">
              {reviewLessons.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="link-review-lesson"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl border bg-background px-3 py-2 text-sm font-medium text-primary hover:bg-secondary",
                    FOCUS_RING,
                  )}
                >
                  <GraduationCap className="h-4 w-4 text-accent shrink-0" aria-hidden />
                  {l.label}
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">Opens in a new tab, so you keep your place here.</p>
          </div>
        )}

        {/* 3. Listen at 1x and 0.75x */}
        {word.audioUrl && (
          <div className="space-y-2">
            <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              Listen to this word
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => listenAtSpeed(1)}
                data-testid="button-listen-word-1x"
                className={cn(
                  "min-h-[44px] flex-1 px-4 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]",
                  playingSpeed === 1
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-secondary text-secondary-foreground border-border",
                  FOCUS_RING,
                )}
              >
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden />
                Listen 1x
              </button>
              <button
                type="button"
                onClick={() => listenAtSpeed(0.75)}
                data-testid="button-listen-word-075x"
                className={cn(
                  "min-h-[44px] flex-1 px-4 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]",
                  playingSpeed === 0.75
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-secondary text-secondary-foreground border-border",
                  FOCUS_RING,
                )}
              >
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden />
                Listen 0.75x
              </button>
            </div>
          </div>
        )}

        {/* 3b. Hear yourself: the word cut from the learner's own recording */}
        {(mySpan || lastTry) && (
          <div className="space-y-2" data-testid="panel-hear-yourself">
            <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              Hear yourself
            </h3>
            <div className="flex flex-wrap gap-2">
              {mySpan && ayahRecording && (
                <button
                  type="button"
                  onClick={() => (playingMine === "word" ? stopWordAudio() : playMine(ayahRecording, "word", mySpan))}
                  data-testid="button-my-pronunciation"
                  className={cn(
                    "min-h-[44px] flex-1 px-4 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]",
                    playingMine === "word"
                      ? "bg-accent text-accent-foreground border-accent"
                      : "bg-accent/10 text-foreground border-accent/50",
                    FOCUS_RING,
                  )}
                >
                  <Mic className="h-4 w-4 shrink-0" aria-hidden />
                  My pronunciation
                </button>
              )}
              {mySpan && ayahRecording && (
                <button
                  type="button"
                  onClick={() => (playingMine === "compare" ? stopWordAudio() : compareWithHusary())}
                  data-testid="button-compare-husary"
                  className={cn(
                    "min-h-[44px] flex-1 px-4 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]",
                    playingMine === "compare"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-secondary text-secondary-foreground border-border",
                    FOCUS_RING,
                  )}
                >
                  <Volume2 className="h-4 w-4 shrink-0" aria-hidden />
                  Al-Husary, then me
                </button>
              )}
              {lastTry && (
                <button
                  type="button"
                  onClick={() => (playingMine === "try" ? stopWordAudio() : playMine(lastTry, "try", null))}
                  data-testid="button-my-last-try"
                  className={cn(
                    "min-h-[44px] flex-1 px-4 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]",
                    playingMine === "try"
                      ? "bg-accent text-accent-foreground border-accent"
                      : "bg-background text-foreground border-border",
                    FOCUS_RING,
                  )}
                >
                  <Mic className="h-4 w-4 shrink-0" aria-hidden />
                  My last try
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {mySpan
                ? "This is the word cut from your recording. Listen for the difference in the letter above."
                : "Your latest attempt at this word."}
            </p>
          </div>
        )}

        {/* 4. Practise just this word */}
        <div className="rounded-2xl border border-border bg-background/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-medium">
              Practise this word
            </h3>
            {recording && (
              <span className="font-mono text-xs tabular-nums text-foreground">
                {formatTimer(elapsedMs)}
              </span>
            )}
          </div>

          {recording ? (
            <div className="space-y-3">
              <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-accent transition-[width] duration-75"
                  style={{ width: `${Math.max(8, Math.round(level * 100))}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => recorderRef.current?.stop()}
                data-testid="button-stop-word-drill"
                className={cn(
                  "min-h-[44px] w-full px-4 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center justify-center gap-2",
                  FOCUS_RING,
                )}
              >
                <Square className="h-4 w-4 fill-current" aria-hidden />
                Stop
              </button>
            </div>
          ) : analysing ? (
            <div
              role="status"
              className="flex items-center gap-2.5 text-sm text-primary py-2"
              data-testid="status-word-drill-analysing"
            >
              <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
              <span>Analysing…</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {drillResult && (
                <div
                  className={cn(
                    "rounded-xl px-3.5 py-2.5 text-sm flex items-start gap-2.5",
                    drillResult.passed
                      ? "bg-emerald-600/15 text-emerald-900"
                      : "bg-rose-600/10 text-rose-900",
                  )}
                  data-testid="status-word-drill-result"
                >
                  {drillResult.passed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" aria-hidden />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-medium">
                      {drillResult.passed ? "Pass — that sounded right." : "Try again"}
                    </p>
                    {drillResult.remark && (
                      <p className="text-xs opacity-90">{drillResult.remark}</p>
                    )}
                    {!drillResult.passed && drillResult.remark && drillResult.mistakeType && (
                      <ReportAiFeedback
                        verseKey={verseKey}
                        wordPosition={wordAnalysis.position}
                        word={word.textUthmani}
                        mistakeType={drillResult.mistakeType}
                        remark={drillResult.remark}
                      />
                    )}
                    {drillResult.error && (
                      <p className="text-xs opacity-90">{drillResult.error}</p>
                    )}
                  </div>
                </div>
              )}

              {micError && (
                <p className="text-xs text-destructive">{micError}</p>
              )}

              <button
                type="button"
                onClick={() => void startWordPractice()}
                data-testid="button-practise-word"
                className={cn(
                  "min-h-[44px] w-full px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
                  FOCUS_RING,
                )}
              >
                <Mic className="h-4 w-4 shrink-0" aria-hidden />
                {drillResult ? "Practise word again" : "Record this word"}
              </button>
            </div>
          )}
        </div>

        {/* 5. Recite the whole ayah again */}
        <button
          type="button"
          onClick={() => {
            onClose();
            onReciteAyahAgain();
          }}
          data-testid="button-recite-ayah-again"
          className={cn(
            "min-h-[44px] w-full px-5 rounded-xl bg-accent text-accent-foreground text-sm font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
            FOCUS_RING,
          )}
        >
          <RotateCcw className="h-4 w-4 shrink-0" aria-hidden />
          Recite the whole ayah again
        </button>

        <p className="text-[11px] text-center text-muted-foreground">
          AI practice feedback. It can be wrong and does not replace a teacher.
        </p>
      </div>
    </div>
  );
}
