import { useState, type ReactNode } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ChoiceQuestion {
  id: string;
  prompt: ReactNode;
  /** What the options are, read before them (e.g. "Which meaning?") */
  ask?: string;
  options: Array<{ id: string; label: ReactNode; arabic?: boolean }>;
  answerId: string;
  explain?: ReactNode;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** One question at a time, with the answer and a short explanation straight after each pick. */
export function ChoiceQuiz({
  questions,
  onAnswer,
  onDone,
  doneLabel = "See result",
  compact = false,
}: {
  questions: ChoiceQuestion[];
  onAnswer?: (q: ChoiceQuestion, correct: boolean) => void;
  onDone: (score: number, total: number) => void;
  doneLabel?: string;
  compact?: boolean;
}) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const q = questions[i];
  if (!q) return null;
  const answered = picked !== null;
  const last = i === questions.length - 1;

  const pick = (id: string) => {
    if (answered) return;
    setPicked(id);
    const ok = id === q.answerId;
    if (ok) setScore((s) => s + 1);
    onAnswer?.(q, ok);
  };
  const next = () => {
    if (last) {
      onDone(score, questions.length);
      return;
    }
    setI((n) => n + 1);
    setPicked(null);
  };

  return (
    <div className="space-y-3" data-testid="choice-quiz">
      <div className="flex items-center gap-2" aria-hidden>
        {questions.map((x, n) => (
          <span key={x.id} className={cn("h-1.5 flex-1 rounded-full", n < i || (n === i && answered) ? "bg-primary" : "bg-muted")} />
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Question {i + 1} of {questions.length}
      </p>
      <div className={cn("rounded-2xl bg-secondary/50", compact ? "p-3" : "p-4")} data-testid="quiz-prompt">
        {q.prompt}
      </div>
      {q.ask && <p className="text-sm font-medium">{q.ask}</p>}
      <div role="radiogroup" aria-label={q.ask ?? "Answers"} className="grid gap-2">
        {q.options.map((o) => {
          const isAnswer = o.id === q.answerId;
          const isPicked = o.id === picked;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={isPicked}
              disabled={answered}
              onClick={() => pick(o.id)}
              data-testid="quiz-option"
              data-correct={answered && isAnswer ? "true" : undefined}
              dir={o.arabic ? "rtl" : undefined}
              className={cn(
                "min-h-[48px] rounded-xl border px-3.5 py-2.5 text-sm flex items-center gap-2 transition-colors disabled:cursor-default",
                o.arabic ? "text-right justify-between" : "text-left",
                !answered && "border-border bg-card hover:border-primary/50",
                answered && isAnswer && "border-emerald-600/60 bg-emerald-50 text-emerald-950",
                answered && isPicked && !isAnswer && "border-rose-500/60 bg-rose-50 text-rose-950",
                answered && !isAnswer && !isPicked && "border-border bg-card opacity-60",
                FOCUS_RING,
              )}
            >
              <span className={cn("flex-1", o.arabic && "font-quran text-xl leading-loose")}>{o.label}</span>
              {answered && isAnswer && <Check className="h-4 w-4 text-emerald-700 shrink-0" aria-label="Right answer" />}
              {answered && isPicked && !isAnswer && <X className="h-4 w-4 text-rose-700 shrink-0" aria-label="Your answer" />}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="space-y-2" aria-live="polite">
          <p className={cn("text-sm font-medium", picked === q.answerId ? "text-emerald-800" : "text-rose-800")} data-testid="quiz-feedback">
            {picked === q.answerId ? "Right!" : "Not quite."}
          </p>
          {q.explain && <div className="text-sm text-muted-foreground">{q.explain}</div>}
          <button
            type="button"
            onClick={next}
            className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5", FOCUS_RING)}
            data-testid="quiz-next"
            autoFocus
          >
            {last ? doneLabel : "Next"} <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
