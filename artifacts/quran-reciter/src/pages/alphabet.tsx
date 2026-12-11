import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { ArrowLeft, ChevronLeft, ChevronRight, Hand, Languages, Mic, Pause, Play, Volume2 } from "lucide-react";
import { getGetVerseQueryKey, useGetVerse } from "@workspace/api-client-react";
import { MakhrajDiagram } from "@/components/makhraj-diagram";
import { getMakhrajById } from "@/lib/makharij";
import {
  ALPHABET,
  LEVEL_HINT,
  LEVEL_LABEL,
  letterBySlug,
  letterForms,
  markLetter,
  wordAudioUrl,
  type AlphabetLetter,
  type LetterLevel,
} from "@/lib/alphabet";
import { mushafOf, toMushaf } from "@/lib/mushaf";
import { useNearScreen } from "@/lib/use-near-screen";
import { pairOf, pairId } from "@/lib/letter-pairs";
import { PairsGrid } from "@/pages/letter-pairs";
import { HarakatSection } from "@/pages/harakat";
import { LetterPractice } from "@/components/letter-practice";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const LEVEL_STYLE: Record<LetterLevel, string> = {
  easy: "border-emerald-600/40 bg-emerald-600/10 text-emerald-900",
  care: "border-amber-500/50 bg-amber-500/10 text-amber-900",
  new: "border-rose-500/40 bg-rose-500/10 text-rose-900",
};
const LEVEL_DOT: Record<LetterLevel, string> = { easy: "bg-emerald-600", care: "bg-amber-500", new: "bg-rose-500" };

function LevelBadge({ level, className }: { level: LetterLevel; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium", LEVEL_STYLE[level], className)} title={LEVEL_HINT[level]}>
      <span className={cn("h-2 w-2 rounded-full", LEVEL_DOT[level])} aria-hidden />
      {LEVEL_LABEL[level]}
    </span>
  );
}

// One sound at a time on the page
let current: HTMLAudioElement | null = null;
function usePlayer() {
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => { current?.pause(); }, []);
  const play = (id: string, url: string) => {
    current?.pause();
    if (playing === id) return setPlaying(null);
    const a = new Audio(url);
    current = a;
    setPlaying(id);
    a.onended = a.onerror = () => setPlaying((p) => (p === id ? null : p));
    a.play().catch(() => setPlaying(null));
  };
  return { playing, play };
}

