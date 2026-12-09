import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Loader2, Mic, Pause, Play, Volume2 } from "lucide-react";
import { getGetVerseQueryKey, useGetVerse } from "@workspace/api-client-react";
import { findTargetIndexes } from "@/lib/challenges";
import { exampleHref, type Lesson, type LessonExample } from "@/lib/lessons";
import { tajweedCategory, type TajweedCategory } from "@/lib/tajweed";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Which tajweed colours show the rule a lesson teaches. Lessons not listed highlight the whole word. */
const LESSON_COLOURS: Record<string, TajweedCategory[]> = {
  noon: ["ghunnah", "silent"],
  meem: ["ghunnah"],
  ghunnah: ["ghunnah"],
  lam: ["silent"],
  qalqalah: ["qalqalah"],
  madd: ["madd6", "madd45", "madd246", "madd2"],
  idgham: ["silent", "ghunnah"],
  tafkhim: ["tafkhim"],
};

// One example plays at a time across the page.
let stopCurrent: (() => void) | null = null;
function claimAudio(stop: () => void) {
  stopCurrent?.();
  stopCurrent = stop;
}

/** Load a card's verse only when it scrolls near the screen. */
function useNearScreen<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), {
      rootMargin: "300px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near] as const;
}

type Parts = Array<{ text: string; rule: string | null }> | undefined;

/** The example word: only the letters the lesson is about take their tajweed colour. */
const hasRuleLetters = (parts: Parts, colours: TajweedCategory[]) =>
  Boolean(parts?.some((p) => {
    const c = tajweedCategory(p.rule);
    return c !== null && colours.includes(c);
  }));

/** The example word: only the letters the lesson is about take their tajweed colour. If no
 * example word has such letters, the whole word is coloured instead (`wholeWord`). */
function FocusWord({ text, parts, colours, wholeWord }: { text: string; parts: Parts; colours: TajweedCategory[]; wholeWord: boolean }) {
  if (!parts || !hasRuleLetters(parts, colours)) {
    return <span className={wholeWord ? "text-[hsl(30_75%_34%)]" : undefined}>{text}</span>;
  }
  return (
    <>
      {parts.map((p, i) => {
        const c = tajweedCategory(p.rule);
        return c && colours.includes(c) ? (
          <span key={i} className={`tj tj-${c} font-bold`} data-testid="focus-rule-letters">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        );
      })}
    </>
  );
}

