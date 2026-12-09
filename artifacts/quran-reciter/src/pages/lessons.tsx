import { Link, useRoute } from "wouter";
import { ArrowLeft, ArrowRight, BookMarked, ChevronRight, Info, Lightbulb, Mic, ScanFace } from "lucide-react";
import { useListChapters } from "@workspace/api-client-react";
import { LessonDiagram } from "@/components/lesson-diagram";
import { LESSONS, LESSONS_NOTE, exampleHref, lessonById, type LessonTrick } from "@/lib/lessons";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Entry to the Letters & Makharij explorer, part of the lessons. */
function LettersExplorerCard({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/lessons/letters"
      data-testid="link-letters-explorer"
      className={cn(
        "rounded-2xl border-2 border-accent/50 bg-accent/10 px-4 py-3.5 flex items-center gap-3 hover:bg-accent/15 transition-colors",
        FOCUS_RING,
      )}
    >
      <span className="h-10 w-10 shrink-0 rounded-xl bg-primary text-primary-foreground grid place-items-center">
        <ScanFace className="h-5 w-5" aria-hidden />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-medium text-foreground">Letters &amp; Makharij explorer</span>
        <span className="block text-xs text-muted-foreground">
          {compact
            ? "Tap any letter to see where it comes from, hear it, and compare similar letters."
            : "All the Arabic letters on a diagram of the mouth and throat: where each one comes from, how to say it, and which letters get confused."}
        </span>
      </span>
      <span dir="rtl" lang="ar" className="hidden sm:block font-quran text-lg text-primary shrink-0">
        الحروف والمخارج
      </span>
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
    </Link>
  );
}

const FIRST_LETTER = /^(.[\u064B-\u065F\u0670\u06D6-\u06ED]*)([\s\S]*)$/u;

