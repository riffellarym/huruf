import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { BookmarkPlus, Library, Play, Trash2, Volume2 } from "lucide-react";
import { ChoiceQuiz, type ChoiceQuestion } from "@/components/choice-quiz";
import { VOCAB_CHANGED, buildVocabQuiz, dueWords, loadVocab, masteredCount, removeWord, reviewWord, type VocabQuestion } from "@/lib/vocab";
import { recordActivity } from "@/lib/engagement";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function useVocab() {
  const [v, setV] = useState(loadVocab);
  useEffect(() => {
    const on = () => setV(loadVocab());
    window.addEventListener(VOCAB_CHANGED, on);
    return () => window.removeEventListener(VOCAB_CHANGED, on);
  }, []);
  return v;
}

const play = (url?: string | null) => {
  if (url) void new Audio(url).play().catch(() => {});
};

/** Vocabulary questions as quiz questions, with the word's audio. */
export function vocabToChoice(qs: VocabQuestion[]): ChoiceQuestion[] {
  return qs.map((q) => ({
    id: q.word.id + q.direction,
    prompt:
      q.direction === "meaning" ? (
        <div className="flex items-center justify-center gap-3">
          <span dir="rtl" lang="ar" className="font-quran text-4xl text-primary leading-relaxed">{q.word.mushaf ?? q.word.word}</span>
          {q.word.audioUrl && (
            <button type="button" onClick={() => play(q.word.audioUrl)} aria-label="Listen to the word" className={cn("h-10 w-10 grid place-items-center rounded-full border", FOCUS_RING)}>
              <Volume2 className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : (
        <p className="text-center text-lg font-medium">“{q.word.meaning}”</p>
      ),
    ask: q.direction === "meaning" ? "What does it mean?" : "Which word means this?",
    options: q.options.map((o) => ({ id: o, label: q.direction === "word" ? loadVocab().find((w) => w.word === o)?.mushaf ?? o : o, arabic: q.direction === "word" })),
    answerId: q.answer,
    explain: <>From ayah {q.word.verseKey}.</>,
  }));
}

export function VocabTrack() {
  const words = useVocab();
  const due = dueWords(words);
  const [practising, setPractising] = useState(false);
  const [done, setDone] = useState<{ score: number; total: number } | null>(null);
  const [round, setRound] = useState(0);
  const quiz = useMemo(() => (practising ? buildVocabQuiz(Math.min(8, Math.max(4, due.length))) : []), [practising, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const questions = useMemo(() => vocabToChoice(quiz), [quiz]);

  if (words.length === 0)
    return (
      <section className="rounded-3xl border bg-card/90 p-5 space-y-2 text-sm" data-testid="vocab-empty">
        <p className="font-medium flex items-center gap-2"><Library className="h-4 w-4 text-primary" /> Your word basket is empty</p>
        <p className="text-muted-foreground">
          In Ayah practice, tap a word to hear it and see its meaning, then tap <BookmarkPlus className="inline h-3.5 w-3.5" /> <strong>Save word</strong>.
          Meaning quizzes can add their words too. Saved words come back here to practise, more often the ones you get wrong.
        </p>
        <Link href="/" className="text-primary underline underline-offset-2">Go to Ayah practice</Link>
      </section>
    );

  return (
    <div className="space-y-4" data-testid="vocab-track">
      <section className="rounded-3xl border bg-card/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[180px]">
            <p className="font-medium">My words</p>
            <p className="text-xs text-muted-foreground" data-testid="vocab-summary">
              {words.length} saved · {due.length} to practise today · {masteredCount(words)} learned well
            </p>
          </div>
          {!practising && (
            <button
              type="button"
              disabled={words.length < 2}
              onClick={() => {
                setDone(null);
                setPractising(true);
                setRound((r) => r + 1);
              }}
              className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50", FOCUS_RING)}
              data-testid="button-practise-words"
            >
              <Play className="h-4 w-4" /> {due.length ? `Practise ${Math.min(8, Math.max(4, due.length))} words` : "Practise anyway"}
            </button>
          )}
        </div>
        {words.length < 2 && <p className="text-xs text-muted-foreground">Save at least 2 words to start practising.</p>}
        {practising && questions.length > 0 && (
          <ChoiceQuiz
            key={round}
            questions={questions}
            onAnswer={(q, ok) => {
              const qq = quiz.find((x) => x.word.id + x.direction === q.id);
              if (qq) reviewWord(qq.word.id, ok);
            }}
            onDone={(score, total) => {
              recordActivity("words-review");
              setDone({ score, total });
              setPractising(false);
            }}
          />
        )}
        {done && (
          <p className="text-sm rounded-xl bg-emerald-50 border border-emerald-600/30 px-3 py-2" data-testid="vocab-done">
            {done.score}/{done.total} right. Words you missed will come back sooner.
          </p>
        )}
      </section>

      <section className="rounded-3xl border bg-card/90 p-5 space-y-2">
        <h3 className="text-sm font-semibold">All words</h3>
        <ul className="divide-y" data-testid="vocab-list">
          {[...words].reverse().map((w) => (
            <li key={w.id} className="py-2.5 flex items-center gap-3">
              <button type="button" onClick={() => play(w.audioUrl)} disabled={!w.audioUrl} aria-label={`Listen to ${w.meaning}`} className={cn("h-9 w-9 shrink-0 grid place-items-center rounded-full border disabled:opacity-40", FOCUS_RING)}>
                <Volume2 className="h-4 w-4" />
              </button>
              <span dir="rtl" lang="ar" className="font-quran text-2xl text-primary w-28 text-right shrink-0">{w.mushaf ?? w.word}</span>
              <span className="flex-1 min-w-0 text-sm">
                {w.meaning}
                <span className="block text-[11px] text-muted-foreground">Ayah {w.verseKey}</span>
              </span>
              <span className="flex gap-0.5" aria-label={`Learned ${w.box} of 4`} title={`Learned ${w.box} of 4`}>
                {[1, 2, 3, 4].map((n) => (
                  <span key={n} className={cn("h-2 w-2 rounded-full", n <= w.box ? "bg-emerald-600" : "bg-muted")} />
                ))}
              </span>
              <button type="button" onClick={() => removeWord(w.id)} aria-label={`Remove ${w.meaning}`} className={cn("h-9 w-9 shrink-0 grid place-items-center rounded-full text-muted-foreground hover:bg-secondary", FOCUS_RING)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
