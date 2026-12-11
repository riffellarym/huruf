import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, ArrowLeftRight, Lightbulb, Pause, Play } from "lucide-react";
import { getGetVerseQueryKey, useGetVerse } from "@workspace/api-client-react";
import { MakhrajDiagram } from "@/components/makhraj-diagram";
import { LetterPractice, type PracticeWord } from "@/components/letter-practice";
import { getMakhrajById } from "@/lib/makharij";
import { LEVEL_LABEL, letterBySlug, markLetter } from "@/lib/alphabet";
import { EXTRA_SIFA, PAIRS, SIFAT, SIFA_ROWS, pairById, pairId, type LetterPair } from "@/lib/letter-pairs";
import { mushafOf } from "@/lib/mushaf";
import { useNearScreen } from "@/lib/use-near-screen";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
// The two letters keep their own colour everywhere on the page
const COLOUR_A = "text-[hsl(30_80%_40%)]";
const COLOUR_B = "text-[hsl(205_75%_38%)]";
const BG_A = "bg-[hsl(30_80%_40%)]";
const BG_B = "bg-[hsl(205_75%_38%)]";

/** The grid of similar-letter pairs (also shown on the alphabet page). */
export function PairsGrid() {
  return (
    <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="grid-pairs">
      {PAIRS.map((p) => {
        const a = letterBySlug(p.a);
        const b = letterBySlug(p.b);
        return (
          <li key={pairId(p)}>
            <Link
              href={`/alphabet/compare/${encodeURIComponent(pairId(p))}`}
              data-testid={`pair-${pairId(p)}`}
              className={cn("block rounded-2xl border bg-card/90 p-3 hover:border-accent hover:bg-secondary/60 transition-colors", FOCUS_RING)}
            >
              <span className="flex items-center justify-center gap-3" dir="rtl">
                <span className={cn("font-letter text-[38px] leading-[1.4]", COLOUR_A)}>{p.a}</span>
                <ArrowLeftRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span className={cn("font-letter text-[38px] leading-[1.4]", COLOUR_B)}>{p.b}</span>
              </span>
              <span className="block text-center text-[11px] text-muted-foreground">
                {a?.nameEn} / {b?.nameEn}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** An ayah with both letters coloured; tap a coloured word to practise it. */
function ContrastAyah({ verseKey, pair, onPick }: { verseKey: string; pair: LetterPair; onPick: (letter: string, w: PracticeWord) => void }) {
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
    const a = new Audio(r.audioUrl);
    audio.current = a;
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
  return (
    <li ref={ref} className="rounded-2xl border bg-background p-3.5 space-y-2" data-testid={`contrast-${verseKey}`}>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{v ? `${v.chapterNameSimple} ${verseKey}` : verseKey}</span>
        <button
          type="button"
          onClick={toggle}
          disabled={!v}
          className={cn("min-h-[36px] px-3 rounded-lg border border-border bg-card text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50", FOCUS_RING)}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} {playing ? "Pause" : "Listen"}
        </button>
      </div>
      {v ? (
        <p dir="rtl" lang="ar" className="font-quran text-[26px] leading-[2] flex flex-wrap gap-x-1.5">
          {v.words
            .filter((w) => w.charType === "word")
            .map((w) => {
              const text = mushafOf(w);
              const pa = markLetter(text, pair.a);
              const hasA = pa.some((x) => x.hit);
              const hasB = markLetter(text, pair.b).some((x) => x.hit);
              // colour both letters in the word
              const pieces = pa.flatMap((x) =>
                x.hit ? [{ text: x.text, c: COLOUR_A }] : markLetter(x.text, pair.b).map((y) => ({ text: y.text, c: y.hit ? COLOUR_B : "" })),
              );
              const inner = pieces.map((x, k) => (
                <span key={k} className={x.c || undefined}>{x.text}</span>
              ));
              if (!hasA && !hasB) return <span key={w.position} className="px-0.5">{inner}</span>;
              const target = hasA ? pair.a : pair.b;
              return (
                <button
                  key={w.position}
                  type="button"
                  onClick={() => onPick(target, { verseKey, position: w.position, text: w.textUthmani, audio: w.audioUrl ?? null })}
                  title={`Practise ${target} in this word`}
                  className={cn("rounded-lg px-0.5 underline decoration-dotted decoration-2 underline-offset-[10px] decoration-muted-foreground/40 hover:bg-secondary", FOCUS_RING)}
                >
                  {inner}
                </button>
              );
            })}
        </p>
      ) : (
        <div className="h-12 rounded-xl bg-muted animate-pulse" />
      )}
    </li>
  );
}

function ComparePage({ pair }: { pair: LetterPair }) {
  const A = letterBySlug(pair.a)!;
  const B = letterBySlug(pair.b)!;
  const sa = SIFAT[pair.a]!;
  const sb = SIFAT[pair.b]!;
  const ma = getMakhrajById(A.makhrajId);
  const mb = getMakhrajById(B.makhrajId);
  const sameMakhraj = A.makhrajId === B.makhrajId;
  const diffs = SIFA_ROWS.filter((r) => sa[r.key] !== sb[r.key]);

  const [target, setTarget] = useState<string>(pair.a);
  const [extra, setExtra] = useState<Record<string, PracticeWord | null>>({});
  const [selected, setSelected] = useState(0);
  const practiceRef = useRef<HTMLElement>(null);
  const words = useMemo(() => {
    const base: PracticeWord[] = (target === pair.a ? A : B).words.map((w) => ({ verseKey: w.verseKey, position: w.position, text: w.text, audio: w.audio }));
    const e = extra[target];
    return e ? [e, ...base.filter((w) => !(w.verseKey === e.verseKey && w.position === e.position))] : base;
  }, [target, extra, A, B, pair.a]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pair]);

  const pick = (letter: string, w: PracticeWord) => {
    setTarget(letter);
    setExtra((x) => ({ ...x, [letter]: w }));
    setSelected(0);
    practiceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <Link href="/alphabet?tab=pairs" className={cn("inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary", FOCUS_RING)}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> Similar letters
      </Link>

      {/* The two letters */}
      <header className="rounded-3xl quran-card text-primary-foreground p-5 space-y-3" data-testid="pair-header">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3" dir="rtl">
          {[A, B].map((L, k) => (
            <Link key={L.letter} href={`/alphabet/${encodeURIComponent(L.letter)}`} className={cn("text-center rounded-2xl p-2 hover:bg-primary-foreground/10", FOCUS_RING)} style={{ order: k === 0 ? 0 : 2 }}>
              <span className={cn("block font-letter text-[80px] leading-[1.3]", k === 0 ? "text-[hsl(35_95%_70%)]" : "text-[hsl(200_90%_75%)]")}>{L.letter}</span>
              <span dir="ltr" className="block font-serif text-lg">{L.nameEn}</span>
              <span dir="ltr" className="block text-xs text-primary-foreground/70">{L.translit} · {LEVEL_LABEL[L.level]}</span>
            </Link>
          ))}
          <ArrowLeftRight className="h-6 w-6 text-primary-foreground/60" style={{ order: 1 }} aria-hidden />
        </div>
        <p className="text-sm text-primary-foreground/85" dir="ltr">{pair.difference}</p>
      </header>

      {/* Where each comes from */}
      <section className="rounded-3xl border bg-card/90 p-4 sm:p-5 space-y-3" data-testid="pair-makhraj">
        <h2 className="text-sm font-semibold">Where they come from</h2>
        {sameMakhraj ? (
          <div className="grid sm:grid-cols-2 gap-3 items-center">
            <MakhrajDiagram activeId={A.makhrajId} compact />
            <p className="text-sm">
              <strong>Same place:</strong> {ma?.name_en} <span className="font-quran" dir="rtl">{ma?.name_ar}</span>. The difference is in their qualities, below.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {[
              [A, ma, COLOUR_A],
              [B, mb, COLOUR_B],
            ].map(([L, m, c]) => {
              const l = L as typeof A;
              const mm = m as typeof ma;
              return (
                <div key={l.letter} className="space-y-1.5">
                  <MakhrajDiagram activeId={l.makhrajId} compact />
                  <p className="text-xs">
                    <span className={cn("font-quran text-xl", c as string)}>{l.letter}</span> {mm?.name_en}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Qualities */}
      <section className="rounded-3xl border bg-card/90 p-4 sm:p-5 space-y-3" data-testid="pair-sifat">
        <h2 className="text-sm font-semibold">Their qualities (sifat)</h2>
        {diffs.length > 0 && (
          <p className="text-sm">
            They differ in <strong>{diffs.map((d) => d.label.toLowerCase()).join(", ")}</strong>
            {sameMakhraj ? "." : ", and in where they come from."}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] text-muted-foreground text-left">
                <th className="font-medium py-1.5 pr-2">Quality</th>
                <th className={cn("font-quran text-xl font-normal py-1 pr-2", COLOUR_A)}>{pair.a}</th>
                <th className={cn("font-quran text-xl font-normal py-1", COLOUR_B)}>{pair.b}</th>
              </tr>
            </thead>
            <tbody>
              {SIFA_ROWS.map((r) => {
                const va = r.values[sa[r.key]]!;
                const vb = r.values[sb[r.key]]!;
                const differ = sa[r.key] !== sb[r.key];
                return (
                  <tr key={r.key} className={cn("border-t border-border align-top", differ && "bg-accent/15")} data-testid={differ ? `sifa-diff-${r.key}` : undefined}>
                    <td className="py-2 pr-2 text-xs text-muted-foreground whitespace-nowrap">
                      {r.label}
                      {differ && <span className="block text-[10px] font-semibold text-foreground">Different</span>}
                    </td>
                    {[va, vb].map((v, k) => (
                      <td key={k} className="py-2 pr-2">
                        <span className="font-medium">{v.name}</span> <span className="font-quran text-sm text-muted-foreground" dir="rtl">{v.arabic}</span>
                        <span className="block text-xs text-muted-foreground">{v.meaning}</span>
                      </td>
                    ))}
                  </tr>
                );
              })}
              {(sa.extra.length > 0 || sb.extra.length > 0) && (
                <tr className="border-t border-border align-top">
                  <td className="py-2 pr-2 text-xs text-muted-foreground">Special</td>
                  {[sa, sb].map((s, k) => (
                    <td key={k} className="py-2 pr-2 text-xs">
                      {s.extra.length === 0
                        ? "–"
                        : s.extra.map((e) => (
                            <span key={e} className="block">
                              <span className="font-medium text-sm">{EXTRA_SIFA[e]?.name}</span>: {EXTRA_SIFA[e]?.meaning}
                            </span>
                          ))}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tips */}
      <section className="rounded-3xl border border-accent/40 bg-secondary/40 p-4 sm:p-5 space-y-2" data-testid="pair-tips">
        <h2 className="text-sm font-semibold flex items-center gap-2"><Lightbulb className="h-4 w-4 text-primary" aria-hidden /> How to get them right</h2>
        <ul className="space-y-1.5 text-sm list-disc pl-5">
          {pair.tips.map((t) => <li key={t}>{t}</li>)}
        </ul>
      </section>

      {/* Ayat with both */}
      <section className="rounded-3xl border bg-card/90 p-4 sm:p-5 space-y-3" data-testid="pair-ayat">
        <h2 className="text-sm font-semibold">Hear the difference</h2>
        <p className="text-xs text-muted-foreground">
          Short ayat with both letters: <span className={cn("font-quran text-base", COLOUR_A)}>{pair.a}</span> and{" "}
          <span className={cn("font-quran text-base", COLOUR_B)}>{pair.b}</span>. Tap an underlined word to practise it.
        </p>
        <ul className="space-y-2.5">
          {pair.ayat.map((k) => <ContrastAyah key={k} verseKey={k} pair={pair} onPick={pick} />)}
        </ul>
      </section>

      {/* Practise */}
      <section ref={practiceRef} className="rounded-3xl border bg-card/90 p-4 sm:p-5 space-y-3 scroll-mt-4" data-testid="pair-practice">
        <h2 className="text-sm font-semibold">Practise each letter</h2>
        <div role="radiogroup" aria-label="Letter to practise" className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1" dir="rtl">
          {[pair.a, pair.b].map((l, k) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={target === l}
              onClick={() => {
                setTarget(l);
                setSelected(0);
              }}
              data-testid={`practice-tab-${l}`}
              className={cn("min-h-[48px] rounded-xl inline-flex items-center justify-center gap-2 text-sm font-medium", target === l ? "bg-card shadow-sm" : "text-muted-foreground", FOCUS_RING)}
            >
              <span className={cn("h-2.5 w-2.5 rounded-full", k === 0 ? BG_A : BG_B)} aria-hidden />
              <span className="font-letter text-2xl leading-none">{l}</span>
              <span dir="ltr">{letterBySlug(l)?.nameEn}</span>
            </button>
          ))}
        </div>
        <LetterPractice
          key={target}
          letter={target}
          partner={target === pair.a ? pair.b : pair.a}
          words={words}
          colour={target === pair.a ? COLOUR_A : COLOUR_B}
          selected={selected}
          onSelect={setSelected}
        />
      </section>
    </main>
  );
}

export default function LetterPairPage() {
  const { pair } = useParams<{ pair: string }>();
  const p = pairById(pair);
  if (!p) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-3">
        <Link href="/alphabet?tab=pairs" className="text-sm text-primary underline">Similar letters</Link>
        <p className="text-sm">This pair isn't in the list.</p>
      </main>
    );
  }
  return <ComparePage pair={p} />;
}
