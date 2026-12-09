import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useListChapters,
  useListReciters,
  useGetVerse,
  getGetVerseQueryKey,
} from "@workspace/api-client-react";
import type {
  VerseWord,
  AnalyzeRecitationResult,
  WordAnalysis,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2, RefreshCw } from "lucide-react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReciteSection } from "@/components/recite-section";
import { HowToFixPanel } from "@/components/how-to-fix-panel";
import rawDrills from "@data/drills.json";
import type { DrillConfig, DrillRule } from "@/pages/drill";
import { cn } from "@/lib/utils";

const DRILLS: DrillConfig[] = rawDrills as DrillConfig[];

const DRILL_RULE_LABELS: Record<DrillRule, string> = {
  qalqalah_end: "Qalqalah — end of word",
  qalqalah_middle: "Qalqalah — middle of word",
  ghunnah: "Ghunnah",
  madd: "Madd",
  tafkhim_tarqiq: "Tafkhim & Tarqiq",
};

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const toArabicDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

export default function Practice() {
  const [chapterId, setChapterId] = useState(1);
  const [ayah, setAyah] = useState(1);
  const verseKey = `${chapterId}:${ayah}`;

  const chaptersQ = useListChapters();
  const recitersQ = useListReciters();
  const [reciterId, setReciterId] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (reciterId === undefined && recitersQ.data) setReciterId(recitersQ.data.defaultReciterId);
  }, [recitersQ.data, reciterId]);

  const params = { verseKey, reciterId };
  const verseQ = useGetVerse(params, {
    query: { enabled: !!verseKey && reciterId !== undefined, queryKey: getGetVerseQueryKey(params), retry: false },
  });
  const verse = verseQ.data;

  const chapters = chaptersQ.data?.chapters ?? [];
  const chapter = chapters.find((c) => c.id === chapterId);
  const versesCount = chapter?.versesCount ?? verse?.chapterVersesCount ?? 7;
  const isPrelive = chaptersQ.data?.environment === "prelive";
  const errStatus = (verseQ.error as { status?: number } | null)?.status;
  const notInPrelive = verseQ.isError && errStatus === 404;

  const [showTranslation, setShowTranslation] = useState(true);
  const [showTranslit, setShowTranslit] = useState(true);
  const [speed, setSpeed] = useState<0.75 | 1>(1);
  const [analysis, setAnalysis] = useState<AnalyzeRecitationResult | null>(null);
  const [fixWordPos, setFixWordPos] = useState<number | null>(null);
  const reciteSectionRef = useRef<HTMLDivElement | null>(null);

  const analysisByPos = useMemo(() => {
    const map = new Map<number, WordAnalysis>();
    for (const w of analysis?.words ?? []) {
      map.set(w.position, w);
    }
    return map;
  }, [analysis]);

  // --- Audio engine
  const refAudio = useRef<HTMLAudioElement | null>(null);
  const wordAudio = useRef<HTMLAudioElement | null>(null);
  const refCompleteRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number>(0);
  const [playing, setPlaying] = useState(false);
  const [syncPos, setSyncPos] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [tappedWord, setTappedWord] = useState<VerseWord | null>(null);
  const [wordPlaying, setWordPlaying] = useState<number | null>(null);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  const rec = verse?.recitation ?? null;
  const recRef = useRef(rec);
  recRef.current = rec;

  const stopRef = useCallback((reset = true) => {
    refCompleteRef.current = null;
    cancelAnimationFrame(rafRef.current);
    refAudio.current?.pause();
    setPlaying(false);
    setSyncPos(null);
    if (reset) setProgress(0);
  }, []);
  const stopWord = useCallback(() => {
    if (wordAudio.current) {
      wordAudio.current.pause();
      wordAudio.current.src = "";
      wordAudio.current = null;
    }
    setWordPlaying(null);
  }, []);
  const stopAllAudio = useCallback(() => {
    stopRef(false);
    stopWord();
  }, [stopRef, stopWord]);

  useEffect(() => {
    stopRef();
    stopWord();
    setTappedWord(null);
    setFixWordPos(null);
    if (refAudio.current) {
      refAudio.current.pause();
      refAudio.current = null;
    }
  }, [verseKey, reciterId, stopRef, stopWord]);

  useEffect(() => () => { cancelAnimationFrame(rafRef.current); refAudio.current?.pause(); wordAudio.current?.pause(); }, []);

  useEffect(() => {
    if (refAudio.current) refAudio.current.playbackRate = speed;
    if (wordAudio.current) wordAudio.current.playbackRate = speed;
  }, [speed]);

  const tick = useCallback(() => {
    const a = refAudio.current;
    const r = recRef.current;
    if (!a || !r) return;
    const ms = a.currentTime * 1000;
    if (ms >= r.timestampToMs || a.ended) {
      a.pause();
      a.currentTime = r.timestampFromMs / 1000;
      setPlaying(false);
      setSyncPos(null);
      setProgress(1);
      const onComplete = refCompleteRef.current;
      refCompleteRef.current = null;
      onComplete?.();
      return;
    }
    const seg = r.segments.find((s) => ms >= s.startMs && ms < s.endMs);
    setSyncPos(seg ? seg.wordPosition : null);
    setProgress(Math.max(0, (ms - r.timestampFromMs) / (r.timestampToMs - r.timestampFromMs)));
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const play = useCallback(async (fromStart: boolean, onComplete?: () => void) => {
    const r = recRef.current;
    if (!r) return;
    stopWord();
    refCompleteRef.current = onComplete ?? null;
    let a = refAudio.current;
    if (!a || a.dataset.src !== r.audioUrl) {
      a?.pause();
      a = new Audio(r.audioUrl);
      a.dataset.src = r.audioUrl;
      a.preload = "auto";
      refAudio.current = a;
      fromStart = true;
    }
    a.playbackRate = speedRef.current;
    const t = a.currentTime * 1000;
    if (fromStart || t < r.timestampFromMs || t >= r.timestampToMs - 30) a.currentTime = r.timestampFromMs / 1000;
    try {
      await a.play();
      a.playbackRate = speedRef.current;
      setPlaying(true);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      refCompleteRef.current = null;
      setPlaying(false);
    }
  }, [stopWord, tick]);

  const togglePlay = () => {
    if (playing) stopRef(false);
    else play(progress >= 1);
  };

  const tapWord = (w: VerseWord) => {
    stopRef(false);
    stopWord();
    setTappedWord(w);
    const wa = analysisByPos.get(w.position);
    if (wa && wa.status !== "correct") {
      setFixWordPos(w.position);
    }
    if (!w.audioUrl) return;
    const a = new Audio(w.audioUrl);
    a.playbackRate = speedRef.current;
    wordAudio.current = a;
    setWordPlaying(w.position);
    a.onended = () => { if (wordAudio.current === a) { setWordPlaying(null); wordAudio.current = null; } };
    a.onerror = a.onended;
    a.play().catch(() => setWordPlaying(null));
  };

  const go = (c: number, v: number) => { setChapterId(c); setAyah(v); };
  const idx = chapters.findIndex((c) => c.id === chapterId);
  const prev = () => {
    if (ayah > 1) return setAyah(ayah - 1);
    const pc = chapters[idx - 1];
    if (pc) go(pc.id, pc.versesCount);
  };
  const next = () => {
    if (ayah < versesCount) return setAyah(ayah + 1);
    const nc = chapters[idx + 1];
    if (nc) go(nc.id, 1);
  };
  const hasPrev = ayah > 1 || idx > 0;
  const hasNext = ayah < versesCount || (idx >= 0 && idx < chapters.length - 1);

  const groups = useMemo(() => ({
    first: chapters.filter((c) => c.id === 1 || c.isJuz30),
    rest: chapters.filter((c) => !(c.id === 1 || c.isJuz30)),
  }), [chapters]);

  const reciters = recitersQ.data?.reciters ?? [];
  const activePos = wordPlaying ?? syncPos;

  return (
    <div className="paper-grain min-h-[100dvh] flex flex-col">
      {/* Header */}
      <header className="px-5 pt-6 pb-4 max-w-2xl w-full mx-auto flex items-center justify-between gap-3 rise">
        <div>
          <h1 className="font-serif text-[28px] leading-none tracking-[0.18em] text-primary" data-testid="text-app-name">HURUF</h1>
          <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground mt-1.5">Recitation practice studio</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/page"
            data-testid="link-page-mode"
            className={cn(
              "min-h-[44px] px-3 rounded-xl border border-border bg-card/85 text-xs sm:text-sm font-medium text-foreground inline-flex items-center gap-1.5 hover:bg-secondary transition-colors",
              FOCUS_RING,
            )}
          >
            Page
            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-accent/20 text-foreground">
              Exp
            </span>
          </Link>
          <Link
            href="/letters"
            data-testid="link-letters"
            className={cn(
              "min-h-[44px] px-3.5 rounded-xl border border-border bg-card/85 text-xs sm:text-sm font-medium text-foreground inline-flex items-center gap-1.5 hover:bg-secondary transition-colors",
              FOCUS_RING,
            )}
          >
            Letters
          </Link>
          <span className="font-quran text-3xl text-accent leading-none hidden sm:inline" aria-hidden>حروف</span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pb-40 space-y-4">
        {/* Picker */}
        <section className="rise rounded-2xl border bg-card/80 p-3 flex gap-2 items-center" style={{ animationDelay: ".08s" }}>
          <button data-testid="button-prev-ayah" onClick={prev} disabled={!hasPrev} aria-label="Previous ayah"
            className="h-11 w-11 shrink-0 grid place-items-center rounded-xl bg-secondary text-secondary-foreground disabled:opacity-35 active:scale-95 transition-transform">
            <ChevronLeft className="h-5 w-5" />
          </button>
          {chaptersQ.isLoading ? (
            <div className="flex-1 h-11 rounded-xl bg-muted animate-pulse" />
          ) : chaptersQ.isError ? (
            <button className="flex-1 h-11 text-sm text-destructive flex items-center justify-center gap-2" onClick={() => chaptersQ.refetch()} data-testid="button-retry-chapters">
              <RefreshCw className="h-4 w-4" /> Retry loading surahs
            </button>
          ) : (
            <Select value={String(chapterId)} onValueChange={(v) => go(Number(v), 1)}>
              <SelectTrigger data-testid="select-surah" className="flex-1 min-w-0 h-11 rounded-xl bg-background/60 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-[60vh]">
                {[["Al-Fatihah & Juz' 30", groups.first], ["Surahs 2 to 77", groups.rest]].map(([label, list]) => (
                  <SelectGroup key={label as string}>
                    <SelectLabel className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">{label as string}</SelectLabel>
                    {(list as typeof chapters).map((c) => (
                      <SelectItem key={c.id} value={String(c.id)} data-testid={`option-surah-${c.id}`}>
                        <span className="tabular-nums text-muted-foreground mr-2">{c.id}</span>
                        <span className="font-medium">{c.nameSimple}</span>
                        {isPrelive && !c.available && <span className="ml-2 text-[10px] uppercase tracking-wider text-accent">not in pre-live</span>}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={String(ayah)} onValueChange={(v) => setAyah(Number(v))}>
            <SelectTrigger data-testid="select-ayah" className="w-[92px] shrink-0 h-11 rounded-xl bg-background/60">
              <span className="text-muted-foreground text-xs mr-1">Ayah</span><SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-[50vh]">
              {Array.from({ length: versesCount }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>{n}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button data-testid="button-next-ayah" onClick={next} disabled={!hasNext} aria-label="Next ayah"
            className="h-11 w-11 shrink-0 grid place-items-center rounded-xl bg-secondary text-secondary-foreground disabled:opacity-35 active:scale-95 transition-transform">
            <ChevronRight className="h-5 w-5" />
          </button>
        </section>

        {/* Reader */}
        <section className="rise relative rounded-[28px] bg-primary text-primary-foreground overflow-hidden shadow-[0_24px_50px_-28px_hsl(164_62%_15%/0.7)]" style={{ animationDelay: ".16s" }}>
          <div className="absolute inset-2 rounded-[22px] border border-accent/40 pointer-events-none" />
          <div className="absolute inset-3.5 rounded-[18px] border border-accent/15 pointer-events-none" />
          <div className="relative px-6 pt-7 pb-8">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.22em] text-primary-foreground/60">
              <span data-testid="text-verse-key">{verse ? `${verse.chapterNameSimple} · ${verse.verseKey}` : verseKey}</span>
              <span className="font-quran text-lg normal-case tracking-normal text-accent">{verse?.chapterNameArabic ?? chapter?.nameArabic}</span>
            </div>

            {verseQ.isLoading || reciterId === undefined && !recitersQ.isError ? (
              <div dir="rtl" className="mt-8 flex flex-wrap gap-3 justify-start">
                {[90, 60, 120, 80, 70].map((w, i) => (
                  <div key={i} className="h-12 rounded-lg bg-primary-foreground/10 animate-pulse" style={{ width: w }} />
                ))}
              </div>
            ) : notInPrelive ? (
              <div className="mt-8 text-center space-y-4" data-testid="status-not-prelive">
                <p className="font-serif text-xl italic">This surah is not open yet.</p>
                <p className="text-sm text-primary-foreground/75 leading-relaxed max-w-sm mx-auto">
                  The connected Quran Foundation pre-live API currently serves Al-Fatihah (1) and Al-Baqarah (2).
                </p>
                <button data-testid="button-jump-fatihah" onClick={() => go(1, 1)}
                  className="rounded-full bg-accent text-accent-foreground px-5 h-11 text-sm font-medium active:scale-95 transition-transform">
                  Return to Al-Fatihah 1:1
                </button>
              </div>
            ) : verseQ.isError || recitersQ.isError ? (
              <div className="mt-8 text-center space-y-4">
                <p className="text-sm text-primary-foreground/80">The ayah could not be loaded.</p>
                <button data-testid="button-retry-verse" onClick={() => { recitersQ.refetch(); verseQ.refetch(); }}
                  className="rounded-full border border-accent/60 px-5 h-10 text-sm inline-flex items-center gap-2">
                  <RefreshCw className="h-4 w-4" /> Try again
                </button>
              </div>
            ) : verse ? (
              <>
                <div dir="rtl" lang="ar" className="font-quran mt-7 text-[32px] sm:text-[38px] leading-[2.1] text-right flex flex-wrap items-start gap-x-1.5 gap-y-3" data-testid="text-arabic">
                  {verse.words.map((w) => {
                    if (w.charType === "end") {
                      return (
                        <span key={w.id} className="inline-grid place-items-center mx-1 mt-2 h-11 min-w-11 px-1 rounded-full border border-accent/60 text-accent text-[22px] align-middle">
                          {w.textUthmani || toArabicDigits(verse.verseNumber)}
                        </span>
                      );
                    }
                    if (w.charType !== "word") {
                      return <span key={w.id} className="mx-1">{w.textUthmani}</span>;
                    }
                    const wa = analysisByPos.get(w.position);
                    const isActive = activePos === w.position;
                    const isSelected = tappedWord?.id === w.id;
                    const statusStyle =
                      wa?.status === "correct"
                        ? "bg-emerald-400/20 ring-1 ring-emerald-300/60 text-emerald-50"
                        : wa?.status === "minor"
                          ? "bg-amber-400/25 ring-1 ring-amber-300/80 text-amber-50"
                          : wa?.status === "wrong" || wa?.status === "missed"
                            ? "bg-rose-500/30 ring-1 ring-rose-300/85 text-rose-50"
                            : "";
                    const statusLabel =
                      wa?.status === "correct"
                        ? "Correct"
                        : wa?.status === "minor"
                          ? "Tajweed"
                          : wa?.status === "missed"
                            ? "Missed"
                            : wa?.status === "wrong"
                              ? "Check"
                              : null;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => tapWord(w)}
                        data-testid={`button-word-${w.position}`}
                        className={cn(
                          "relative min-h-[44px] px-2 py-1 rounded-xl inline-flex flex-col items-center transition-[background-color,color,transform] duration-300 ease-out active:scale-95",
                          FOCUS_RING,
                          isActive
                            ? "bg-accent text-accent-foreground -translate-y-0.5 ring-2 ring-accent"
                            : statusStyle
                              ? cn(statusStyle, isSelected && "ring-2 ring-primary-foreground")
                              : isSelected
                                ? "bg-primary-foreground/12 text-accent"
                                : "hover:bg-primary-foreground/8",
                        )}
                      >
                        <span className="leading-[1.85]">{w.textUthmani}</span>
                        {statusLabel && (
                          <span
                            dir="ltr"
                            className={cn(
                              "font-sans text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full -mt-1 mb-0.5 leading-none",
                              isActive
                                ? "bg-accent-foreground/15 text-accent-foreground"
                                : wa?.status === "correct"
                                  ? "bg-emerald-300/25 text-emerald-100"
                                  : wa?.status === "minor"
                                    ? "bg-amber-300/30 text-amber-100"
                                    : "bg-rose-300/30 text-rose-100",
                            )}
                          >
                            {statusLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 min-h-[64px] rounded-2xl bg-primary-foreground/[0.06] px-4 py-3 transition-all space-y-3" data-testid="panel-word-detail">
                  {tappedWord ? (
                    <>
                      <div key={tappedWord.id} className="rise flex items-center gap-4">
                        <span dir="rtl" className="font-quran text-[30px] text-accent leading-none">{tappedWord.textUthmani}</span>
                        <div className="min-w-0 flex-1">
                          <p className="font-serif italic text-lg leading-tight" data-testid="text-word-translit">{tappedWord.transliteration ?? "—"}</p>
                          <p className="text-sm text-primary-foreground/70" data-testid="text-word-meaning">{tappedWord.translation ?? "No meaning available"}</p>
                        </div>
                        <button type="button" onClick={() => tapWord(tappedWord)} aria-label="Replay word" data-testid="button-replay-word"
                          className={cn("h-11 w-11 grid place-items-center rounded-full border border-accent/50 text-accent", wordPlaying && "bg-accent text-accent-foreground", FOCUS_RING)}>
                          <Volume2 className="h-4 w-4" />
                        </button>
                      </div>
                      {(() => {
                        const wa = analysisByPos.get(tappedWord.position);
                        if (!wa || wa.mistakes.length === 0) return null;
                        return (
                          <div className="border-t border-primary-foreground/15 pt-2.5 space-y-2" data-testid="panel-word-mistakes">
                            {wa.mistakes.map((m, idx) => (
                              <div key={idx} className="rounded-xl bg-primary-foreground/10 px-3 py-2 text-xs space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={cn(
                                      "uppercase tracking-wider text-[10px] font-semibold px-2 py-0.5 rounded-full",
                                      wa.status === "minor"
                                        ? "bg-amber-300/25 text-amber-100"
                                        : "bg-rose-300/25 text-rose-100",
                                    )}
                                  >
                                    {m.type}
                                  </span>
                                  {(m.expectedLetter || m.heardLetter) && (
                                    <span className="text-primary-foreground/80">
                                      Expected:{" "}
                                      <span dir="rtl" className="font-quran text-base text-accent mx-0.5">
                                        {m.expectedLetter ?? "—"}
                                      </span>
                                      {" · "}Heard:{" "}
                                      <span dir="rtl" className="font-quran text-base text-primary-foreground mx-0.5">
                                        {m.heardLetter ?? "—"}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                <p className="text-primary-foreground/95 leading-relaxed">{m.remark}</p>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </>
                  ) : (
                    <p className="text-sm text-primary-foreground/55 leading-relaxed pt-1">Tap any word to hear it alone, with its sound and meaning.</p>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </section>

        {/* Recite (Feature F3) */}
        {verse && !notInPrelive && (
          <div ref={reciteSectionRef}>
            <ReciteSection
              verseKey={verse.verseKey}
              textUthmani={verse.textUthmani}
              hasReferenceAudio={Boolean(rec)}
              referencePlaying={playing}
              analysis={analysis}
              onAnalysisChange={setAnalysis}
              onSelectFlaggedWord={(pos) => {
                const found = verse.words.find((w) => w.position === pos && w.charType === "word");
                if (found) tapWord(found);
              }}
              onStopAllAudio={stopAllAudio}
              onPlayReference={(fromStart, onComplete) => play(fromStart, onComplete)}
              onPauseReference={() => stopRef(false)}
            />
          </div>
        )}

        {/* Translation and transliteration */}
        {verse && !notInPrelive && (
          <section className="rise space-y-3" style={{ animationDelay: ".24s" }}>
            <div className="flex gap-2">
              {([["Transliteration", showTranslit, setShowTranslit, "translit"], ["Translation", showTranslation, setShowTranslation, "translation"]] as const).map(([l, on, set, id]) => (
                <button key={id} type="button" data-testid={`toggle-${id}`} onClick={() => set(!on)} aria-pressed={on}
                  className={cn("min-h-[44px] px-4 rounded-full text-xs tracking-wide border transition-colors",
                    on ? "bg-foreground text-background border-foreground" : "bg-transparent text-muted-foreground border-border", FOCUS_RING)}>
                  {l}
                </button>
              ))}
            </div>
            {showTranslit && verse.transliterationText && (
              <p className="font-serif italic text-[17px] leading-relaxed text-foreground/85 rise" data-testid="text-transliteration">{verse.transliterationText}</p>
            )}
            {showTranslation && verse.translationText && (
              <div className="rise border-l-2 border-accent pl-4">
                <p className="text-[16px] leading-relaxed" data-testid="text-translation">{verse.translationText}</p>
                {verse.translationName && <p className="mt-1.5 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{verse.translationName}</p>}
              </div>
            )}
          </section>
        )}

        {/* Practice a rule (curated drills listed by rule) */}
        {DRILLS.length > 0 && (
          <section
            aria-labelledby="practice-rule-heading"
            className="rise rounded-2xl border bg-card/85 p-5 space-y-4"
            style={{ animationDelay: ".28s" }}
            data-testid="section-practice-a-rule"
          >
            <div>
              <h2 id="practice-rule-heading" className="font-serif text-lg tracking-wide text-primary">
                Practice a rule
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Short curated drills focused on one tajweed rule at a time
              </p>
            </div>

            <div className="space-y-3.5">
              {Array.from(
                DRILLS.reduce((map, d) => {
                  const list = map.get(d.rule) ?? [];
                  list.push(d);
                  map.set(d.rule, list);
                  return map;
                }, new Map<DrillRule, DrillConfig[]>()),
              ).map(([rule, ruleDrills]) => (
                <div key={rule} className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    {DRILL_RULE_LABELS[rule]}
                  </h3>
                  <div className="space-y-2">
                    {ruleDrills.map((d) => (
                      <Link
                        key={d.id}
                        href={`/drills/${d.id}`}
                        data-testid={`link-drill-${d.id}`}
                        className={cn(
                          "min-h-[44px] rounded-xl border border-border bg-background/75 px-4 py-3 flex items-center justify-between gap-3 hover:bg-secondary/70 transition-colors",
                          FOCUS_RING,
                        )}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-medium text-foreground leading-snug">
                            {d.title_en}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>
                              {d.surah_name_en} ({d.surah}:{d.ayah_start}–{d.ayah_end})
                            </span>
                            {!d.reviewed && (
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-900">
                                Not yet reviewed by a teacher
                              </span>
                            )}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <footer className="pt-2 pb-2 text-center text-xs text-muted-foreground" data-testid="text-attribution">
          Quran text and audio: Quran Foundation
        </footer>
      </main>

      {/* Player dock */}
      <div className="fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto rounded-3xl border bg-card/95 backdrop-blur shadow-[0_-10px_40px_-20px_hsl(164_40%_20%/0.45)] p-3">
          <div className="h-1 rounded-full bg-muted overflow-hidden mb-3" data-testid="bar-progress">
            <div className="h-full w-full bg-accent origin-left" style={{ transform: `scaleX(${Math.min(progress, 1)})` }} />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" data-testid="button-play" onClick={togglePlay} disabled={!rec} aria-label={playing ? "Pause" : "Play ayah"}
              className={cn("h-12 w-12 shrink-0 grid place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40 active:scale-95 transition-transform", FOCUS_RING)}>
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-px" />}
            </button>
            <button type="button" data-testid="button-replay" onClick={() => play(true)} disabled={!rec} aria-label="Replay ayah"
              className={cn("h-11 w-11 shrink-0 grid place-items-center rounded-full bg-secondary disabled:opacity-40 active:scale-95 transition-transform", FOCUS_RING)}>
              <RotateCcw className="h-4 w-4" />
            </button>
            <div className="flex-1 min-w-0">
              {reciters.length > 1 ? (
                <Select value={reciterId !== undefined ? String(reciterId) : ""} onValueChange={(v) => setReciterId(Number(v))}>
                  <SelectTrigger data-testid="select-reciter" className="h-11 rounded-xl border-0 bg-transparent px-2 text-sm">
                    <SelectValue placeholder="Reciter" />
                  </SelectTrigger>
                  <SelectContent>
                    {reciters.map((r) => (
                      <SelectItem key={r.id} value={String(r.id)}>{r.name}{r.style ? ` · ${r.style}` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="px-2 text-sm truncate" data-testid="text-reciter">{rec?.reciterName ?? reciters[0]?.name ?? "Loading reciter"}</p>
              )}
            </div>
            <div className="flex shrink-0 rounded-full bg-muted p-0.5" role="group" aria-label="Playback speed">
              {([0.75, 1] as const).map((s) => (
                <button key={s} type="button" data-testid={`button-speed-${s}`} onClick={() => setSpeed(s)}
                  className={cn("min-h-[44px] px-3 rounded-full text-xs tabular-nums transition-colors", speed === s ? "bg-foreground text-background" : "text-muted-foreground", FOCUS_RING)}>
                  {s}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* How to fix it guide modal for flagged red/amber words */}
      {(() => {
        if (fixWordPos === null || !verse) return null;
        const fixWord = verse.words.find((w) => w.position === fixWordPos && w.charType === "word");
        const fixAnalysis = analysisByPos.get(fixWordPos);
        if (!fixWord || !fixAnalysis || fixAnalysis.status === "correct") return null;
        return (
          <HowToFixPanel
            verseKey={verse.verseKey}
            word={fixWord}
            wordAnalysis={fixAnalysis}
            onClose={() => setFixWordPos(null)}
            onStopAllAudio={stopAllAudio}
            onReciteAyahAgain={() => {
              reciteSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              const btn = reciteSectionRef.current?.querySelector<HTMLButtonElement>(
                '[data-testid="button-try-again"], [data-testid="button-record"]',
              );
              btn?.focus();
            }}
          />
        );
      })()}
    </div>
  );
}