/** English memory aid: capitalised word starts that stand for a letter are coloured. */
function EnglishTrickCard({ t }: { t: LessonTrick }) {
  const keys = [...(t.initials ?? [])];
  let k = 0;
  const parts = t.phrase.split(/(\s+)/);
  return (
    <li className="rounded-xl border border-dashed bg-background p-3 space-y-2" data-testid="lesson-trick-english">
      <p className="font-serif text-xl leading-snug text-primary">
        {parts.map((w, i) => {
          const key = keys[k];
          if (key && w.startsWith(key[0]) && /^[A-Z]/.test(w)) {
            k += 1;
            return (
              <span key={i}>
                <span className="text-[hsl(30_75%_36%)] font-bold" data-testid="trick-initial">{w[0]}</span>
                {w.slice(1)}
              </span>
            );
          }
          return <span key={i}>{w}</span>;
        })}
      </p>
      {t.initials && t.initials.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {t.initials.map(([letter, meaning], i) => (
            <span key={i} className="inline-flex items-center gap-1.5 rounded-lg bg-accent/15 px-2 py-1 text-xs">
              <span className="font-bold text-[hsl(30_75%_30%)]">{letter}</span>
              <span aria-hidden>=</span>
              <bdi dir="auto" className={/^[\u0600-\u06FF]/.test(meaning) ? "font-quran text-base" : ""}>{meaning}</bdi>
            </span>
          ))}
        </div>
      )}
      {t.letters && (
        <div className="flex flex-wrap items-center gap-1.5" dir="rtl" aria-label="Letters">
          {t.letters.split(" ").map((l, i) => (
            <span key={i} lang="ar" className="font-quran text-lg h-8 min-w-8 px-1.5 grid place-items-center rounded-lg bg-accent/15 text-[hsl(30_75%_30%)]">
              {l}
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-foreground/85">{t.meaning}</p>
      <p className="text-[11px] text-muted-foreground">{t.source}</p>
    </li>
  );
}

/** A memory verse; in first-letter tricks the first letter of each word is coloured. */
function TrickCard({ t }: { t: LessonTrick }) {
  if (t.how === "english") return <EnglishTrickCard t={t} />;
  const words = t.phrase.split(/\s+/);
  return (
    <li className="rounded-xl border bg-background p-3 space-y-2" data-testid="lesson-trick">
      <p dir="rtl" lang="ar" className="mushaf-page font-quran text-[26px] leading-[2] text-right px-3 py-1.5">
        {words.map((w, i) => {
          if (w === "...") return <span key={i} className="mx-3 text-muted-foreground" aria-hidden>✦</span>;
          const m = t.how === "first" ? FIRST_LETTER.exec(w) : null;
          return (
            <span key={i}>
              {m ? (
                <>
                  <span className="text-[hsl(30_75%_36%)] font-bold" data-testid="trick-first-letter">{m[1]}</span>
                  {m[2]}
                </>
              ) : (
                w
              )}
              {i < words.length - 1 ? " " : ""}
            </span>
          );
        })}
      </p>
      {t.letters && (
        <div className="flex flex-wrap items-center gap-1.5" dir="rtl" aria-label="Letters">
          {t.letters.split(" ").map((l, i) => (
            <span key={i} lang="ar" className="font-quran text-lg h-8 min-w-8 px-1.5 grid place-items-center rounded-lg bg-accent/15 text-[hsl(30_75%_30%)]">
              {l}
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-foreground/85">{t.meaning}</p>
      <p className="text-[11px] text-muted-foreground">{t.source}</p>
    </li>
  );
}

function LessonsIndex() {
  return (
    <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-6 pb-16 space-y-5">
      <div className="rise space-y-1">
        <div className="flex items-center gap-2 text-primary">
          <BookMarked className="h-5 w-5 text-accent" aria-hidden />
          <h1 className="font-serif text-2xl tracking-wide" data-testid="heading-lessons">
            Tajweed lessons
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          The rules of reciting the Quran (Hafs 'an 'Asim), one at a time, each with a summary diagram and
          examples you can listen to and recite.
        </p>
      </div>

      <section className="space-y-2" aria-labelledby="explorer-heading">
        <h2 id="explorer-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Letters &amp; Makharij
        </h2>
        <LettersExplorerCard />
      </section>

      <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Lessons</h2>
      <ol className="space-y-2.5" data-testid="list-lessons">
        {LESSONS.map((l) => (
          <li key={l.id}>
            <Link
              href={`/lessons/${l.id}`}
              data-testid={`link-lesson-${l.id}`}
              className={cn(
                "min-h-[64px] rounded-xl border bg-card/85 px-4 py-3 flex items-center gap-3 hover:bg-secondary/75 transition-colors",
                FOCUS_RING,
              )}
            >
              <span className="h-9 w-9 shrink-0 rounded-full bg-primary/10 text-primary text-sm font-semibold grid place-items-center tabular-nums">
                {l.number}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-medium text-foreground">{l.title}</span>
                <span className="block text-xs text-muted-foreground truncate">{l.summary}</span>
              </span>
              <span dir="rtl" lang="ar" className="hidden sm:block font-quran text-lg text-primary shrink-0">
                {l.arabic}
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>

      <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
        <Info className="h-3.5 w-3.5 shrink-0 mt-px" aria-hidden />
        {LESSONS_NOTE}
      </p>
    </main>
  );
}

function LessonPage({ id }: { id: string }) {
  const lesson = lessonById(id);
  const chaptersQ = useListChapters();
  const surahName = (ref: string) => {
    const s = Number(ref.split(":")[0]);
    return chaptersQ.data?.chapters.find((c) => c.id === s)?.nameSimple ?? "Surah";
  };

  if (!lesson) {
    return (
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-6 pb-16 space-y-3">
        <p className="text-sm">This lesson doesn't exist.</p>
        <Link href="/lessons" className="text-sm text-primary underline">
          All lessons
        </Link>
      </main>
    );
  }
  const prev = LESSONS[lesson.number - 2];
  const next = LESSONS[lesson.number];

  return (
    <main className="flex-1 w-full max-w-3xl mx-auto px-4 pt-6 pb-16 space-y-5">
      <Link
        href="/lessons"
        className={cn("inline-flex items-center gap-1.5 text-sm text-primary rounded", FOCUS_RING)}
        data-testid="link-all-lessons"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> All lessons
      </Link>

      <header className="rise space-y-2">
        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
          Lesson {lesson.number} of {LESSONS.length}
        </p>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="font-serif text-2xl text-primary" data-testid="heading-lesson">
            {lesson.title}
          </h1>
          <span dir="rtl" lang="ar" className="font-quran text-2xl text-primary">
            {lesson.arabic}
          </span>
        </div>
        <p className="text-sm text-foreground/90 leading-relaxed">{lesson.summary}</p>
      </header>

      {(lesson.id === "makharij" || lesson.id === "sifat") && <LettersExplorerCard compact />}

      {lesson.diagrams.map((dg, k) => (
        <section
          key={k}
          className="rise rounded-2xl border bg-card/90 p-4 sm:p-5 space-y-3"
          aria-label={dg.type === "flow" ? "Flowchart" : "Mind map"}
        >
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {dg.type === "flow" ? "Flowchart" : "Mind map"}
            {dg.title && <span className="normal-case tracking-normal font-normal"> · {dg.title}</span>}
          </h2>
          <LessonDiagram diagram={dg} />
        </section>
      ))}

      <section className="rise rounded-2xl border bg-card/90 p-4 sm:p-5 space-y-3" aria-labelledby="rules-heading">
        <h2 id="rules-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          The rules
        </h2>
        <ul className="space-y-2">
          {lesson.points.map((p, i) => (
            <li key={i} className="flex gap-2.5 text-sm leading-relaxed">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-accent shrink-0" aria-hidden />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </section>

      {lesson.tricks.length > 0 && (
        <section className="rise rounded-2xl border bg-card/90 p-4 sm:p-5 space-y-3" aria-labelledby="tricks-heading">
          <h2 id="tricks-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground inline-flex items-center gap-1.5">
            <Lightbulb className="h-3.5 w-3.5 text-accent" aria-hidden /> Memory tricks
          </h2>
          {[
            { label: "Classical verses", items: lesson.tricks.filter((t) => t.how !== "english") },
            { label: "In English", items: lesson.tricks.filter((t) => t.how === "english") },
          ]
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <div key={g.label} className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">{g.label}</h3>
                <ul className="grid gap-2.5">
                  {g.items.map((t, i) => (
                    <TrickCard key={i} t={t} />
                  ))}
                </ul>
              </div>
            ))}
        </section>
      )}

      <section className="rise rounded-2xl border bg-card/90 p-4 sm:p-5 space-y-3" aria-labelledby="examples-heading">
        <h2 id="examples-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Examples from the Quran
        </h2>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {lesson.examples.map((ex, i) => (
            <li key={i} className="rounded-xl border bg-background p-3 space-y-2" data-testid={`example-${lesson.id}-${i}`}>
              <p dir="rtl" lang="ar" className="mushaf-page font-quran text-[26px] leading-[1.8] text-right px-3 py-1.5">
                {ex.text}
              </p>
              <p className="text-xs text-foreground/85">{ex.note}</p>
              <Link
                href={exampleHref(lesson, ex)}
                data-testid={`link-example-${lesson.id}-${i}`}
                className={cn(
                  "min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-medium bg-card hover:bg-secondary",
                  FOCUS_RING,
                )}
              >
                <Mic className="h-3.5 w-3.5" aria-hidden /> Listen &amp; recite · {surahName(ex.ref)} {ex.ref}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {lesson.links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {lesson.links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-accent/50 bg-accent/10 px-3.5 text-sm font-medium",
                FOCUS_RING,
              )}
            >
              Practise: {l.label} <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ))}
        </div>
      )}

      <nav className="flex items-center justify-between gap-3 border-t pt-4" aria-label="Lessons">
        {prev ? (
          <Link href={`/lessons/${prev.id}`} className={cn("inline-flex items-center gap-1.5 text-sm text-primary rounded", FOCUS_RING)}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link
            href={`/lessons/${next.id}`}
            data-testid="link-next-lesson"
            className={cn("inline-flex items-center gap-1.5 text-sm font-medium text-primary rounded text-right", FOCUS_RING)}
          >
            {next.title} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </nav>

      <p className="text-[11px] text-muted-foreground">
        Sources: {lesson.sources.join("; ")}. {LESSONS_NOTE}
      </p>
    </main>
  );
}

export default function LessonsPage() {
  const [match, params] = useRoute("/lessons/:id");
  return match && params ? <LessonPage id={params.id} /> : <LessonsIndex />;
}
