import { useEffect, useRef, useState } from "react";
import { Eye, Languages, Pause, Smile, Volume2 } from "lucide-react";
import { LetterPractice } from "@/components/letter-practice";
import { ALPHABET, wordAudioUrl } from "@/lib/alphabet";
import { GROUP_LABEL, HARAKAT, markHaraka, onLetter, vowelMistakes, type Haraka } from "@/lib/harakat";
import { toMushaf } from "@/lib/mushaf";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const HIT = "text-[hsl(30_80%_40%)]";
// Letters that take every mark (not alif or hamza)
const TRY_LETTERS = ALPHABET.filter((l) => !["ا", "ء"].includes(l.letter)).map((l) => l.letter);
const GROUPS: Haraka["group"][] = ["short", "sukun", "shadda", "tanween", "long"];

/** The Harakat tab: pick a mark, see and hear it, practise it. */
export function HarakatSection() {
  const [id, setId] = useState(HARAKAT[0]!.id);
  const [letter, setLetter] = useState("ب");
  const [word, setWord] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const h = HARAKAT.find((x) => x.id === id)!;
  useEffect(() => {
    setWord(0);
  }, [id]);
  useEffect(() => () => audio.current?.pause(), []);

  const play = (key: string, url: string) => {
    audio.current?.pause();
    if (playing === key) return setPlaying(null);
    const a = new Audio(url);
    audio.current = a;
    setPlaying(key);
    a.onended = a.onerror = () => setPlaying((p) => (p === key ? null : p));
    a.play().catch(() => setPlaying(null));
  };

  return (
    <div className="space-y-4" data-testid="section-harakat">
      <p className="text-sm text-muted-foreground">
        Harakat are the small marks above and below the letters that tell you which vowel to say, or that there is none, or that the letter is doubled.
      </p>

      {/* Try every mark on one letter */}
      <section className="rounded-3xl border bg-card/90 p-4 space-y-3" data-testid="harakat-try">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">All the marks on one letter</h2>
          <label className="text-xs text-muted-foreground flex items-center gap-2">
            Letter
            <select
              value={letter}
              onChange={(e) => setLetter(e.target.value)}
              data-testid="select-try-letter"
              className={cn("h-10 rounded-xl border border-border bg-background px-2 font-quran text-xl", FOCUS_RING)}
            >
              {TRY_LETTERS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>
        </div>
        <ul className="grid grid-cols-4 sm:grid-cols-6 gap-2" dir="rtl">
          {HARAKAT.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                onClick={() => setId(x.id)}
                aria-pressed={x.id === id}
                className={cn(
                  "w-full rounded-2xl border px-1 pt-1 pb-1.5 text-center transition-colors",
                  x.id === id ? "border-accent bg-accent/15" : "border-border bg-background hover:bg-secondary",
                  FOCUS_RING,
                )}
              >
                <span className="block font-quran text-[34px] leading-[1.7]" lang="ar">{toMushaf(onLetter(letter, x))}</span>
                <span className="block text-[10px] text-muted-foreground leading-tight" dir="ltr">{x.nameEn}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Pick a mark */}
      <div className="space-y-2" role="radiogroup" aria-label="Haraka" data-testid="harakat-picker">
        {GROUPS.map((g) => (
          <div key={g} className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground w-full sm:w-36 shrink-0">{GROUP_LABEL[g]}</span>
            {HARAKAT.filter((x) => x.group === g).map((x) => (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={x.id === id}
                onClick={() => setId(x.id)}
                data-testid={`haraka-${x.id}`}
                className={cn(
                  "min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5",
                  x.id === id ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border",
                  FOCUS_RING,
                )}
              >
                <span className="font-quran text-lg leading-none" dir="rtl">{toMushaf(onLetter("ب", x))}</span>
                {x.nameEn}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* The mark */}
      <section className="rounded-3xl border bg-card/90 overflow-hidden" data-testid={`haraka-panel-${h.id}`}>
        <header className="quran-card text-primary-foreground p-5 flex flex-wrap items-center gap-5">
          <span className="font-quran text-[84px] leading-[1.4] px-2" dir="rtl" lang="ar">{toMushaf(onLetter(letter, h))}</span>
          <div className="flex-1 min-w-[180px] space-y-1">
            <h2 className="font-serif text-2xl">{h.nameEn}</h2>
            <p className="font-quran text-xl text-primary-foreground/80" dir="rtl" lang="ar">{toMushaf(h.nameAr)}</p>
            <p className="text-sm text-primary-foreground/80">{h.looks}</p>
          </div>
        </header>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <p className="rounded-2xl bg-secondary/60 px-3.5 py-3 text-sm flex gap-2">
              <Languages className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
              <span><strong>Sound:</strong> {h.sound}</span>
            </p>
            <p className="rounded-2xl bg-secondary/60 px-3.5 py-3 text-sm flex gap-2">
              <Smile className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
              <span><strong>Mouth:</strong> {h.mouth}</span>
            </p>
          </div>
          <p className="text-xs text-muted-foreground flex gap-2">
            <Eye className="h-4 w-4 shrink-0" aria-hidden />
            <span><strong className="text-foreground">In the Mushaf:</strong> {h.mushaf}</span>
          </p>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Hear it in Quran words</h3>
            <ul className="flex flex-wrap gap-2" dir="rtl">
              {h.words.map((w) => {
                const key = `${w.verseKey}:${w.position}`;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => play(key, wordAudioUrl(w.audio))}
                      data-testid={`haraka-word-${key}`}
                      className={cn(
                        "min-h-[56px] rounded-2xl border px-3 py-1.5 inline-flex items-center gap-2.5",
                        playing === key ? "border-accent bg-accent/15" : "border-border bg-background hover:bg-secondary",
                        FOCUS_RING,
                      )}
                    >
                      <span className="font-quran text-[28px] leading-none" dir="rtl">
                        {markHaraka(toMushaf(w.text), h).map((p, k) => (
                          <span key={k} className={p.hit ? HIT : undefined}>{p.text}</span>
                        ))}
                      </span>
                      <span dir="ltr" className="text-[10px] text-muted-foreground inline-flex items-center gap-1">
                        {playing === key ? <Pause className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                        {w.verseKey}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Practise it</h3>
            <LetterPractice
              key={h.id}
              letter={h.mark}
              subject="the vowels"
              words={h.words.map((w) => ({ verseKey: w.verseKey, position: w.position, text: w.text, audio: w.audio }))}
              highlight={(t) => markHaraka(t, h)}
              check={vowelMistakes}
              selected={word}
              onSelect={setWord}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
