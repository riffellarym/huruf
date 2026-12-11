import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Mic, Pause, Play, ShieldCheck, Square, Volume2 } from "lucide-react";
import type { AnalyzeRecitationResult } from "@workspace/api-client-react";
import { startWavRecording, type ActiveRecorder } from "@/lib/wav-recorder";
import { analysisHeaders, analysisOptions } from "@/lib/analysis-model";
import { logAnalysis } from "@/lib/mistake-log";
import { markLetter, wordAudioUrl } from "@/lib/alphabet";
import { mistakesOnLetter } from "@/lib/letter-pairs";
import { toMushaf } from "@/lib/mushaf";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const CONSENT_KEY = "huruf_mic_agreed_v2";

export interface PracticeWord {
  verseKey: string;
  position: number;
  text: string;
  audio: string | null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

type Result =
  | { kind: "ok"; issues: Array<{ type: string; headline: string; remark: string }> }
  | { kind: "error"; message: string };

/** Practise one letter in Quran words: record, then hear only what went wrong on that letter. */
export function LetterPractice({
  letter,
  partner,
  words,
  colour = "text-[hsl(30_80%_40%)]",
  selected,
  onSelect,
  highlight,
  check,
  subject,
  onResult,
}: {
  /** Called after each analysed attempt, with how many issues were found */
  onResult?: (issues: number) => void;
  /** What is being practised: a letter (default), or something else with `highlight` and `check` */
  letter: string;
  highlight?: (text: string) => Array<{ text: string; hit: boolean }>;
  check?: (mistakes: AnalyzeRecitationResult["words"][number]["mistakes"]) => Array<{ type: string; headline: string; remark: string }>;
  /** How feedback names what is checked, e.g. "the vowels" (default: the letter) */
  subject?: string;
  partner?: string;
  words: PracticeWord[];
  colour?: string;
  selected: number;
  onSelect: (i: number) => void;
}) {
  const word = words[selected] ?? words[0];
  const [agreed, setAgreed] = useState(() => {
    try {
      return localStorage.getItem(CONSENT_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [askConsent, setAskConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [analysing, setAnalysing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [playing, setPlaying] = useState<"ref" | "me" | "both" | null>(null);
  const recRef = useRef<ActiveRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudio = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
  };
  // A new word starts fresh
  useEffect(() => {
    stopAudio();
    setResult(null);
    setMine((m) => {
      if (m) URL.revokeObjectURL(m);
      return null;
    });
  }, [word?.verseKey, word?.position, letter]);
  useEffect(() => () => { recRef.current?.cancel(); stopAudio(); }, []);

  if (!word) return null;

  const playUrl = (url: string, who: "ref" | "me" | "both", then?: () => void) => {
    audioRef.current?.pause();
    const a = new Audio(url);
    audioRef.current = a;
    setPlaying(who);
    a.onended = () => {
      if (audioRef.current !== a) return;
      if (then) then();
      else stopAudio();
    };
    a.onerror = stopAudio;
    a.play().catch(stopAudio);
  };
  const refUrl = word.audio ? wordAudioUrl(word.audio) : null;
  const playRef = () => (playing === "ref" ? stopAudio() : refUrl && playUrl(refUrl, "ref"));
  const playMine = () => (playing === "me" ? stopAudio() : mine && playUrl(mine, "me"));
  const playBoth = () => {
    if (playing === "both") return stopAudio();
    if (!refUrl || !mine) return;
    playUrl(refUrl, "both", () => window.setTimeout(() => playUrl(mine, "both"), 350));
  };

  const analyse = async (blob: Blob) => {
    setAnalysing(true);
    setResult(null);
    const controller = new AbortController();
    const t = window.setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/analyze`, {
        method: "POST",
        headers: analysisHeaders(),
        body: JSON.stringify({ verseKey: word.verseKey, textUthmani: word.text, audioBase64: await blobToBase64(blob), wordMode: true, ...analysisOptions() }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as AnalyzeRecitationResult;
      logAnalysis(data, "word");
      if (data.status && data.status !== "ok") {
        setResult({ kind: "error", message: "The analysis isn't available right now. Try again in a moment." });
        return;
      }
      const all = data.words.flatMap((w) => w.mistakes);
      const issues = check ? check(all) : mistakesOnLetter(all, letter, partner);
      setResult({ kind: "ok", issues });
      onResult?.(issues.length);
    } catch {
      setResult({ kind: "error", message: "Couldn't analyse this attempt. Try again." });
    } finally {
      clearTimeout(t);
      setAnalysing(false);
    }
  };

  const start = async () => {
    if (!agreed) return setAskConsent(true);
    stopAudio();
    setResult(null);
    const r = await startWavRecording(
      {
        onLevel: setLevel,
        onElapsed: () => {},
        onError: (_k, msg) => {
          recRef.current = null;
          setRecording(false);
          setResult({ kind: "error", message: msg });
        },
        onStop: (res) => {
          recRef.current = null;
          setRecording(false);
          setLevel(0);
          setMine((m) => {
            if (m) URL.revokeObjectURL(m);
            return URL.createObjectURL(res.blob);
          });
          void analyse(res.blob);
        },
      },
      { maxDurationMs: 8000, silenceDurationMs: 1500 },
    );
    if (r) {
      recRef.current = r;
      setRecording(true);
    }
  };

  return (
    <div className="space-y-3" data-testid={`practice-${subject ? "subject" : letter}`}>
      {/* Words to practise */}
      <ul className="flex flex-wrap gap-2" dir="rtl">
        {words.map((w, i) => (
          <li key={`${w.verseKey}:${w.position}`}>
            <button
              type="button"
              onClick={() => onSelect(i)}
              aria-pressed={i === selected}
              className={cn(
                "min-h-[48px] rounded-xl border px-3 inline-flex items-center gap-2",
                i === selected ? "border-accent bg-accent/15" : "border-border bg-background hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              <span className="font-quran text-[24px] leading-none" dir="rtl">
                {(highlight ?? ((t: string) => markLetter(t, letter)))(toMushaf(w.text)).map((p, k) => (
                  <span key={k} className={p.hit ? colour : undefined}>{p.text}</span>
                ))}
              </span>
              <span dir="ltr" className="text-[10px] text-muted-foreground">{w.verseKey}</span>
            </button>
          </li>
        ))}
      </ul>

      {/* The word, the reference, and the mic */}
      <div className="rounded-2xl border bg-background p-4 space-y-3">
        <p className="text-center font-quran text-[52px] leading-[1.5]" dir="rtl" lang="ar" data-testid="practice-word">
          {(highlight ?? ((t: string) => markLetter(t, letter)))(toMushaf(word.text)).map((p, k) => (
            <span key={k} className={p.hit ? colour : undefined}>{p.text}</span>
          ))}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {refUrl && (
            <button
              type="button"
              onClick={playRef}
              data-testid="button-practice-ref"
              className={cn("min-h-[44px] px-4 rounded-xl border border-border bg-card text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}
            >
              {playing === "ref" ? <Pause className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              Reference
            </button>
          )}
          {recording ? (
            <button
              type="button"
              onClick={() => recRef.current?.stop()}
              data-testid="button-practice-stop"
              className={cn("min-h-[44px] px-5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}
            >
              <Square className="h-4 w-4 fill-current" /> Stop
              <span className="inline-block h-2 rounded-full bg-white/80 transition-[width]" style={{ width: `${8 + level * 40}px` }} aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void start()}
              disabled={analysing}
              data-testid="button-practice-record"
              className={cn("min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50", FOCUS_RING)}
            >
              <Mic className="h-4 w-4" /> {mine ? "Try again" : "Say it"}
            </button>
          )}
        </div>

        {askConsent && !agreed && (
          <div className="rounded-xl border border-accent/40 bg-secondary/60 p-3 space-y-2" role="region" aria-label="Recording privacy notice">
            <p className="text-xs flex gap-2">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden />
              Your recording stays on this device and is uploaded only for pronunciation analysis. It is not stored on the server.
            </p>
            <button
              type="button"
              onClick={() => {
                try { localStorage.setItem(CONSENT_KEY, "true"); } catch { /* ignore */ }
                setAgreed(true);
                setAskConsent(false);
              }}
              className={cn("min-h-[40px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-medium", FOCUS_RING)}
            >
              Agree
            </button>
          </div>
        )}

        {/* Compare */}
        {mine && (
          <div className="flex flex-wrap items-center justify-center gap-2" data-testid="practice-compare">
            <span className="text-xs text-muted-foreground">Compare:</span>
            <button type="button" onClick={playMine} className={cn("min-h-[40px] px-3 rounded-xl border border-border bg-card text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}>
              {playing === "me" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} You
            </button>
            {refUrl && (
              <button type="button" onClick={playBoth} data-testid="button-practice-both" className={cn("min-h-[40px] px-3 rounded-xl border border-border bg-card text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}>
                {playing === "both" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} Reference, then you
              </button>
            )}
          </div>
        )}

        {/* Only what went wrong on the letter */}
        <div aria-live="polite">
          {analysing && (
            <p className="text-sm text-primary flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Listening to {subject ?? `your ${letter}`}…
            </p>
          )}
          {result?.kind === "error" && (
            <p className="text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" /> {result.message}</p>
          )}
          {result?.kind === "ok" &&
            (result.issues.length === 0 ? (
              <p className="rounded-xl bg-emerald-600/10 border border-emerald-600/30 px-3 py-2.5 text-sm text-emerald-900 flex items-center gap-2" data-testid="practice-clean">
                <CheckCircle2 className="h-4 w-4 shrink-0" /> Nothing wrong heard on {subject ?? <span className="font-quran text-lg">{letter}</span>}.
              </p>
            ) : (
              <ul className="space-y-2" data-testid="practice-issues">
                {result.issues.map((x, k) => (
                  <li key={k} className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-sm">
                    <p className="font-medium text-rose-950">{x.headline}</p>
                    {x.remark && <p className="text-xs text-rose-950/80 mt-0.5">{x.remark}</p>}
                  </li>
                ))}
              </ul>
            ))}
          {result?.kind === "ok" && (
            <p className="mt-2 text-[11px] text-muted-foreground text-center">Only {subject ?? `the ${letter}`} {subject ? "are" : "is"} checked here. AI feedback can be wrong.</p>
          )}
        </div>
      </div>
    </div>
  );
}