/** A word with the letter coloured */
function Marked({ text, letter, className }: { text: string; letter: string; className?: string }) {
  return (
    <span dir="rtl" lang="ar" className={className}>
      {markLetter(text, letter).map((p, i) =>
        p.hit ? (
          <span key={i} className="text-[hsl(30_80%_40%)]">{p.text}</span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  );
}

/** An ayah with the letter coloured, its audio, and a link to practise it */
function AyahWithLetter({ verseKey, letter }: { verseKey: string; letter: string }) {
  const [ref, near] = useNearScreen<HTMLLIElement>();
  const params = { verseKey };
  const q = useGetVerse(params, { query: { enabled: near, queryKey: getGetVerseQueryKey(params), staleTime: Infinity, retry: 1 } });
  const v = q.data;
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = () => {
    const r = v?.recitation;
    if (!r) return;
    if (playing) {
      audio.current?.pause();
      return setPlaying(false);
    }
    current?.pause();
    const a = new Audio(r.audioUrl);
    audio.current = a;
    current = a;
    setPlaying(true);
    const begin = () => {
      a.currentTime = r.timestampFromMs / 1000;
      a.play().catch(() => setPlaying(false));
    };
    a.ontimeupdate = () => a.currentTime * 1000 >= r.timestampToMs && (a.pause(), setPlaying(false));
    a.onended = a.onerror = () => setPlaying(false);
    if (a.readyState >= 1) begin();
    else a.onloadedmetadata = begin;
  };
  const count = v ? v.words.filter((w) => w.charType === "word").reduce((n, w) => n + markLetter(mushafOf(w), letter).filter((p) => p.hit).length, 0) : 0;
  return (
    <li ref={ref} className="rounded-2xl border bg-background p-3.5 space-y-2.5" data-testid={`ayah-${verseKey}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{v ? `${v.chapterNameSimple} ${verseKey}` : verseKey}</span>
        {v && <span className="tabular-nums">{letter} × {count}</span>}
      </div>
      {v ? (
        <p dir="rtl" lang="ar" className="font-quran text-[26px] leading-[2] flex flex-wrap gap-x-2">
          {v.words.filter((w) => w.charType === "word").map((w) => (
            <Marked key={w.position} text={mushafOf(w)} letter={letter} />
          ))}
        </p>
      ) : (
        <div className="h-12 rounded-xl bg-muted animate-pulse" />
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={toggle}
          disabled={!v}
          className={cn("min-h-[40px] px-3.5 rounded-xl border border-border bg-card text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50", FOCUS_RING)}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {playing ? "Pause" : "Listen"}
        </button>
        <Link
          href={`/?verse=${verseKey}`}
          className={cn("min-h-[40px] px-3.5 rounded-xl bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}
        >
          <Mic className="h-3.5 w-3.5" /> Practise this ayah
        </Link>
      </div>
    </li>
  );
}

function Section({ title, children, className, testId }: { title: string; children: React.ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn("rounded-3xl border bg-card/90 p-4 sm:p-5 space-y-3", className)} data-testid={testId}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function LetterPage({ l }: { l: AlphabetLetter }) {
  const { playing, play } = usePlayer();
  const [practiceWord, setPracticeWord] = useState(0);
  useEffect(() => {
    setPracticeWord(0);
  }, [l.letter]);
  const forms = letterForms(l.letter);
  const makhraj = getMakhrajById(l.makhrajId);
  const i = ALPHABET.indexOf(l);
  const prev = ALPHABET[i - 1];
  const next = ALPHABET[i + 1];
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [l.letter]);

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link href="/alphabet" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> All letters
        </Link>
        <div className="flex items-center gap-1">
          {prev && (
            <Link href={`/alphabet/${encodeURIComponent(prev.letter)}`} aria-label={`Previous letter: ${prev.nameEn}`} className={cn("h-10 min-w-10 px-2 rounded-xl border border-border bg-card inline-flex items-center gap-1", FOCUS_RING)}>
              <ChevronLeft className="h-4 w-4" /> <span className="font-letter text-xl">{prev.letter}</span>
            </Link>
          )}
          {next && (
            <Link href={`/alphabet/${encodeURIComponent(next.letter)}`} aria-label={`Next letter: ${next.nameEn}`} className={cn("h-10 min-w-10 px-2 rounded-xl border border-border bg-card inline-flex items-center gap-1", FOCUS_RING)}>
              <span className="font-letter text-xl">{next.letter}</span> <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>

      {/* The letter */}
      <header className="rounded-3xl quran-card text-primary-foreground p-5 sm:p-6 flex flex-wrap items-center gap-5" data-testid="letter-header">
        <span className="font-letter text-[96px] leading-none px-2" dir="rtl" lang="ar">{l.letter}</span>
        <div className="flex-1 min-w-[180px] space-y-2">
          <div>
            <h1 className="font-serif text-3xl">{l.nameEn}</h1>
            <p className="text-primary-foreground/75 text-sm">
              <span className="font-quran text-lg" dir="rtl" lang="ar">{l.nameAr}</span> · sound: <strong className="text-primary-foreground">{l.translit}</strong>
            </p>
          </div>
          <LevelBadge level={l.level} className="bg-primary-foreground/90" />
          <p className="text-xs text-primary-foreground/70">{LEVEL_HINT[l.level]}</p>
          {l.name && (
            <button
              type="button"
              onClick={() => play("name", wordAudioUrl(l.name!.audio))}
              data-testid="button-letter-name"
              className={cn("min-h-[40px] px-3.5 rounded-xl bg-accent text-accent-foreground text-xs font-medium inline-flex items-center gap-2", FOCUS_RING)}
            >
              {playing === "name" ? <Pause className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              Hear its name in the Quran: <span className="font-quran text-base" dir="rtl">{toMushaf(l.name.text)}</span>
            </button>
          )}
          {l.name && <p className="text-[11px] text-primary-foreground/65">{l.name.label} ({l.name.verseKey}, Quran.com word-by-word audio)</p>}
        </div>
      </header>

      {/* Shapes */}
      <Section title="Its shapes" testId="section-forms">
        <div className="grid grid-cols-4 gap-2" dir="ltr">
          {(
            [
              ["Alone", forms.alone],
              ["Start", forms.start],
              ["Middle", forms.middle],
              ["End", forms.end],
            ] as const
          ).map(([label, f]) => (
            <div key={label} className="rounded-2xl border bg-background p-2 text-center">
              <p className="font-letter text-[44px] leading-[1.6]" dir="rtl" lang="ar">{f}</p>
              <p className="text-[11px] text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {l.letter === "ء"
            ? "Hamza sits alone (ء) or on a carrier: أ إ on an alif, ؤ on a waw, ئ on a ya. The carrier is not pronounced; only the hamza is."
            : forms.joinsNext
              ? "Arabic is written right to left, and this letter joins to the letters on both sides."
              : "This letter joins to the letter before it, but never to the letter after it, so the next letter starts fresh."}
          {l.letter === "ت" && " At the end of a word it can also be written ة (ta marbuta), which is read as ه when you stop on it."}
          {l.letter === "ي" && " Without dots at the end of a word (ى) it is read as a long a, not y."}
        </p>
      </Section>

      {/* Sound */}
      <Section title="How it sounds" testId="section-sound">
        <p className="rounded-2xl bg-secondary/60 px-3.5 py-3 text-sm flex gap-2">
          <Languages className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
          <span>{l.english}</span>
        </p>
        <p className="text-xs text-muted-foreground">Hear it in Quran words (tap to play; the letter is coloured):</p>
        <ul className="flex flex-wrap gap-2" dir="rtl">
          {l.words.map((w) => {
            const id = `${w.verseKey}:${w.position}`;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => play(id, wordAudioUrl(w.audio))}
                  data-testid={`word-${id}`}
                  className={cn(
                    "min-h-[56px] rounded-2xl border px-3 py-1.5 inline-flex items-center gap-2.5 transition-colors",
                    playing === id ? "border-accent bg-accent/15" : "border-border bg-background hover:bg-secondary",
                    FOCUS_RING,
                  )}
                >
                  <Marked text={toMushaf(w.text)} letter={l.letter} className="font-quran text-[28px] leading-none" />
                  <span dir="ltr" className="text-[10px] text-muted-foreground inline-flex items-center gap-1">
                    {playing === id ? <Pause className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                    {w.verseKey}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      {/* Makhraj + how it's made */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Section title="Where it comes from (makhraj)" testId="section-makhraj">
          <MakhrajDiagram activeId={l.makhrajId} compact />
          {makhraj && (
            <div className="space-y-1">
              <p className="text-sm font-medium">
                {makhraj.name_en} <span className="font-quran text-base text-muted-foreground" dir="rtl">{makhraj.name_ar}</span>
              </p>
              <p className="text-xs text-muted-foreground">{makhraj.region}</p>
            </div>
          )}
          <Link
            href={`/lessons/letters?letter=${encodeURIComponent(l.letter === "ء" ? "ء" : l.letter)}`}
            className={cn("inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-medium", FOCUS_RING)}
          >
            Compare with its neighbours in Letters & Makharij
          </Link>
        </Section>
        <div className="space-y-4">
          <Section title="How to make it" testId="section-steps">
            <ol className="space-y-2">
              {l.steps.map((s, k) => (
                <li key={k} className="flex gap-2.5 text-sm">
                  <span className="h-6 w-6 shrink-0 rounded-full bg-primary text-primary-foreground grid place-items-center text-xs font-semibold">{k + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </Section>
          <Section title="Feel it" testId="section-feel" className="border-accent/40 bg-secondary/40">
            <p className="text-sm flex gap-2.5">
              <Hand className="h-5 w-5 text-primary shrink-0" aria-hidden />
              <span>{l.feel}</span>
            </p>
          </Section>
        </div>
      </div>

      {/* Mix-ups */}
      {l.confusedWith.length > 0 && (
        <Section title="Don't mix it up with" testId="section-confused">
          <ul className="flex flex-wrap gap-2">
            {l.confusedWith.map((c) => {
              const o = letterBySlug(c);
              return (
                <li key={c}>
                  <Link
                    href={(() => {
                      const pr = pairOf(l.letter, c);
                      return pr ? `/alphabet/compare/${encodeURIComponent(pairId(pr))}` : `/alphabet/${encodeURIComponent(c)}`;
                    })()}
                    className={cn("min-h-[52px] rounded-2xl border border-border bg-background px-3 inline-flex items-center gap-2.5 hover:bg-secondary", FOCUS_RING)}
                  >
                    <span className="font-letter text-[28px] leading-none">{c}</span>
                    {o && (
                      <span className="text-xs">
                        {o.nameEn}
                        <span className="block text-[10px] text-muted-foreground">
                          {pairOf(l.letter, c) ? "Compare the two" : LEVEL_LABEL[o.level]}
                        </span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {/* Practise the letter */}
      <Section title={`Practise ${l.nameEn}`} testId="section-practice">
        <p className="text-xs text-muted-foreground">Pick a word, listen, then say it. You'll only hear about what went wrong on {l.letter}.</p>
        <LetterPractice
          letter={l.letter}
          words={l.words.map((w) => ({ verseKey: w.verseKey, position: w.position, text: w.text, audio: w.audio }))}
          selected={practiceWord}
          onSelect={setPracticeWord}
        />
      </Section>

      {/* In the Quran */}
      <Section title={`${l.nameEn} in the Quran`} testId="section-ayat">
        <ul className="space-y-2.5">
          {l.ayat.map((k) => (
            <AyahWithLetter key={k} verseKey={k} letter={l.letter} />
          ))}
        </ul>
      </Section>
    </main>
  );
}

function AlphabetIndex() {
  const search = useSearch();
  const [tab, setTab] = useState<"letters" | "pairs" | "harakat">(() => {
    const t = new URLSearchParams(search).get("tab");
    return t === "pairs" || t === "harakat" ? t : "letters";
  });
  const [level, setLevel] = useState<LetterLevel | "all">("all");
  const shown = ALPHABET.filter((l) => level === "all" || l.level === level);
  const count = (lv: LetterLevel) => ALPHABET.filter((l) => l.level === lv).length;
  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Languages className="h-5 w-5 text-primary" aria-hidden /> Arabic letters
        </h1>
        <p className="text-sm text-muted-foreground">
          Each letter's shapes, its sound in Quran words, where it comes from, and how to make it. Tagged by how hard it is for English speakers.
        </p>
      </header>

      <div role="tablist" aria-label="Alphabet sections" className="grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1" data-testid="alphabet-tabs">
        {(
          [
            ["letters", "Letters"],
            ["pairs", "Similar letters"],
            ["harakat", "Harakat"],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              window.history.replaceState(null, "", t === "letters" ? window.location.pathname : `?tab=${t}`);
            }}
            data-testid={`tab-${t}`}
            className={cn("min-h-[44px] rounded-xl text-sm font-medium", tab === t ? "bg-card shadow-sm" : "text-muted-foreground", FOCUS_RING)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "harakat" ? (
        <HarakatSection />
      ) : tab === "pairs" ? (
        <>
          <p className="text-sm text-muted-foreground">
            Letters that are easy to mix up: where each comes from, how their qualities differ, short ayat with both, and practice with feedback on each letter.
          </p>
          <PairsGrid />
        </>
      ) : (
      <>
      <div role="radiogroup" aria-label="Filter by difficulty" className="flex flex-wrap gap-2" data-testid="filter-level">
        {(["all", "easy", "care", "new"] as const).map((lv) => (
          <button
            key={lv}
            type="button"
            role="radio"
            aria-checked={level === lv}
            onClick={() => setLevel(lv)}
            className={cn(
              "min-h-[40px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5",
              level === lv ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border",
              FOCUS_RING,
            )}
          >
            {lv !== "all" && <span className={cn("h-2 w-2 rounded-full", LEVEL_DOT[lv])} aria-hidden />}
            {lv === "all" ? `All ${ALPHABET.length}` : `${LEVEL_LABEL[lv]} (${count(lv)})`}
          </button>
        ))}
      </div>
      {level !== "all" && <p className="text-xs text-muted-foreground">{LEVEL_HINT[level]}</p>}

      <ul className="grid grid-cols-4 sm:grid-cols-6 gap-2" dir="rtl" data-testid="grid-letters">
        {shown.map((l) => (
          <li key={l.letter}>
            <Link
              href={`/alphabet/${encodeURIComponent(l.letter)}`}
              data-testid={`tile-${l.letter}`}
              className={cn("relative block rounded-2xl border bg-card/90 px-2 pt-2 pb-2.5 text-center hover:border-accent hover:bg-secondary/60 transition-colors", FOCUS_RING)}
            >
              <span className={cn("absolute top-2 left-2 h-2 w-2 rounded-full", LEVEL_DOT[l.level])} title={LEVEL_LABEL[l.level]} aria-hidden />
              <span className="block font-letter text-[40px] leading-[1.5]" lang="ar">{l.letter}</span>
              <span className="block text-[11px] font-medium" dir="ltr">{l.nameEn}</span>
              <span className="block text-[10px] text-muted-foreground" dir="ltr">{l.translit}</span>
              <span className="sr-only">{LEVEL_LABEL[l.level]}</span>
            </Link>
          </li>
        ))}
      </ul>
      </>
      )}
    </main>
  );
}

export default function AlphabetPage() {
  const { letter } = useParams<{ letter?: string }>();
  const l = letter ? letterBySlug(letter) : null;
  return l ? <LetterPage l={l} /> : <AlphabetIndex />;
}
