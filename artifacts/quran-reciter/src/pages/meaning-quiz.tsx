import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import { useQueries } from "@tanstack/react-query";
import { ArrowLeft, BookmarkPlus, Check, Lightbulb, Loader2, RotateCcw } from "lucide-react";
import { getGetVerseQueryKey, getVerse, type VerseDetail, type VerseWord } from "@workspace/api-client-react";
import { ChoiceQuiz, type ChoiceQuestion } from "@/components/choice-quiz";
import { LESSONS, lessonVerses } from "@/lib/track";
import { loadMeaning, meaningPassMark, saveMeaning } from "@/lib/meaning-quiz";
import { celebrate, recordActivity } from "@/lib/engagement";
import { addWord, hasWord, vocabId } from "@/lib/vocab";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};
const mushaf = (v: VerseDetail) => v.words.filter((w) => w.charType === "word").map((w) => w.textMushaf ?? w.textUthmani).join(" ");
const wordsOf = (v: VerseDetail) => v.words.filter((w) => w.charType === "word" && w.translation);
// little words whose meaning isn't worth a question
const SMALL = /^\(?(the|a|and|of|in|to|is|it|he|from|on|for|by|with|not|that|who|which|or|indeed|so|then)\)?$/i;

export function buildMeaningQuestions(verses: VerseDetail[], others: VerseDetail[]) {
  const pool = [...verses, ...others].filter((v) => v.translationText);
  const qs: Array<ChoiceQuestion & { word?: VerseWord; verse: VerseDetail }> = [];
  for (const v of verses) {
    if (!v.translationText) continue;
    const wrong = shuffle(pool.filter((x) => x.verseKey !== v.verseKey)).slice(0, 3);
    qs.push({
      id: `ayah-${v.verseKey}`,
      verse: v,
      prompt: (
        <p dir="rtl" lang="ar" className="font-quran text-2xl leading-[2.1] text-right text-primary">
          {mushaf(v)}
        </p>
      ),
      ask: "What does this ayah mean?",
      options: shuffle([v, ...wrong]).map((x) => ({ id: x.verseKey, label: x.translationText! })),
      answerId: v.verseKey,
      explain: <>Ayah {v.verseKey}.</>,
    });
  }
  // a few key words, from different ayat
  const candidates = shuffle(verses.flatMap((v) => wordsOf(v).filter((w) => !SMALL.test(w.translation!.trim())).map((w) => ({ v, w }))));
  const used = new Set<string>();
  for (const { v, w } of candidates) {
    if (qs.filter((q) => q.word).length >= Math.min(3, Math.max(2, Math.ceil(verses.length / 2)))) break;
    if (used.has(v.verseKey) || used.has(w.textUthmani)) continue;
    used.add(v.verseKey);
    used.add(w.textUthmani);
    const meanings = [...new Set(pool.flatMap(wordsOf).map((x) => x.translation!).filter((m) => m !== w.translation && !SMALL.test(m.trim())))];
    qs.push({
      id: `word-${v.verseKey}-${w.position}`,
      verse: v,
      word: w,
      prompt: (
        <div className="text-center space-y-1">
          <p dir="rtl" lang="ar" className="font-quran text-4xl text-primary leading-relaxed">{w.textMushaf ?? w.textUthmani}</p>
          <p className="text-xs text-muted-foreground">A word from ayah {v.verseKey}</p>
        </div>
      ),
      ask: "What does this word mean?",
      options: shuffle([w.translation!, ...shuffle(meanings).slice(0, 3)]).map((m) => ({ id: m, label: m })),
      answerId: w.translation!,
      explain: v.translationText ? <>The ayah: “{v.translationText}”</> : undefined,
    });
  }
  return shuffle(qs);
}

