import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ListChecks, Lock, Mic, RotateCcw, Trophy, Volume2, XCircle } from "lucide-react";
import { LetterPractice } from "@/components/letter-practice";
import { letterBySlug, wordAudioUrl, LEVEL_LABEL } from "@/lib/alphabet";
import { HARAKAT, markHaraka, onLetter, vowelMistakes } from "@/lib/harakat";
import { pairById, pairId } from "@/lib/letter-pairs";
import { getMakhrajById } from "@/lib/makharij";
import { MADD_TYPES, countsLabel, fitsCounts, maddById } from "@/lib/mudud";
import { lessonById } from "@/lib/lessons";
import { LessonVerseExample } from "@/components/lesson-verse";
import { Mixed } from "@/components/lesson-diagram";
import { toMushaf } from "@/lib/mushaf";
import {
  FOUNDATION_CHANGED,
  QUIZ_LENGTH,
  buildQuiz,
  levelProgress,
  levelUnlocked,
  loadFoundation,
  passMark,
  practiceItems,
  stepsOf,
  trackById,
  updateLevel,
  type FoundationLevel,
  type FoundationTrack,
  type QuizQuestion,
} from "@/lib/foundation-tracks";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function useFoundation() {
  const [s, setS] = useState(loadFoundation);
  useEffect(() => {
    const on = () => setS(loadFoundation());
    window.addEventListener(FOUNDATION_CHANGED, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(FOUNDATION_CHANGED, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return s;
}

type Step = "lesson" | "practice" | "quiz";

// ---------- Lesson ----------

export function Lesson({ track, level }: { track: FoundationTrack; level: FoundationLevel }) {
  if (track.id === "letters") {
    return (
      <ul className="grid sm:grid-cols-2 gap-3">
        {level.items.map((x) => {
          const l = letterBySlug(x)!;
          const mk = getMakhrajById(l.makhrajId);
          return (
            <li key={x} className="rounded-2xl border bg-background p-4 space-y-2" data-testid={`lesson-${x}`}>
              <div className="flex items-center gap-3">
                <span className="font-letter text-[56px] leading-[1.3]" dir="rtl">{l.letter}</span>
                <div>
                  <p className="font-serif text-lg text-primary">{l.nameEn}</p>
                  <p className="text-xs text-muted-foreground">sound: {l.translit} · {LEVEL_LABEL[l.level]}</p>
                </div>
              </div>
              <p className="text-sm">{l.english}</p>
              {mk && <p className="text-xs text-muted-foreground"><strong className="text-foreground">From:</strong> {mk.name_en}</p>}
              <p className="text-xs text-muted-foreground"><strong className="text-foreground">How:</strong> {l.steps.join(" ")}</p>
              <Link href={`/alphabet/${encodeURIComponent(l.letter)}`} className={cn("inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-primary underline underline-offset-2", FOCUS_RING)}>
                Full page: shapes, makhraj, Quran words
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }
  if (track.id === "mudud" && level.id === "m4") {
    const pairs: Array<[string, string]> = [["fatha", "long_a"], ["kasra", "long_i"], ["damma", "long_u"]];
    return (
      <div className="space-y-3">
        <p className="text-sm rounded-2xl bg-secondary/60 px-4 py-3">
          A short vowel (haraka) lasts <strong>1 count</strong>. Put its madd letter after it (ا after a fatha, و after a damma, ي after a kasra) and it becomes a natural madd: <strong>2 counts</strong>. A hamza or a sukun after a madd makes it longer still: 4, 5 or 6.
        </p>
        <ul className="space-y-3">
          {pairs.map(([sh, lo]) => {
            const a = HARAKAT.find((x) => x.id === sh)!;
            const b = HARAKAT.find((x) => x.id === lo)!;
            return (
              <li key={sh} className="rounded-2xl border bg-background p-4 grid grid-cols-2 gap-3" data-testid={`lesson-${sh}`}>
                {[a, b].map((h, k) => (
                  <div key={h.id} className="text-center space-y-1">
                    <p className="font-letter text-[52px] leading-[1.5]" dir="rtl">{onLetter("ب", h)}</p>
                    <p className="text-sm font-medium">{h.nameEn}</p>
                    <CountDots n={k === 0 ? 1 : 2} />
                    <p className="text-xs text-muted-foreground">{h.sound}</p>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  if (track.id === "mudud") {
    const maddLesson = lessonById("madd")!;
    return (
      <ul className="space-y-3">
        {level.items.map((id, i) => {
          const m = maddById(id)!;
          return (
            <li key={id} className="rounded-2xl border bg-background p-4 space-y-2.5" data-testid={`lesson-${id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-serif text-lg text-primary">{m.nameEn}</p>
                  <p className="font-quran text-lg text-muted-foreground" dir="rtl">{m.nameAr}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold">{countsLabel(m.counts)}</p>
                  <CountDots n={Math.max(...m.counts)} min={Math.min(...m.counts)} />
                </div>
              </div>
              <p className="text-sm"><strong>When:</strong> <Mixed text={m.when} /></p>
              <p className="text-sm text-muted-foreground"><strong className="text-foreground">How long:</strong> <Mixed text={m.how} /></p>
              <ul><LessonVerseExample lesson={maddLesson} ex={m.example} index={i} /></ul>
            </li>
          );
        })}
      </ul>
    );
  }
  if (track.id === "harakat") {
    return (
      <ul className="grid sm:grid-cols-2 gap-3">
        {level.items.map((id) => {
          const h = HARAKAT.find((x) => x.id === id)!;
          return (
            <li key={id} className="rounded-2xl border bg-background p-4 space-y-2" data-testid={`lesson-${id}`}>
              <div className="flex items-center gap-3">
                <span className="font-letter text-[52px] leading-[1.5]" dir="rtl">{onLetter("ب", h)}</span>
                <div>
                  <p className="font-serif text-lg text-primary">{h.nameEn}</p>
                  <p className="text-xs text-muted-foreground">{h.looks}</p>
                </div>
              </div>
              <p className="text-sm"><strong>Sound:</strong> {h.sound}</p>
              <p className="text-xs text-muted-foreground"><strong className="text-foreground">Mouth:</strong> {h.mouth}</p>
              <p className="text-xs text-muted-foreground"><strong className="text-foreground">In the Mushaf:</strong> {h.mushaf}</p>
              <p className="font-quran text-2xl flex flex-wrap gap-3" dir="rtl">
                {h.words.map((w) => (
                  <span key={w.verseKey + w.position}>
                    {markHaraka(toMushaf(w.text), h).map((p, k) => (
                      <span key={k} className={p.hit ? "text-[hsl(30_80%_40%)]" : undefined}>{p.text}</span>
                    ))}
                  </span>
                ))}
              </p>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <ul className="space-y-3">
      {level.items.map((id) => {
        const p = pairById(id)!;
        return (
          <li key={id} className="rounded-2xl border bg-background p-4 space-y-2" data-testid={`lesson-${id}`}>
            <p className="font-letter text-[44px] leading-[1.4] flex items-center gap-3" dir="rtl">
              <span className="text-[hsl(30_80%_40%)]">{p.a}</span>
              <span className="text-base text-muted-foreground">/</span>
              <span className="text-[hsl(205_75%_38%)]">{p.b}</span>
            </p>
            <p className="text-sm">{p.difference}</p>
            <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-0.5">
              {p.tips.map((t) => <li key={t}>{t}</li>)}
            </ul>
            <Link href={`/alphabet/compare/${encodeURIComponent(pairId(p))}`} className={cn("inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-primary underline underline-offset-2", FOCUS_RING)}>
              Full comparison: makhraj, sifat, ayat
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Counts as dots: filled up to `min`, outlined up to `n` (the optional extra length) */
function CountDots({ n, min = n }: { n: number; min?: number }) {
  return (
    <span className="inline-flex gap-1 justify-center" aria-label={min === n ? `${n} counts` : `${min} to ${n} counts`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={cn("h-2.5 w-2.5 rounded-full", i < min ? "bg-primary" : "border border-primary/60")} />
      ))}
    </span>
  );
}

/** Hold the button for as many counts as the madd lasts; one dot lights per count. */
function HoldTest({ beatMs, disabled, onDone }: { beatMs: number; disabled: boolean; onDone: (counts: number) => void }) {
  const [elapsed, setElapsed] = useState(0);
  const [holding, setHolding] = useState(false);
  const start = useRef(0);
  const raf = useRef<number | null>(null);
  const begin = () => {
    if (disabled || holding) return;
    start.current = performance.now();
    setHolding(true);
    const tick = () => {
      setElapsed(performance.now() - start.current);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const end = () => {
    if (!holding) return;
    if (raf.current) cancelAnimationFrame(raf.current);
    const ms = performance.now() - start.current;
    setElapsed(ms);
    setHolding(false);
    onDone(Math.round((ms / beatMs) * 10) / 10);
  };
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);
  const lit = Math.floor(elapsed / beatMs);
  return (
    <div className="space-y-3" data-testid="hold-test">
      <div className="flex justify-center gap-2" aria-hidden>
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={cn("h-4 w-4 rounded-full transition-colors", i < lit ? "bg-primary" : "bg-muted", holding && i === lit && "ring-2 ring-accent")} />
        ))}
      </div>
      <button
        type="button"
        disabled={disabled}
        onPointerDown={(e) => { e.preventDefault(); begin(); }}
        onPointerUp={end}
        onPointerLeave={end}
        onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); begin(); } }}
        onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); end(); } }}
        data-testid="button-hold"
        className={cn(
          "w-full min-h-[64px] rounded-2xl text-sm font-medium select-none touch-none transition-colors",
          holding ? "bg-accent text-accent-foreground" : "bg-primary text-primary-foreground",
          "disabled:opacity-60",
          FOCUS_RING,
        )}
      >
        {holding ? `Holding… ${(elapsed / beatMs).toFixed(1)}` : disabled ? `You held ${(elapsed / beatMs).toFixed(1)} counts` : "Press and hold, release when the madd ends"}
      </button>
      <p className="text-[11px] text-muted-foreground text-center">One count = {beatMs / 1000}s here, about the time to fold one finger.</p>
    </div>
  );
}

// ---------- Quiz ----------

function Quiz({ track, level, onFinish }: { track: FoundationTrack; level: FoundationLevel; onFinish: (score: number, total: number) => void }) {
  const [qs, setQs] = useState<QuizQuestion[]>(() => buildQuiz(track.id, level));
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const q = qs[i];
  const total = qs.length;
  const playAudio = (path: string) => void new Audio(wordAudioUrl(path)).play().catch(() => {});

  const restart = () => {
    setQs(buildQuiz(track.id, level));
    setI(0);
    setPicked(null);
    setHeld(null);
    setScore(0);
    setDone(false);
  };

  if (done) {
    const passed = score >= passMark(total);
    return (
      <div className="rounded-2xl border bg-background p-5 text-center space-y-3" data-testid="quiz-result">
        {passed ? <Trophy className="h-10 w-10 text-emerald-600 mx-auto" /> : <RotateCcw className="h-10 w-10 text-amber-600 mx-auto" />}
        <p className="font-serif text-2xl text-primary">{score} / {total}</p>
        <p className="text-sm">
          {passed ? "Level cleared. The next level is unlocked." : `You need ${passMark(total)} to pass. Look at the lesson again and try a new quiz.`}
        </p>
        <button type="button" onClick={restart} className={cn("min-h-[44px] px-5 rounded-xl border border-border bg-card text-sm font-medium", FOCUS_RING)}>
          Take a new quiz
        </button>
      </div>
    );
  }
  if (!q) return null;
  return (
    <div className="rounded-2xl border bg-background p-4 space-y-4" data-testid="quiz">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span data-testid="quiz-position">Question {i + 1} of {total}</span>
        <span className="tabular-nums">{score} correct</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full bg-primary transition-[width]" style={{ width: `${(i / total) * 100}%` }} />
      </div>
      <p className="text-base font-medium" data-testid="quiz-prompt">{q.prompt}</p>
      {q.note && <p className="rounded-2xl bg-secondary/60 px-4 py-3 text-sm" data-testid="quiz-note">{q.note}</p>}
      {q.show && <p className="text-center font-letter text-[64px] leading-[1.5]" dir="rtl" lang="ar">{q.show}</p>}
      {q.audio && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => playAudio(q.audio!)}
            data-testid="quiz-play"
            className={cn("min-h-[48px] px-5 rounded-2xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}
          >
            <Volume2 className="h-5 w-5" /> Play the word
          </button>
        </div>
      )}
      {q.hold && (
        <HoldTest
          key={q.id + i}
          beatMs={q.hold.beatMs}
          disabled={held !== null}
          onDone={(c) => {
            setHeld(c);
            if (fitsCounts(c, q.hold!.counts)) setScore((x) => x + 1);
          }}
        />
      )}
      {!q.hold && <div className={cn("grid gap-2", q.options.every((o) => o.arabic) ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-1")} role="radiogroup" aria-label="Answers">
        {q.options.map((o, k) => {
          const state = picked === null ? "idle" : k === q.correct ? "right" : k === picked ? "wrong" : "idle";
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={picked === k}
              disabled={picked !== null}
              onClick={() => {
                setPicked(k);
                if (k === q.correct) setScore((x) => x + 1);
              }}
              data-testid={`quiz-option-${k}`}
              className={cn(
                "min-h-[52px] rounded-2xl border px-3 py-2 text-left transition-colors",
                o.arabic ? cn("text-[30px] text-center leading-[1.4]", [...o.label].length <= 3 ? "font-letter" : "font-quran") : "text-sm",
                state === "right" ? "border-emerald-600 bg-emerald-600/15" : state === "wrong" ? "border-rose-500 bg-rose-500/15" : "border-border bg-card hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              {o.arabic ? o.label : <Mixed text={o.label} />}
            </button>
          );
        })}
      </div>}
      {(picked !== null || held !== null) && (() => {
        const right = q.hold ? fitsCounts(held ?? 0, q.hold.counts) : picked === q.correct;
        return (
        <div className="space-y-3" aria-live="polite">
          <p className={cn("text-sm flex gap-2", right ? "text-emerald-800" : "text-rose-800")} data-testid="quiz-feedback">
            {right ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <XCircle className="h-4 w-4 shrink-0 mt-0.5" />}
            <span>
              {right ? "Right. " : "Not quite. "}
              {q.hold ? `You held ${held} counts. ` : ""}
              <Mixed text={q.explain} />
            </span>
          </p>
          <button
            type="button"
            onClick={() => {
              if (i + 1 >= total) {
                setDone(true);
                onFinish(score, total);
              } else {
                setI(i + 1);
                setPicked(null);
                setHeld(null);
              }
            }}
            data-testid="quiz-next"
            className={cn("min-h-[44px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}
          >
            {i + 1 >= total ? "See my score" : "Next question"} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
        );
      })()}
    </div>
  );
}

// ---------- The level ----------

export default function FoundationLevelPage() {
  const params = useParams<{ track: string; level: string }>();
  const track = trackById(params.track);
  const index = track?.levels.findIndex((l) => l.id === params.level) ?? -1;
  const level = track?.levels[index];
  const store = useFoundation();
  const [step, setStep] = useState<Step>("lesson");
  const [itemIdx, setItemIdx] = useState(0);
  const [wordIdx, setWordIdx] = useState(0);
  const items = useMemo(() => (track && level ? practiceItems(track.id, level) : []), [track, level]);

  // open on the first step not done yet
  useEffect(() => {
    if (!track || !level) return;
    const st = stepsOf(track.id, level, levelProgress(loadFoundation(), track.id, level.id));
    setStep(st.lesson === "todo" ? "lesson" : st.practice === "todo" ? "practice" : "quiz");
    setItemIdx(0);
    window.scrollTo({ top: 0 });
  }, [track, level]);
  useEffect(() => {
    setWordIdx(0);
  }, [itemIdx]);

  if (!track || !level) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-8">
        <Link href="/track" className="text-sm text-primary underline">Learning track</Link>
      </main>
    );
  }
  const p = levelProgress(store, track.id, level.id);
  const st = stepsOf(track.id, level, p);
  const unlocked = levelUnlocked(store, track, index);
  const next = track.levels[index + 1];
  const item = items[itemIdx];

  if (!unlocked) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-8 space-y-3">
        <Link href={`/track?t=${track.id}`} className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground", FOCUS_RING)}>
          <ArrowLeft className="h-4 w-4" /> {track.title} track
        </Link>
        <p className="rounded-2xl border bg-card p-4 text-sm flex gap-2"><Lock className="h-4 w-4" /> Clear the level before this one to unlock it.</p>
      </main>
    );
  }

  const STEPS: Array<[Step, string, typeof BookOpen, string]> = [
    ["lesson", "Lesson", BookOpen, st.lesson],
    ["practice", `Practice ${st.practisedCount}/${st.practiceTotal}`, Mic, st.practice],
    ["quiz", "Quiz", ListChecks, st.quiz],
  ];

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <Link href={`/track?t=${track.id}`} className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> {track.title} track
      </Link>
      <header className="space-y-1">
        <p className="text-xs text-muted-foreground">{track.title} · Level {index + 1} of {track.levels.length}</p>
        <h1 className="font-serif text-2xl text-primary">{level.title}</h1>
        <p className="text-sm text-muted-foreground">{level.subtitle}</p>
      </header>

      {/* Steps */}
      <div role="tablist" aria-label="Level steps" className="grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1">
        {STEPS.map(([s, label, Icon, state]) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={step === s}
            onClick={() => setStep(s)}
            data-testid={`step-tab-${s}`}
            className={cn("min-h-[48px] rounded-xl text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5", step === s ? "bg-card shadow-sm" : "text-muted-foreground", FOCUS_RING)}
          >
            {state === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Icon className="h-4 w-4" />}
            {label}
          </button>
        ))}
      </div>

      {step === "lesson" && (
        <section className="space-y-3" data-testid="level-lesson">
          <Lesson track={track} level={level} />
          <button
            type="button"
            onClick={() => {
              updateLevel(track.id, level.id, (x) => ({ ...x, lesson: true }));
              setStep("practice");
              window.scrollTo({ top: 0 });
            }}
            data-testid="button-lesson-done"
            className={cn("min-h-[48px] px-5 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}
          >
            <Check className="h-4 w-4" /> I've read it: go to practice
          </button>
        </section>
      )}

      {step === "practice" && item && (
        <section className="space-y-3" data-testid="level-practice">
          <p className="text-sm text-muted-foreground">Say a Quran word for each one. You'll only hear about what went wrong on it.</p>
          <ul className="flex flex-wrap gap-2" dir="rtl">
            {items.map((it, k) => {
              const rec = p.practised?.[it.key];
              return (
                <li key={it.key}>
                  <button
                    type="button"
                    onClick={() => setItemIdx(k)}
                    aria-pressed={k === itemIdx}
                    data-testid={`practice-item-${it.key}`}
                    className={cn(
                      "min-h-[48px] min-w-[48px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5",
                      k === itemIdx ? "border-accent ring-2 ring-accent/50" : "border-border",
                      rec ? (rec.clean ? "bg-emerald-600/15" : "bg-amber-500/15") : "bg-card",
                      FOCUS_RING,
                    )}
                    title={rec ? (rec.clean ? "Practised: nothing wrong heard" : "Practised: something to work on") : "Not practised yet"}
                  >
                    <span className={cn("leading-none", it.kind === "madd" ? "font-quran text-sm px-1" : "font-letter text-2xl")}>{it.badge ?? it.letter}</span>
                    {rec && <Check className={cn("h-3.5 w-3.5", rec.clean ? "text-emerald-700" : "text-amber-700")} />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="rounded-3xl border bg-card/90 p-4 space-y-2">
            <p className="text-sm font-semibold">{item.title}{item.partner ? ` (not ${item.partner})` : ""}</p>
            <LetterPractice
              key={item.key}
              letter={item.letter}
              partner={item.partner}
              words={item.words}
              selected={wordIdx}
              onSelect={setWordIdx}
              {...(item.check ? { highlight: item.highlight, check: item.check, subject: item.subject } : {})}
              onResult={(n) =>
                updateLevel(track.id, level.id, (x) => ({
                  ...x,
                  practised: { ...(x.practised ?? {}), [item.key]: { at: new Date().toISOString(), clean: n === 0 || Boolean(x.practised?.[item.key]?.clean) } },
                }))
              }
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {itemIdx < items.length - 1 && (
              <button type="button" onClick={() => setItemIdx(itemIdx + 1)} data-testid="button-practice-next" className={cn("min-h-[44px] px-4 rounded-xl border border-border bg-card text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}>
                Next <ArrowRight className="h-4 w-4" />
              </button>
            )}
            {st.practice === "done" && (
              <button type="button" onClick={() => setStep("quiz")} data-testid="button-go-quiz" className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}>
                Take the quiz <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </section>
      )}

      {step === "quiz" && (
        <section className="space-y-3" data-testid="level-quiz">
          <p className="text-sm text-muted-foreground">
            {QUIZ_LENGTH} questions. Get {passMark(QUIZ_LENGTH)} right to clear the level.
            {p.quiz ? ` Best so far: ${p.quiz.best}/${p.quiz.total}.` : ""}
          </p>
          <Quiz
            track={track}
            level={level}
            onFinish={(score, total) =>
              updateLevel(track.id, level.id, (x) => ({
                ...x,
                quiz: {
                  best: Math.max(score, x.quiz?.best ?? 0),
                  total,
                  passedAt: x.quiz?.passedAt ?? (score >= passMark(total) ? new Date().toISOString() : undefined),
                },
              }))
            }
          />
          {p.quiz?.passedAt && next && (
            <Link href={`/track/${track.id}/${next.id}`} data-testid="link-next-level" className={cn("min-h-[48px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-2", FOCUS_RING)}>
              Next level: {next.title} <ArrowRight className="h-4 w-4" />
            </Link>
          )}
          {p.quiz?.passedAt && !next && (
            <p className="rounded-2xl border border-emerald-600/40 bg-emerald-600/10 p-4 text-sm text-emerald-900" data-testid="track-complete">
              You've cleared every level of the {track.title} track.
            </p>
          )}
        </section>
      )}
    </main>
  );
}
