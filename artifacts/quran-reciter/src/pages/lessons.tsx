import { Link, useRoute } from "wouter";
import { ArrowLeft, ArrowRight, BookMarked, ChevronRight, Info, Lightbulb, PenLine, ScanFace } from "lucide-react";
import { LessonDiagram, Mixed } from "@/components/lesson-diagram";
import { LessonVerseExample } from "@/components/lesson-verse";
import rawDrills from "@data/drills.json";
import type { DrillConfig } from "@/pages/drill";
import { LESSONS, LESSONS_NOTE, exampleHref, lessonById, type Lesson, type LessonSign, type LessonTrick } from "@/lib/lessons";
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
      <p className="text-xs text-foreground/85">
        <Mixed text={t.meaning} />
      </p>
      <p className="text-[11px] text-muted-foreground">{t.source}</p>
    </li>
  );
}

/** One mushaf sign: the mark, what it tells the reader, and a word that has it. */
function SignCard({ lesson, sign }: { lesson: Lesson; sign: LessonSign }) {
  return (
    <li className="rounded-xl border bg-background/80 p-3 flex gap-3" data-testid="lesson-sign">
      <div
        dir="rtl"
        lang="ar"
        className={cn(
          "mushaf-page shrink-0 grid place-items-center min-w-[64px] h-[64px] px-2 rounded-lg border font-quran leading-none",
          // three letters (the tanween sets) need a smaller size; a lone sign on a tatweel a larger one
          [...sign.shape].length > 5 ? "text-[22px]" : sign.shape.startsWith("\u0640") ? "text-[40px]" : "text-[30px]",
        )}
        aria-hidden
      >
        {sign.shape}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div>
          <p className="text-sm font-semibold text-foreground">{sign.name}</p>
          <p dir="rtl" lang="ar" className="font-quran text-sm text-muted-foreground text-left">
            {sign.arabic}
          </p>
        </div>
        <p className="text-xs text-foreground/85 leading-relaxed">
          <Mixed text={sign.means} />
        </p>
        <Link
          href={exampleHref(lesson, { ref: sign.ref, focus: sign.example, text: sign.example, note: "" })}
          className={cn("flex items-center justify-between gap-2 rounded-lg px-2 py-1 -mx-2 hover:bg-secondary/70", FOCUS_RING)}
          data-testid="link-sign-example"
        >
          <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1" dir="ltr">
            {sign.ref} <ChevronRight className="h-3 w-3" aria-hidden />
          </span>
          <span dir="rtl" lang="ar" className="font-quran text-[24px] leading-[1.9] text-primary">
            {sign.example}
          </span>
        </Link>
      </div>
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
      <p className="text-xs text-foreground/85">
        <Mixed text={t.meaning} />
      </p>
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
        <p className="text-sm text-foreground/90 leading-relaxed">
          <Mixed text={lesson.summary} />
        </p>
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
              <span>
                <Mixed text={p} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      {lesson.signs && lesson.signs.length > 0 && (
        <section className="rise rounded-2xl border bg-card/90 p-4 sm:p-5 space-y-3" aria-labelledby="signs-heading">
          <div className="space-y-1">
            <h2 id="signs-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground inline-flex items-center gap-1.5">
              <PenLine className="h-3.5 w-3.5 text-accent" aria-hidden /> Signs in the mushaf
            </h2>
            <p className="text-xs text-muted-foreground">The small marks the mushaf uses to show how a word is read.</p>
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {lesson.signs.map((sign, i) => (
              <SignCard key={i} lesson={lesson} sign={sign} />
            ))}
          </ul>
        </section>
      )}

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
        <p className="text-xs text-muted-foreground">
          The example is highlighted in each ayah; the letters the rule acts on are coloured. Listen to the ayah
          (the word being recited is followed) or just the example word, then recite it yourself.
        </p>
        <ul className="grid gap-3">
          {lesson.examples.map((ex, i) => (
            <LessonVerseExample key={i} lesson={lesson} ex={ex} index={i} />
          ))}
        </ul>
      </section>

      {(() => {
        const drills = (rawDrills as DrillConfig[]).filter((d) => d.lesson === lesson.id);
        if (drills.length === 0) return null;
        return (
          <section className="rise rounded-2xl border bg-card/90 p-4 sm:p-5 space-y-3" aria-labelledby="drills-heading">
            <h2 id="drills-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Practise this rule
            </h2>
            <ul className="space-y-2">
              {drills.map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/drills/${d.id}`}
                    data-testid={`link-lesson-drill-${d.id}`}
                    className={cn("min-h-[52px] rounded-xl border bg-background px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-secondary/70", FOCUS_RING)}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{d.title_en}</span>
                      <span className="block text-xs text-muted-foreground">
                        {d.surah_name_en} {d.surah}:{d.ayah_start}
                        {d.ayah_end !== d.ayah_start ? `–${d.ayah_end}` : ""}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })()}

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