export function LessonVerseExample({ lesson, ex, index }: { lesson: Lesson; ex: LessonExample; index: number }) {
  const [boxRef, near] = useNearScreen<HTMLLIElement>();
  const params = { verseKey: ex.ref };
  const q = useGetVerse(params, {
    query: { enabled: near, queryKey: getGetVerseQueryKey(params), staleTime: Infinity, retry: 1 },
  });
  const verse = q.data;
  const colours = LESSON_COLOURS[lesson.id] ?? [];

  const focus = useMemo(() => {
    const set = new Set<number>();
    if (!verse) return set;
    const spoken = verse.words.filter((w) => w.charType === "word");
    for (const i of findTargetIndexes(spoken.map((w) => w.textUthmani), [ex.focus])) {
      const w = spoken[i];
      if (w) set.add(w.position);
    }
    return set;
  }, [verse, ex.focus]);

  // --- audio: the ayah (Al-Husary, with the current word followed) or just the example word
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [playing, setPlaying] = useState<"ayah" | "word" | null>(null);
  const [current, setCurrent] = useState<number | null>(null);

  const stop = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
    setCurrent(null);
  };
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const playAyah = () => {
    const r = verse?.recitation;
    if (!r) return;
    if (playing === "ayah") return stop();
    claimAudio(stop);
    stop();
    const a = new Audio(r.audioUrl);
    audioRef.current = a;
    setPlaying("ayah");
    const tick = () => {
      if (audioRef.current !== a) return;
      const ms = a.currentTime * 1000;
      if (ms >= r.timestampToMs || a.ended) return stop();
      const seg = r.segments.find((s) => ms >= s.startMs && ms < s.endMs);
      setCurrent(seg ? seg.wordPosition : null);
      rafRef.current = requestAnimationFrame(tick);
    };
    const begin = () => {
      a.currentTime = r.timestampFromMs / 1000;
      a.play()
        .then(() => (rafRef.current = requestAnimationFrame(tick)))
        .catch(stop);
    };
    a.onerror = stop;
    if (a.readyState >= 1) begin();
    else a.onloadedmetadata = begin;
  };

  const focusWords = verse?.words.filter((w) => focus.has(w.position) && w.audioUrl) ?? [];
  const anyRuleLetters = (verse?.words ?? []).some((w) => focus.has(w.position) && hasRuleLetters(w.tajweed, colours));
  const playWord = () => {
    if (playing === "word") return stop();
    if (focusWords.length === 0) return;
    claimAudio(stop);
    stop();
    setPlaying("word");
    const queue = [...focusWords];
    const next = () => {
      const w = queue.shift();
      if (!w || !w.audioUrl) return stop();
      const a = new Audio(w.audioUrl);
      audioRef.current = a;
      setCurrent(w.position);
      a.onended = () => audioRef.current === a && next();
      a.onerror = stop;
      a.play().catch(stop);
    };
    next();
  };

  return (
    <li ref={boxRef} className="rounded-xl border bg-background p-3 sm:p-4 space-y-2.5" data-testid={`example-${lesson.id}-${index}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          {verse ? `${verse.chapterNameSimple} ${ex.ref}` : ex.ref}
        </p>
        {verse && (
          <span dir="rtl" lang="ar" className="font-quran text-sm text-muted-foreground">
            {verse.chapterNameArabic}
          </span>
        )}
      </div>

      <p
        dir="rtl"
        lang="ar"
        className="mushaf-page font-quran text-[26px] sm:text-[28px] leading-[2.1] text-right px-3 py-2"
        data-testid={`example-verse-${lesson.id}-${index}`}
      >
        {verse ? (
          verse.words.map((w) => {
            if (w.charType === "end") {
              return (
                <span key={w.id} className="inline-grid place-items-center mx-1 h-8 min-w-8 px-1 rounded-full border border-accent/70 text-[hsl(30_70%_38%)] text-[18px] align-middle">
                  {w.textUthmani}
                </span>
              );
            }
            const isFocus = focus.has(w.position);
            const isCurrent = current === w.position;
            return (
              <span key={w.id}>
                <span
                  className={cn(
                    "rounded-lg px-1 transition-colors",
                    isFocus && "bg-accent/20 ring-1 ring-accent/60",
                    isCurrent && "bg-primary/15 ring-2 ring-primary/50",
                  )}
                  data-focus={isFocus ? "true" : undefined}
                >
                  {isFocus ? (
                    <FocusWord text={w.textUthmani} parts={w.tajweed} colours={colours} wholeWord={!anyRuleLetters} />
                  ) : (
                    w.textUthmani
                  )}
                </span>{" "}
              </span>
            );
          })
        ) : q.isError ? (
          <span className="text-[hsl(30_75%_34%)]">{ex.text}</span>
        ) : (
          <span className="inline-flex items-center gap-2 text-base text-muted-foreground font-sans" dir="ltr">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading the ayah…
            <span dir="rtl" className="font-quran text-2xl text-[hsl(30_75%_34%)]">{ex.text}</span>
          </span>
        )}
      </p>

      <p className="text-xs text-foreground/85">{ex.note}</p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={playAyah}
          disabled={!verse?.recitation}
          data-testid={`button-example-ayah-${lesson.id}-${index}`}
          className={cn(
            "min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-medium disabled:opacity-50",
            playing === "ayah" ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary hover:bg-primary/15",
            FOCUS_RING,
          )}
        >
          {playing === "ayah" ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
          {playing === "ayah" ? "Stop" : "Play ayah"}
        </button>
        <button
          type="button"
          onClick={playWord}
          disabled={focusWords.length === 0}
          data-testid={`button-example-word-${lesson.id}-${index}`}
          className={cn(
            "min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-medium disabled:opacity-50",
            playing === "word" ? "bg-accent text-accent-foreground" : "bg-accent/15 text-foreground hover:bg-accent/25",
            FOCUS_RING,
          )}
        >
          <Volume2 className="h-3.5 w-3.5" aria-hidden />
          {playing === "word" ? "Stop" : focusWords.length > 1 ? "Play words" : "Play word"}
        </button>
        <Link
          href={exampleHref(lesson, ex)}
          data-testid={`link-example-${lesson.id}-${index}`}
          className={cn("min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-medium bg-card hover:bg-secondary", FOCUS_RING)}
        >
          <Mic className="h-3.5 w-3.5" aria-hidden /> Recite it
        </Link>
      </div>
      {verse?.recitation && <p className="text-[11px] text-muted-foreground">Recitation: {verse.recitation.reciterName}</p>}
    </li>
  );
}
