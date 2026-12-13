import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Bell, BookOpen, Check, Clock, Flame, Play, Sparkles, Timer, Volume2, Zap } from "lucide-react";
import { ChoiceQuiz, type ChoiceQuestion } from "@/components/choice-quiz";
import { useStreak } from "@/components/celebrations";
import { vocabToChoice } from "@/components/vocab-track";
import { Lesson } from "@/pages/foundation-level";
import { FLASH_SECONDS, flashItems, planFlash, type FlashItem, type FlashPlan } from "@/lib/flash";
import { updateLevel } from "@/lib/foundation-tracks";
import { wordAudioUrl } from "@/lib/alphabet";
import { reviewWord } from "@/lib/vocab";
import { recordActivity } from "@/lib/engagement";
import { loadReminder } from "@/lib/reminders";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function toChoice(items: FlashItem[]): ChoiceQuestion[] {
  return items.map((it, n) => {
    if (it.kind === "vocab") return { ...vocabToChoice([it.q])[0]!, id: `v${n}` };
    const q = it.q;
    return {
      id: `f${n}`,
      prompt: (
        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{it.track.title} · {it.level.title}</p>
          <p className="font-medium">{q.prompt}</p>
          {q.show && <p dir="rtl" className="font-letter text-5xl text-primary text-center leading-[1.5]">{q.show}</p>}
          {q.note && <p className="text-sm text-muted-foreground">{q.note}</p>}
          {q.audio && (
            <button
              type="button"
              onClick={() => void new Audio(wordAudioUrl(q.audio!)).play().catch(() => {})}
              className={cn("min-h-[40px] px-3 rounded-xl border bg-card text-sm inline-flex items-center gap-1.5", FOCUS_RING)}
            >
              <Volume2 className="h-4 w-4" /> Listen
            </button>
          )}
        </div>
      ),
      options: q.options.map((o, i) => ({ id: String(i), label: o.label, arabic: o.arabic })),
      answerId: String(q.correct),
      explain: q.explain,
    };
  });
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

export default function FlashPage() {
  const [plan, setPlan] = useState<FlashPlan>(planFlash);
  const [phase, setPhase] = useState<"intro" | "lesson" | "practice" | "done">("intro");
  const [left, setLeft] = useState(FLASH_SECONDS);
  const [stats, setStats] = useState({ answered: 0, right: 0, lesson: false });
  const [round, setRound] = useState(0);
  const items = useMemo(() => (phase === "intro" ? [] : flashItems(plan)), [plan, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const questions = useMemo(() => toChoice(items), [items]);
  const finished = useRef(false);
  const streak = useStreak();

  // the clock runs from start to the summary
  useEffect(() => {
    if (phase !== "lesson" && phase !== "practice") return;
    const t = window.setInterval(() => setLeft((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [phase]);
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    recordActivity("flash");
    setPhase("done");
  };
  useEffect(() => {
    if (left <= 0 && (phase === "lesson" || phase === "practice")) finish();
  }, [left, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    finished.current = false;
    setLeft(FLASH_SECONDS);
    setStats({ answered: 0, right: 0, lesson: false });
    setRound((r) => r + 1);
    setPhase(plan.lesson ? "lesson" : "practice");
  };

  const pct = Math.max(0, left / FLASH_SECONDS);
  const clock = (phase === "lesson" || phase === "practice") && (
    <div className="sticky top-2 z-20 rounded-2xl border bg-card/95 backdrop-blur px-4 py-2.5 flex items-center gap-3" role="timer" aria-live="off" data-testid="flash-clock">
      <Timer className={cn("h-4 w-4", left <= 30 ? "text-rose-600" : "text-primary")} aria-hidden />
      <span className={cn("font-mono text-lg tabular-nums", left <= 30 && "text-rose-700")} aria-label={`${mmss(left)} left`}>{mmss(left)}</span>
      <span className="h-2 flex-1 rounded-full bg-muted overflow-hidden" aria-hidden>
        <span className="block h-full bg-primary transition-[width] duration-1000 ease-linear" style={{ width: `${pct * 100}%` }} />
      </span>
      <button type="button" onClick={finish} className={cn("text-xs text-muted-foreground underline underline-offset-2", FOCUS_RING)} data-testid="flash-stop">
        End
      </button>
    </div>
  );

  return (
    <main className="max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4 w-full">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Zap className="h-5 w-5 text-accent" aria-hidden /> 5-minute session
        </h1>
        {phase === "intro" && <p className="text-sm text-muted-foreground">As much as five minutes allows, picked from where you are.</p>}
      </header>

      {phase === "intro" && (
        <section className="rounded-3xl border bg-card/90 p-5 space-y-4" data-testid="flash-intro">
          <div className="flex items-start gap-3">
            <span className="h-11 w-11 rounded-2xl bg-primary text-accent grid place-items-center shrink-0">
              {plan.mode === "lesson" ? <BookOpen className="h-5 w-5" /> : plan.mode === "both" ? <Sparkles className="h-5 w-5" /> : <Check className="h-5 w-5" />}
            </span>
            <div>
              <p className="font-medium" data-testid="flash-mode">
                {plan.mode === "lesson" ? "Today: a new lesson" : plan.mode === "both" ? "Today: a new lesson and practice" : "Today: practice"}
              </p>
              <p className="text-sm text-muted-foreground">{plan.summary ? `You'll get ${plan.summary}.` : "You'll start with the first letters."}</p>
            </div>
          </div>
          <button type="button" onClick={start} className={cn("w-full min-h-[52px] rounded-2xl bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2", FOCUS_RING)} data-testid="flash-start">
            <Play className="h-4 w-4" /> Start · 5:00
          </button>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-amber-600" /> {streak.doneToday ? `Your streak is ${streak.current} days, already safe today.` : "Finishing it keeps your daily streak."}
          </p>
        </section>
      )}

      {clock}

      {phase === "lesson" && plan.lesson && (
        <section className="rounded-3xl border bg-card/90 p-5 space-y-4" data-testid="flash-lesson">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">New lesson · {plan.lesson.track.title}</p>
            <h2 className="font-serif text-xl text-primary">{plan.lesson.level.title}</h2>
            <p className="text-sm text-muted-foreground">{plan.lesson.level.subtitle}</p>
          </div>
          <Lesson track={plan.lesson.track} level={plan.lesson.level} />
          <button
            type="button"
            onClick={() => {
              updateLevel(plan.lesson!.track.id, plan.lesson!.level.id, (p) => ({ ...p, lesson: true }));
              setStats((s) => ({ ...s, lesson: true }));
              setPhase("practice");
            }}
            className={cn("w-full min-h-[48px] rounded-2xl bg-primary text-primary-foreground font-medium", FOCUS_RING)}
            data-testid="flash-lesson-done"
          >
            I've read it: practise it
          </button>
        </section>
      )}

      {phase === "practice" &&
        (questions.length ? (
          <section className="rounded-3xl border bg-card/90 p-5">
            <ChoiceQuiz
              key={round}
              compact
              questions={questions}
              doneLabel="Finish"
              onAnswer={(q, ok) => {
                setStats((s) => ({ ...s, answered: s.answered + 1, right: s.right + (ok ? 1 : 0) }));
                const it = items[questions.indexOf(q)];
                if (it?.kind === "vocab") reviewWord(it.q.word.id, ok);
              }}
              onDone={finish}
            />
          </section>
        ) : (
          <p className="rounded-2xl border bg-card p-4 text-sm">Nothing to practise yet. Read your first lesson in the Learning track.</p>
        ))}

      {phase === "done" && (
        <section className="rounded-3xl border bg-card/90 p-6 space-y-4 text-center" data-testid="flash-done">
          <span className="mx-auto h-14 w-14 rounded-2xl bg-amber-400 text-amber-950 grid place-items-center"><Flame className="h-7 w-7" /></span>
          <div>
            <p className="font-serif text-2xl text-primary">{left > 0 ? "Done early" : "Time's up"}</p>
            <p className="text-sm text-muted-foreground flex items-center justify-center gap-1.5">
              <Clock className="h-3.5 w-3.5" /> {mmss(FLASH_SECONDS - Math.max(0, left))} of practice
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-secondary/60 py-3">
              <dd className="font-serif text-2xl text-primary" data-testid="flash-answered">{stats.answered}</dd>
              <dt className="text-[11px] text-muted-foreground">questions</dt>
            </div>
            <div className="rounded-2xl bg-secondary/60 py-3">
              <dd className="font-serif text-2xl text-primary">{stats.answered ? Math.round((stats.right / stats.answered) * 100) : 0}%</dd>
              <dt className="text-[11px] text-muted-foreground">right</dt>
            </div>
            <div className="rounded-2xl bg-secondary/60 py-3">
              <dd className="font-serif text-2xl text-primary">{streak.current}</dd>
              <dt className="text-[11px] text-muted-foreground">day streak</dt>
            </div>
          </dl>
          {stats.lesson && <p className="text-sm">New lesson read: {plan.lesson?.level.title}. Its quiz is waiting in the Learning track.</p>}
          {!loadReminder().enabled && (
            <p className="text-sm rounded-2xl bg-secondary/60 px-3 py-2.5 flex flex-wrap items-center justify-center gap-x-2" data-testid="flash-reminder-cta">
              <Bell className="h-4 w-4 text-primary" aria-hidden /> Want a nudge tomorrow?
              <Link href="/achievements#reminders" className="text-primary underline underline-offset-2 font-medium">Set a daily reminder</Link>
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPlan(planFlash());
                setPhase("intro");
              }}
              className={cn("min-h-[44px] px-4 rounded-xl border text-sm", FOCUS_RING)}
              data-testid="flash-again"
            >
              Another 5 minutes
            </button>
            <Link href="/track" className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm inline-flex items-center", FOCUS_RING)}>
              Learning track
            </Link>
          </div>
        </section>
      )}
    </main>
  );
}