export default function MeaningQuizPage() {
  const { surah: s } = useParams<{ surah: string }>();
  const surah = Number(s);
  const li = LESSONS.findIndex((l) => l.surah === surah);
  const lesson = LESSONS[li];
  const other = LESSONS[li + 1] ?? LESSONS[li - 1];
  const keys = lesson ? lessonVerses(lesson) : [];
  const otherKeys = other ? lessonVerses(other) : [];

  const results = useQueries({
    queries: [...keys, ...otherKeys].map((verseKey) => ({
      queryKey: getGetVerseQueryKey({ verseKey }),
      queryFn: () => getVerse({ verseKey }),
      staleTime: Infinity,
      retry: 1,
    })),
  });
  const loading = results.some((r) => r.isLoading);
  const failed = results.slice(0, keys.length).some((r) => r.isError);
  const verses = results.slice(0, keys.length).map((r) => r.data).filter(Boolean) as VerseDetail[];
  const others = results.slice(keys.length).map((r) => r.data).filter(Boolean) as VerseDetail[];

  const [round, setRound] = useState(0);
  const questions = useMemo(
    () => (loading || failed ? [] : buildMeaningQuestions(verses, others)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, failed, round],
  );
  const [result, setResult] = useState<{ score: number; total: number } | null>(null);
  const [saved, setSaved] = useState(false);
  const prev = loadMeaning()[surah];

  if (!lesson) return <main className="max-w-2xl mx-auto px-4 pt-6">This lesson doesn't exist.</main>;
  const quizWords = questions.filter((q) => (q as { word?: VerseWord }).word) as Array<ChoiceQuestion & { word: VerseWord; verse: VerseDetail }>;

  return (
    <main className="max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4 w-full">
      <Link href="/track" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground", FOCUS_RING)}>
        <ArrowLeft className="h-4 w-4" /> Learning track
      </Link>
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-primary" aria-hidden /> Meaning quiz: {lesson.nameSimple}{" "}
          <span className="font-quran text-lg text-accent" lang="ar">{lesson.nameArabic}</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Do you know what you recite? Pick the meaning of each ayah and of a few key words. Pass with {questions.length ? meaningPassMark(questions.length) : "80%"} right
          {questions.length ? ` out of ${questions.length}` : ""}.
          {prev?.passedAt && " You've passed this one before."}
        </p>
      </header>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading the ayat…</p>
      ) : failed ? (
        <p className="rounded-2xl border bg-card p-4 text-sm">The ayat couldn't load. Check your connection and try again.</p>
      ) : result ? (
        <section className="rounded-3xl border bg-card/90 p-5 space-y-3 text-center" data-testid="meaning-result">
          <p className="font-serif text-4xl text-primary">{result.score}/{result.total}</p>
          <p className={cn("font-medium", result.score >= meaningPassMark(result.total) ? "text-emerald-800" : "text-foreground")}>
            {result.score >= meaningPassMark(result.total) ? "Passed. You understand what you recite." : `Almost: ${meaningPassMark(result.total)} needed to pass.`}
          </p>
          {quizWords.length > 0 && (
            <div className="rounded-2xl bg-secondary/50 p-3 text-left space-y-2">
              <p className="text-xs font-medium">Words from this quiz</p>
              <ul className="flex flex-wrap gap-2">
                {quizWords.map((q) => (
                  <li key={q.id} className="rounded-xl bg-card border px-2.5 py-1.5 text-xs">
                    <span className="font-quran text-base ml-1" dir="rtl">{q.word.textMushaf ?? q.word.textUthmani}</span> {q.word.translation}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={saved}
                onClick={() => {
                  for (const q of quizWords)
                    addWord({ verseKey: q.verse.verseKey, position: q.word.position, word: q.word.textUthmani, mushaf: q.word.textMushaf, meaning: q.word.translation, translit: q.word.transliteration, audioUrl: q.word.audioUrl });
                  setSaved(true);
                }}
                className={cn("min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60", FOCUS_RING)}
                data-testid="button-save-quiz-words"
              >
                {saved || quizWords.every((q) => hasWord(vocabId(q.verse.verseKey, q.word.position))) ? (
                  <><Check className="h-3.5 w-3.5" /> In My words</>
                ) : (
                  <><BookmarkPlus className="h-3.5 w-3.5" /> Save these words to My words</>
                )}
              </button>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setSaved(false);
                setRound((r) => r + 1);
              }}
              className={cn("min-h-[44px] px-4 rounded-xl border text-sm inline-flex items-center gap-1.5", FOCUS_RING)}
            >
              <RotateCcw className="h-4 w-4" /> Try again
            </button>
            <Link href="/track" className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm inline-flex items-center", FOCUS_RING)}>
              Back to the track
            </Link>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border bg-card/90 p-5">
          <ChoiceQuiz
            key={round}
            questions={questions}
            onDone={(score, total) => {
              const firstPass = saveMeaning(surah, score, total);
              if (score >= meaningPassMark(total)) {
                recordActivity("meaning");
                if (firstPass) celebrate({ kind: "progress", title: "Meaning quiz passed", body: `You understand ${lesson.nameSimple}. Mabrook!` });
              } else recordActivity("quiz");
              setResult({ score, total });
            }}
          />
        </section>
      )}
    </main>
  );
}
