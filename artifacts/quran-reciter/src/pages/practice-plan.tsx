import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Dumbbell,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import { getGetVerseQueryKey, useGetVerse } from "@workspace/api-client-react";
import { mushafOf } from "@/lib/mushaf";
import { cn } from "@/lib/utils";
import {
  markCompleted,
  planStatus,
  planSteps,
  restartPlan,
  setStepDone,
  startPlan,
  type PlanStep,
} from "@/lib/practice-plans";
import { useWeakSpots } from "@/lib/use-weak-spots";
import { KindBadge, StatusPill } from "@/pages/insights";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const STEP_ICON = { lesson: BookOpen, drill: Dumbbell, do: Sparkles, recite: Mic } as const;
const STEP_KIND = { lesson: "Learn", drill: "Drill", do: "Practise", recite: "Recite again" } as const;
const STEP_ACTION = { lesson: "Open lesson", drill: "Start drill", recite: "Recite now" } as const;

// ---------- In-place practice tools ----------

/** The ayah with Al-Husary's audio: play it (at 0.75× or 1×) with the words lighting up, or tap a word. */
function PracticeVerse({ verseKey, defaultSpeed }: { verseKey: string; defaultSpeed: number }) {
  const params = { verseKey };
  const q = useGetVerse(params, { query: { queryKey: getGetVerseQueryKey(params), staleTime: Infinity, retry: 1 } });
  const v = q.data;
  const [speed, setSpeed] = useState(defaultSpeed);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const stop = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(false);
    setCurrent(null);
  };
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const playAyah = () => {
    const r = v?.recitation;
    if (!r) return;
    if (playing) return stop();
    stop();
    const a = new Audio(r.audioUrl);
    a.playbackRate = speed;
    audioRef.current = a;
    setPlaying(true);
    const tick = () => {
      if (audioRef.current !== a) return;
      const ms = a.currentTime * 1000;
      if (ms >= r.timestampToMs || a.ended) return stop();
      const seg = r.segments.find((x) => ms >= x.startMs && ms < x.endMs);
      setCurrent(seg ? seg.wordPosition : null);
      rafRef.current = requestAnimationFrame(tick);
    };
    const begin = () => {
      a.currentTime = r.timestampFromMs / 1000;
      a.playbackRate = speed;
      a.play().then(() => (rafRef.current = requestAnimationFrame(tick))).catch(stop);
    };
    a.onerror = stop;
    if (a.readyState >= 1) begin();
    else a.onloadedmetadata = begin;
  };
  const playWord = (url: string | null | undefined, pos: number) => {
    if (!url) return;
    stop();
    const a = new Audio(url);
    audioRef.current = a;
    setCurrent(pos);
    a.onended = () => audioRef.current === a && stop();
    a.play().catch(stop);
  };

  if (q.isLoading) return <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading {verseKey}…</p>;
  if (!v) return <p className="text-xs text-muted-foreground">Couldn't load {verseKey}.</p>;
  return (
    <div className="rounded-xl border bg-background p-3 space-y-2.5" data-testid="practice-verse">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={playAyah}
          data-testid="button-practice-play"
          className={cn("min-h-[40px] px-3.5 rounded-xl bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          {playing ? "Pause" : "Play Al-Husary"}
        </button>
        <div role="radiogroup" aria-label="Speed" className="inline-flex rounded-xl border border-border p-0.5">
          {[0.75, 1].map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={speed === x}
              onClick={() => {
                setSpeed(x);
                if (audioRef.current) audioRef.current.playbackRate = x;
              }}
              className={cn("min-h-[34px] px-2.5 rounded-lg text-xs tabular-nums", speed === x ? "bg-secondary font-semibold" : "text-muted-foreground", FOCUS_RING)}
            >
              {x}×
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">{v.chapterNameSimple} {verseKey}</span>
      </div>
      <p dir="rtl" lang="ar" className="flex flex-wrap gap-x-1.5 gap-y-1 leading-[2.1]">
        {v.words
          .filter((w) => w.charType === "word")
          .map((w) => (
            <button
              key={w.position}
              type="button"
              onClick={() => playWord(w.audioUrl, w.position)}
              title="Hear this word"
              className={cn(
                "font-quran text-[26px] rounded-lg px-1 transition-colors",
                current === w.position ? "bg-accent/30" : "hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              {mushafOf(w)}
            </button>
          ))}
      </p>
      <p className="text-[11px] text-muted-foreground flex items-center gap-1">
        <Volume2 className="h-3 w-3" aria-hidden /> Tap a word to hear it on its own.
      </p>
    </div>
  );
}

/** Record yourself and listen back. Stays on this device. */
function MyVoice() {
  const [state, setState] = useState<"idle" | "recording" | "error">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    recRef.current?.state === "recording" && recRef.current.stop();
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setUrl(URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })));
        setState("idle");
      };
      recRef.current = rec;
      rec.start();
      setState("recording");
      timer.current = window.setTimeout(() => rec.state === "recording" && rec.stop(), 20000);
    } catch {
      setState("error");
    }
  };
  const stop = () => recRef.current?.state === "recording" && recRef.current.stop();
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="my-voice">
      {state === "recording" ? (
        <button type="button" onClick={stop} className={cn("min-h-[40px] px-3.5 rounded-xl bg-destructive text-destructive-foreground text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}>
          <Square className="h-3.5 w-3.5 fill-current" /> Stop
        </button>
      ) : (
        <button type="button" onClick={() => void start()} data-testid="button-my-voice" className={cn("min-h-[40px] px-3.5 rounded-xl border border-border bg-background text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}>
          <Mic className="h-3.5 w-3.5" /> {url ? "Record again" : "Record yourself"}
        </button>
      )}
      {url && state !== "recording" && <audio src={url} controls className="h-9 max-w-[220px]" />}
      {state === "error" && <span className="text-xs text-destructive">Microphone not available.</span>}
      {state === "recording" && <span className="text-xs text-muted-foreground flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-destructive animate-pulse" /> Recording…</span>}
    </div>
  );
}

/** Say it, tap; the step ticks when the count is reached. */
function RepCounter({ items, target, done, onDone }: { items: string[]; target: number; done: boolean; onDone: () => void }) {
  const [n, setN] = useState(done ? target : 0);
  const [at, setAt] = useState(0);
  const tap = () => {
    const next = Math.min(target, n + 1);
    setN(next);
    setAt((a) => (items.length ? (a + 1) % items.length : 0));
    if (next === target && !done) onDone();
  };
  return (
    <div className="space-y-3" data-testid="rep-counter">
      {items.length > 0 && (
        <div dir="rtl" lang="ar" className="flex flex-wrap justify-center gap-2">
          {items.map((t, i) => (
            <span
              key={t + i}
              className={cn(
                "font-quran text-[34px] leading-none rounded-2xl border px-4 py-3 transition-colors",
                i === at && n < target ? "border-accent bg-accent/20" : "border-border bg-background",
              )}
            >
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={tap}
          disabled={n >= target}
          data-testid="button-rep-tap"
          className={cn(
            "flex-1 min-h-[52px] rounded-2xl text-sm font-medium transition-colors",
            n >= target ? "bg-emerald-600 text-white" : "bg-primary text-primary-foreground active:scale-[0.99]",
            FOCUS_RING,
          )}
        >
          {n >= target ? "Done" : items.length ? `Said ${items[at]}: tap` : "Tap after each one"}
        </button>
        <span className="font-serif text-2xl text-primary tabular-nums w-16 text-center" data-testid="text-rep-count">
          {n}<span className="text-sm text-muted-foreground">/{target}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(n / target) * 100}%` }} />
      </div>
      {n > 0 && n < target && (
        <button type="button" onClick={() => setN(0)} className="text-xs text-muted-foreground underline underline-offset-2">Start the count again</button>
      )}
    </div>
  );
}

const ARABIC_RUN = /[\u0600-\u06FF]+/g;
const LISTEN = /Al-Husary|0\.75|Play the ayah|highlight|Listen|Compare|along|Record|Recite|word by word|vowel sign|text|Re-recite|words below/i;

/** How a practise step is done in place: saying letters with a counter, or working on the ayah. */
function practiceFor(label: string, verse: string | null): { kind: "repeat"; items: string[]; target: number } | { kind: "listen" } | { kind: "plain" } {
  const items = [...new Set(label.match(ARABIC_RUN) ?? [])].filter((t) => t.replace(/[\u064B-\u0652\u0670\u06E1]/g, "").length <= 3);
  if (items.length > 0 && !LISTEN.test(label)) return { kind: "repeat", items, target: /ten times/i.test(label) ? 10 : 5 };
  if (verse) return { kind: "listen" };
  return { kind: "plain" };
}

/** A recommendation from the weak spots, as a checklist that ends in Completed. */
export default function PracticePlanPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const id = decodeURIComponent(rawId ?? "");
  const { log, plans, patterns } = useWeakSpots();
  const rec = patterns.recommendations.find((r) => r.id === id) ?? null;
  const steps = useMemo(() => (rec ? planSteps(rec) : []), [rec]);
  const status = rec ? planStatus(rec, plans[id], log) : null;

  // Keep the completion date in step with the checklist
  useEffect(() => {
    if (!status || !plans[id]) return;
    markCompleted(id, status.state === "completed");
  }, [status?.state, id, plans]);

  if (!rec || !status) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-8 space-y-3">
        <Link href="/insights" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> My weak spots
        </Link>
        <p className="rounded-2xl border bg-card/80 p-4 text-sm" data-testid="text-plan-gone">
          {plans[id]?.completedAt
            ? "Plan completed, and this mistake no longer shows up as a pattern in your recordings."
            : "This mistake no longer shows up as a pattern in your recordings."}
        </p>
      </main>
    );
  }

  const [, navigate] = useLocation();
  const [openStep, setOpenStep] = useState<string | null>(null);
  const tick = (s: PlanStep, on: boolean) => setStepDone(id, s.id, on);
  const planVerse = steps.find((s) => s.kind === "recite")?.verseKey ?? null;
  // Tapping a step does it: lessons, drills and recite steps open their page; practise steps open here
  const openStepFn = (s: PlanStep) => {
    if (status.state === "not_started") startPlan(id);
    if (s.kind === "do" || !s.href) {
      setOpenStep((o) => (o === s.id ? null : s.id));
      return;
    }
    if (s.kind !== "recite") tick(s, true);
    navigate(s.href);
  };
  const pct = status.total ? Math.round((status.doneCount / status.total) * 100) : 0;

  return (
    <main className="max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <Link href="/insights" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> My weak spots
      </Link>

      <header className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid="plan-header">
        <div className="flex flex-wrap items-center gap-2">
          <KindBadge kind={rec.kind} />
          <StatusPill status={status} />
        </div>
        <h1 className="font-serif text-2xl text-primary leading-snug">Practice plan: {rec.title}</h1>
        <p className="text-sm text-muted-foreground">{rec.why}</p>
        <div className="space-y-1">
          <div className="h-2.5 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.doneCount} aria-label="Plan steps done">
            <div className={cn("h-full rounded-full transition-[width] duration-300", status.state === "completed" ? "bg-emerald-600" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums" data-testid="text-plan-progress">
            {status.doneCount} of {status.total} steps done
          </p>
        </div>
        {status.state === "not_started" && (
          <button
            type="button"
            onClick={() => startPlan(id)}
            data-testid="button-start-plan"
            className={cn("min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium", FOCUS_RING)}
          >
            Start this plan
          </button>
        )}
      </header>

      {status.state === "completed" && (
        <section className="rounded-3xl border border-emerald-600/40 bg-emerald-600/10 p-5 flex flex-wrap items-center gap-3" data-testid="banner-plan-completed">
          <CheckCircle2 className="h-8 w-8 text-emerald-700 shrink-0" aria-hidden />
          <div className="flex-1 min-w-[180px]">
            <p className="font-serif text-xl text-emerald-900">Completed</p>
            <p className="text-sm text-emerald-900/80">
              {status.completedAt ? `Finished on ${new Date(status.completedAt).toLocaleDateString()}. ` : ""}
              Keep reciting: if the mistake comes back, the plan will show it.
            </p>
          </div>
          <button
            type="button"
            onClick={() => restartPlan(id)}
            data-testid="button-restart-plan"
            className={cn("min-h-[44px] px-4 rounded-xl border border-emerald-700/40 text-sm text-emerald-900 inline-flex items-center gap-2", FOCUS_RING)}
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> Do it again
          </button>
        </section>
      )}

      <ol className="space-y-2.5" data-testid="list-plan-steps">
        {steps.map((s, i) => {
          const done = status.done.has(s.id);
          const Icon = STEP_ICON[s.kind];
          const isOpen = openStep === s.id;
          const how = s.kind === "do" ? practiceFor(s.label, planVerse) : null;
          return (
            <li
              key={s.id}
              className={cn(
                "rounded-2xl border transition-colors",
                done ? "border-emerald-600/40 bg-emerald-600/5" : "bg-card/90",
                isOpen && "ring-2 ring-accent/60",
              )}
              data-testid={`step-${s.id}`}
            >
              <div className="flex items-start gap-3 p-3.5">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={done}
                  aria-label={`Step ${i + 1} done`}
                  onClick={() => {
                    if (status.state === "not_started") startPlan(id);
                    tick(s, !done);
                  }}
                  className={cn(
                    "h-8 w-8 shrink-0 rounded-full border-2 grid place-items-center transition-colors",
                    done ? "bg-emerald-600 border-emerald-600 text-white" : "border-border bg-background text-transparent hover:text-muted-foreground",
                    FOCUS_RING,
                  )}
                >
                  <Check className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => openStepFn(s)}
                  aria-expanded={s.kind === "do" ? isOpen : undefined}
                  data-testid={`open-step-${s.id}`}
                  className={cn("flex-1 min-w-0 text-left space-y-1 rounded-lg -m-1 p-1 hover:bg-secondary/60", FOCUS_RING)}
                >
                  <span className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    Step {i + 1} · {STEP_KIND[s.kind]}
                  </span>
                  <span className={cn("block text-sm", done && "text-muted-foreground")}>{s.label}</span>
                  {s.kind === "recite" && !done && (
                    <span className="block text-[11px] text-muted-foreground">Ticks itself when you record this ayah.</span>
                  )}
                </button>
                <span className="self-center shrink-0 text-muted-foreground" aria-hidden>
                  {s.kind === "do" ? (
                    <ChevronDown className={cn("h-5 w-5 transition-transform", isOpen && "rotate-180")} />
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                      {STEP_ACTION[s.kind as keyof typeof STEP_ACTION]}
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  )}
                </span>
              </div>

              {/* Practise right here */}
              {isOpen && how && (
                <div className="border-t border-border/70 p-3.5 space-y-3" data-testid={`panel-step-${s.id}`}>
                  {how.kind === "repeat" && (
                    <>
                      <RepCounter items={how.items} target={how.target} done={done} onDone={() => tick(s, true)} />
                      <MyVoice />
                    </>
                  )}
                  {how.kind === "listen" && planVerse && (
                    <>
                      <PracticeVerse verseKey={planVerse} defaultSpeed={/0\.75/.test(s.label) ? 0.75 : 1} />
                      <div className="flex flex-wrap items-center gap-2">
                        <MyVoice />
                        <Link href={`/?verse=${planVerse}`} className={cn("min-h-[40px] px-3.5 rounded-xl border border-border bg-background text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}>
                          <Mic className="h-3.5 w-3.5" /> Record with feedback
                        </Link>
                      </div>
                    </>
                  )}
                  {how.kind !== "repeat" && !done && (
                    <button
                      type="button"
                      onClick={() => {
                        tick(s, true);
                        setOpenStep(null);
                      }}
                      data-testid={`button-step-done-${s.id}`}
                      className={cn("min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}
                    >
                      <Check className="h-4 w-4" /> I did this
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </main>
  );
}
