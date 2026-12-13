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
import { BookMarked, CheckCircle2, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2, RefreshCw } from "lucide-react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReciteSection } from "@/components/recite-section";
import { HowToFixPanel } from "@/components/how-to-fix-panel";
import { ReportAiFeedback } from "@/components/report-ai-feedback";
import { TrackBanner } from "@/components/track-banner";
import { ChallengeBanner } from "@/components/challenge-banner";
import { lessonById } from "@/lib/lessons";
import {
  challengeById,
  findTargetIndexes,
  loadChallengeProgress,
  recordChallengeAttempt,
  type ChallengeProgress,
} from "@/lib/challenges";
import { TajweedLegend, TajweedText } from "@/components/tajweed-text";
import { categoriesIn } from "@/lib/tajweed";
import {
  filterForLevel,
  isPass,
  translitPolicy,
  loadProgress,
  markPassed,
  nextVerse,
  trackUrl,
  type TrackLevel,
  type TrackProgress,
} from "@/lib/track";
import { TafsirPanel } from "@/components/tafsir-panel";
import { HadithButton } from "@/components/reward-reminder";
import { SaveWordButton } from "@/components/save-word-button";
import { cn } from "@/lib/utils";
import { mushafOf } from "@/lib/mushaf";
import { ModelHeardPanel } from "@/components/model-heard-panel";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

type SurahOrder = "beginner" | "mushaf";
const SURAH_ORDER_KEY = "huruf.surahOrder";
const readSurahOrder = (): SurahOrder => {
  try {
    return localStorage.getItem(SURAH_ORDER_KEY) === "mushaf" ? "mushaf" : "beginner";
  } catch {
    return "beginner";
  }
};

// Auto-next: move on when the recitation has no mistakes
const AUTO_NEXT_KEY = "huruf.autoNext";
const AUTO_NEXT_DELAY_MS = 1500;
const readAutoNext = () => {
  try {
    return localStorage.getItem(AUTO_NEXT_KEY) === "1";
  } catch {
    return false;
  }
};

const toArabicDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

// Opened from the learning track (/?verse=112:2&level=1) or a challenge (/?verse=15:22&challenge=words-1)
const readTrackParams = (): {
  chapter: number; ayah: number; level: TrackLevel | null; challenge: string | null; lesson: string | null; focus: string | null;
} => {
  const q = new URLSearchParams(window.location.search);
  const m = /^(\d{1,3}):(\d{1,3})$/.exec(q.get("verse") ?? "");
  const lv = q.get("level");
  return {
    chapter: m ? Number(m[1]) : 1,
    ayah: m ? Number(m[2]) : 1,
    level: lv === "1" ? 1 : lv === "2" ? 2 : null,
    challenge: q.get("challenge"),
    lesson: q.get("lesson"),
    focus: q.get("focus"),
  };
};

export default function Practice() {
  const [initial] = useState(readTrackParams);
  const [chapterId, setChapterId] = useState(initial.chapter);
  const [ayah, setAyah] = useState(initial.ayah);
  const [trackLevel] = useState<TrackLevel | null>(initial.level);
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

  // Surah list order: "beginner" = Al-Fatihah, Juz' 30, then 2–77; "mushaf" = 1–114
  const [surahOrder, setSurahOrder] = useState<SurahOrder>(readSurahOrder);
  const changeSurahOrder = (o: SurahOrder) => {
    setSurahOrder(o);
    try { localStorage.setItem(SURAH_ORDER_KEY, o); } catch { /* storage unavailable */ }
  };
  const apiChapters = chaptersQ.data?.chapters;
  const chapters = useMemo(() => {
    const list = apiChapters ?? [];
    return surahOrder === "mushaf" ? [...list].sort((a, b) => a.id - b.id) : list;
  }, [apiChapters, surahOrder]);
  const chapter = chapters.find((c) => c.id === chapterId);
  const versesCount = chapter?.versesCount ?? verse?.chapterVersesCount ?? 7;
  const isPrelive = chaptersQ.data?.environment === "prelive";
  const errStatus = (verseQ.error as { status?: number } | null)?.status;
  const notInPrelive = verseQ.isError && errStatus === 404;

  const [showTranslation, setShowTranslation] = useState(true);
  const [showTranslit, setShowTranslit] = useState(true);
  // in the learning track, transliteration fades: shown, then peek-only, then gone
  const translit = translitPolicy(trackLevel, verseKey);
  useEffect(() => {
    setShowTranslit(translit === "on");
  }, [translit]);
  const [speed, setSpeed] = useState<0.75 | 1>(1);
  const [analysis, setAnalysis] = useState<AnalyzeRecitationResult | null>(null);
  const [fixWordPos, setFixWordPos] = useState<number | null>(null);
  const [recordingBlob, setRecordingBlob] = useState<Blob | null>(null);
  const reciteSectionRef = useRef<HTMLDivElement | null>(null);
  // In the learning track, Level 1 shows only clear mistakes (اللحن الجلي)
  const shownAnalysis = useMemo(() => filterForLevel(analysis, trackLevel), [analysis, trackLevel]);
  // Corrections one at a time: a gentle summary first, then each mistake in turn (clear ones before tajweed)
  const [stepMode, setStepMode] = useState(() => {
    try {
      return localStorage.getItem("huruf.corrections") !== "all";
    } catch {
      return true;
    }
  });
  const flaggedOrdered = useMemo(
    () =>
      (shownAnalysis?.words ?? [])
        .filter((w) => w.status !== "correct")
        .sort((a, b) => (a.status === "minor" ? 1 : 0) - (b.status === "minor" ? 1 : 0) || a.position - b.position)
        .map((w) => w.position),
    [shownAnalysis],
  );
  const [revealed, setRevealed] = useState(0);
  useEffect(() => {
    setRevealed(0);
  }, [shownAnalysis]);
  const hiddenPositions = useMemo(
    () => new Set(stepMode ? flaggedOrdered.slice(revealed) : []),
    [stepMode, flaggedOrdered, revealed],
  );
  const hiddenRef = useRef(hiddenPositions);
  hiddenRef.current = hiddenPositions;
  const changeStepMode = (on: boolean) => {
    setStepMode(on);
    try {
      localStorage.setItem("huruf.corrections", on ? "step" : "all");
    } catch {
      /* storage unavailable */
    }
  };

  const analysisByPos = useMemo(() => {
    const map = new Map<number, WordAnalysis>();
    for (const w of shownAnalysis?.words ?? []) {
      map.set(w.position, w);
    }
    return map;
  }, [shownAnalysis]);

  const [trackProgress, setTrackProgress] = useState<TrackProgress>(loadProgress);
  const [justPassed, setJustPassed] = useState<string | null>(null);
  useEffect(() => {
    if (!trackLevel || !shownAnalysis || shownAnalysis.verseKey !== verseKey || !isPass(shownAnalysis)) return;
    if (!trackProgress.passed[trackLevel][verseKey]) setJustPassed(verseKey);
    setTrackProgress(markPassed(trackLevel, verseKey, "ai"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownAnalysis, trackLevel, verseKey]);

  // Challenge mode: highlight the words in focus and record each analysed attempt
  const challenge = useMemo(() => challengeById(initial.challenge), [initial.challenge]);
  const challengeActive = Boolean(challenge && challenge.refs.includes(verseKey));
  // Opened from a lesson example: highlight the example on the ayah it came from
  const lesson = useMemo(() => lessonById(initial.lesson), [initial.lesson]);
  const lessonActive = Boolean(lesson && initial.focus && verseKey === `${initial.chapter}:${initial.ayah}`);
  const focusPositions = useMemo(() => {
    const set = new Set<number>();
    const targets = challenge && challengeActive ? challenge.targets : lessonActive && initial.focus ? [initial.focus] : [];
    if (targets.length === 0 || !verse || verse.verseKey !== verseKey) return set;
    const spoken = verse.words.filter((w) => w.charType === "word");
    for (const i of findTargetIndexes(spoken.map((w) => w.textUthmani), targets)) {
      const w = spoken[i];
      if (w) set.add(w.position);
    }
    return set;
  }, [challenge, challengeActive, lessonActive, initial.focus, verse, verseKey]);
  const [challengeProgress, setChallengeProgress] = useState<ChallengeProgress>(loadChallengeProgress);
  const [challengeResult, setChallengeResult] = useState<{ verseKey: string; passed: boolean; mastered: boolean } | null>(null);
  const recordedAnalysis = useRef<AnalyzeRecitationResult | null>(null);
  useEffect(() => {
    if (!challenge || !challengeActive || !analysis || analysis.verseKey !== verseKey) return;
    if (recordedAnalysis.current === analysis) return;
    if (challenge.targets.length > 0 && focusPositions.size === 0) return; // wait for the ayah's words
    recordedAnalysis.current = analysis;
    const r = recordChallengeAttempt(challenge, verseKey, analysis, focusPositions);
    setChallengeProgress(r.progress);
    setChallengeResult({ verseKey, passed: r.passed, mastered: r.mastered });
  }, [analysis, challenge, challengeActive, verseKey, focusPositions]);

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
    if (wa && wa.status !== "correct" && !hiddenRef.current.has(w.position)) {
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

  // Where "next" goes: the learning track's next ayah, the challenge's next ayah, or the next ayah in the surah list
  const autoNextKey = useMemo(() => {
    if (trackLevel) return nextVerse(verseKey);
    if (challenge && challengeActive) {
      const i = challenge.refs.indexOf(verseKey);
      return challenge.refs[i + 1] ?? null;
    }
    if (ayah < versesCount) return `${chapterId}:${ayah + 1}`;
    const nc = chapters[idx + 1];
    return nc ? `${nc.id}:1` : null;
  }, [trackLevel, verseKey, challenge, challengeActive, ayah, versesCount, chapterId, chapters, idx]);
  const goToKey = (k: string) => {
    const [c, v] = k.split(":").map(Number);
    go(c!, v!);
    if (trackLevel) window.history.replaceState(null, "", trackUrl(trackLevel, k));
  };

  const [autoNext, setAutoNext] = useState(readAutoNext);
  const toggleAutoNext = () => {
    const on = !autoNext;
    setAutoNext(on);
    try { localStorage.setItem(AUTO_NEXT_KEY, on ? "1" : "0"); } catch { /* storage unavailable */ }
  };
  const [pendingNext, setPendingNext] = useState<string | null>(null);
  const autoHandled = useRef<AnalyzeRecitationResult | null>(null);
  const allCorrect = Boolean(
    shownAnalysis &&
      shownAnalysis.status === "ok" &&
      shownAnalysis.verseKey === verseKey &&
      shownAnalysis.words.length > 0 &&
      shownAnalysis.words.every((w) => w.status === "correct"),
  );
  useEffect(() => {
    if (!autoNext || !allCorrect || !autoNextKey || autoHandled.current === shownAnalysis) return;
    autoHandled.current = shownAnalysis;
    setPendingNext(autoNextKey);
  }, [autoNext, allCorrect, autoNextKey, shownAnalysis]);
  // Cancel when the ayah changes, the switch goes off, or a new recording starts
  useEffect(() => {
    if (!autoNext || !shownAnalysis) setPendingNext(null);
  }, [autoNext, shownAnalysis]);
  useEffect(() => {
    setPendingNext(null);
  }, [verseKey]);
  const goToKeyRef = useRef(goToKey);
  goToKeyRef.current = goToKey;
  useEffect(() => {
    if (!pendingNext) return;
    const t = window.setTimeout(() => goToKeyRef.current(pendingNext), AUTO_NEXT_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [pendingNext]);

  const groups = useMemo(() => ({
    first: chapters.filter((c) => c.id === 1 || c.isJuz30),
    rest: chapters.filter((c) => !(c.id === 1 || c.isJuz30)),
  }), [chapters]);

  const reciters = recitersQ.data?.reciters ?? [];
  const activePos = wordPlaying ?? syncPos;

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-40 space-y-4">
        {lesson && lessonActive && !challengeActive && (
          <section className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 flex items-start gap-2.5" aria-label="Lesson example" data-testid="banner-lesson">
            <BookMarked className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
            <div className="flex-1 min-w-0 text-sm">
              <p className="font-medium">Lesson {lesson.number}: {lesson.title}</p>
              <p className="text-xs text-muted-foreground">
                {focusPositions.size > 0 ? "The example is highlighted in the ayah below." : "Find the example in the ayah below."} Listen first, then record yourself.
              </p>
            </div>
            <Link href={`/lessons/${lesson.id}`} className={cn("text-xs font-medium text-primary underline underline-offset-2 rounded", FOCUS_RING)} data-testid="link-back-to-lesson">
              Lesson
            </Link>
          </section>
        )}

        {challenge && challengeActive && (
          <ChallengeBanner
            item={challenge}
            verseKey={verseKey}
            progress={challengeProgress[challenge.id]}
            lastResult={challengeResult && challengeResult.verseKey === verseKey ? challengeResult : null}
            focusFound={focusPositions.size > 0}
            onGo={(vk) => {
              const [c, v] = vk.split(":").map(Number);
              go(c!, v!);
            }}
          />
        )}

        {trackLevel && (
          <TrackBanner
            level={trackLevel}
            verseKey={verseKey}
            hasResult={Boolean(shownAnalysis && shownAnalysis.verseKey === verseKey)}
            passed={trackProgress.passed[trackLevel][verseKey]}
            justPassed={justPassed === verseKey}
            nextVerseKey={nextVerse(verseKey)}
            onNext={() => {
              const nk = nextVerse(verseKey);
              if (!nk) return;
              const [c, v] = nk.split(":").map(Number);
              go(c!, v!);
              window.history.replaceState(null, "", trackUrl(trackLevel, nk));
            }}
            onTeacherPass={() => setTrackProgress(markPassed(trackLevel, verseKey, "teacher"))}
          />
        )}

        {/* Surah order */}
        <div className="rise flex flex-wrap items-center justify-between gap-2" style={{ animationDelay: ".06s" }}>
          <HadithButton className="shrink-0 whitespace-nowrap px-3 gap-1.5 text-[13px] sm:px-3.5 sm:gap-2 sm:text-sm" />
          <div className="flex items-center gap-2 ml-auto shrink-0">
          <span id="surah-order-label" className="text-xs text-muted-foreground sr-only sm:not-sr-only">Surah order</span>
          <div role="radiogroup" aria-labelledby="surah-order-label" className="inline-flex rounded-xl border bg-card/80 p-1">
            {([["beginner", "Beginner"], ["mushaf", "Mushaf"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={surahOrder === value}
                data-testid={`button-surah-order-${value}`}
                onClick={() => changeSurahOrder(value)}
                className={cn(
                  "min-h-9 px-3 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  surahOrder === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          </div>
        </div>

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
                {(surahOrder === "mushaf"
                  ? [["All surahs (Mushaf order)", chapters]]
                  : [["Al-Fatihah & Juz' 30", groups.first], ["Surahs 2 to 77", groups.rest]]
                ).map(([label, list]) => (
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
        <section className="rise relative rounded-[28px] quran-card text-primary-foreground overflow-hidden shadow-[0_24px_50px_-28px_hsl(220_55%_10%/0.75)]" style={{ animationDelay: ".16s" }}>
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
                <div dir="rtl" lang="ar" className="mushaf-page font-quran mt-6 px-3 py-4 sm:px-5 text-[32px] sm:text-[38px] leading-[2.1] text-right flex flex-wrap items-start gap-x-1.5 gap-y-3" data-testid="text-arabic">
                  {verse.words.map((w) => {
                    if (w.charType === "end") {
                      return (
                        <span key={w.id} className="inline-grid place-items-center mx-1 mt-2 h-11 min-w-11 px-1 rounded-full border border-accent/70 text-[hsl(30_70%_38%)] text-[22px] align-middle">
                          {w.textUthmani || toArabicDigits(verse.verseNumber)}
                        </span>
                      );
                    }
                    if (w.charType !== "word") {
                      return <span key={w.id} className="mx-1">{mushafOf(w)}</span>;
                    }
                    const wa = hiddenPositions.has(w.position) ? undefined : analysisByPos.get(w.position);
                    const isActive = activePos === w.position;
                    const isSelected = tappedWord?.id === w.id;
                    const isFocus = focusPositions.has(w.position);
                    const statusStyle =
                      wa?.status === "correct"
                        ? "bg-emerald-500/15 ring-1 ring-emerald-600/50"
                        : wa?.status === "minor"
                          ? "bg-amber-400/25 ring-1 ring-amber-500/70"
                          : wa?.status === "wrong" || wa?.status === "missed"
                            ? "bg-rose-500/20 ring-1 ring-rose-500/70"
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
                              ? cn(statusStyle, isSelected && "ring-2 ring-accent")
                              : isSelected
                                ? "bg-black/[0.06] ring-2 ring-accent"
                                : isFocus
                                  ? "bg-accent/15 ring-2 ring-accent/70"
                                  : "hover:bg-black/5",
                        )}
                        data-focus={isFocus ? "true" : undefined}
                      >
                        <TajweedText className="leading-[1.85]" parts={w.tajweed} text={mushafOf(w)} enabled={!isActive} />
                        {!statusLabel && isFocus && !isActive && (
                          <span dir="ltr" className="font-sans text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full -mt-1 mb-0.5 leading-none bg-accent/25 text-[hsl(30_70%_30%)]">
                            Focus
                          </span>
                        )}
                        {statusLabel && (
                          <span
                            dir="ltr"
                            className={cn(
                              "font-sans text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full -mt-1 mb-0.5 leading-none",
                              isActive
                                ? "bg-accent-foreground/15 text-accent-foreground"
                                : wa?.status === "correct"
                                  ? "bg-emerald-600/15 text-emerald-900"
                                  : wa?.status === "minor"
                                    ? "bg-amber-500/25 text-amber-950"
                                    : "bg-rose-600/15 text-rose-900",
                            )}
                          >
                            {statusLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* under the verse: the hint, or the tapped word's sound and meaning */}
                {!tappedWord && (
                  <p className="mt-3 text-center text-sm text-primary-foreground/60 leading-relaxed" data-testid="text-tap-hint">
                    Tap any word to hear it alone, with its sound and meaning.
                  </p>
                )}
                {tappedWord && (
                <div className="mt-3 rounded-2xl bg-primary-foreground/[0.06] px-4 py-3 transition-all space-y-3" data-testid="panel-word-detail">
                  {tappedWord ? (
                    <>
                      <div key={tappedWord.id} className="rise flex items-center gap-4">
                        <span dir="rtl" className="font-quran text-[30px] text-accent leading-none">{mushafOf(tappedWord)}</span>
                        <div className="min-w-0 flex-1">
                          {translit !== "off" && (
                            <p className="font-serif italic text-lg leading-tight" data-testid="text-word-translit">{tappedWord.transliteration ?? "—"}</p>
                          )}
                          <p className="text-sm text-primary-foreground/70" data-testid="text-word-meaning">{tappedWord.translation ?? "No meaning available"}</p>
                        </div>
                        <SaveWordButton
                          verseKey={verseKey}
                          word={tappedWord}
                        />
                        <button type="button" onClick={() => tapWord(tappedWord)} aria-label="Replay word" data-testid="button-replay-word"
                          className={cn("h-11 w-11 grid place-items-center rounded-full border border-accent/50 text-accent", wordPlaying && "bg-accent text-accent-foreground", FOCUS_RING)}>
                          <Volume2 className="h-4 w-4" />
                        </button>
                      </div>
                      {(() => {
                        const wa = analysisByPos.get(tappedWord.position);
                        if (!wa || wa.mistakes.length === 0 || hiddenPositions.has(tappedWord.position)) return null;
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
                                <ReportAiFeedback
                                  verseKey={verse.verseKey}
                                  wordPosition={wa.position}
                                  word={wa.word}
                                  mistakeType={m.type}
                                  remark={m.remark}
                                />
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </>
                  ) : null}
                </div>
                )}
                <TajweedLegend present={categoriesIn(verse.words)} className="mt-4 text-primary-foreground/85" />

                {/* Listen: the reciter's audio (the record button is in the sticky dock) */}
                {!notInPrelive && (
                  <section aria-label="Listen to the reciter" className="mt-4 rounded-2xl bg-primary-foreground/[0.06] p-3" data-testid="section-listen">
            <div className="h-1 rounded-full bg-primary-foreground/15 overflow-hidden mb-3" data-testid="bar-progress">
              <div className="h-full w-full bg-accent origin-left" style={{ transform: `scaleX(${Math.min(progress, 1)})` }} />
            </div>
            <div className="flex items-center gap-2">
              <button type="button" data-testid="button-play" onClick={togglePlay} disabled={!rec} aria-label={playing ? "Pause" : "Play ayah"}
                className={cn("h-12 w-12 shrink-0 grid place-items-center rounded-full bg-accent text-accent-foreground disabled:opacity-40 active:scale-95 transition-transform", FOCUS_RING)}>
                {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-px" />}
              </button>
              <button type="button" data-testid="button-replay" onClick={() => play(true)} disabled={!rec} aria-label="Replay ayah"
                className={cn("h-11 w-11 shrink-0 grid place-items-center rounded-full bg-primary-foreground/10 text-primary-foreground disabled:opacity-40 active:scale-95 transition-transform", FOCUS_RING)}>
                <RotateCcw className="h-4 w-4" />
              </button>
              <div className="flex-1 min-w-0">
                {reciters.length > 1 ? (
                  <Select value={reciterId !== undefined ? String(reciterId) : ""} onValueChange={(v) => setReciterId(Number(v))}>
                    <SelectTrigger data-testid="select-reciter" className="h-11 rounded-xl border-0 bg-transparent px-2 text-sm text-primary-foreground [&_svg]:text-primary-foreground/70">
                      <SelectValue placeholder="Reciter" />
                    </SelectTrigger>
                    <SelectContent>
                      {reciters.map((r) => (
                        <SelectItem key={r.id} value={String(r.id)}>{r.name}{r.style ? ` · ${r.style}` : ""}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="px-2 text-sm truncate text-primary-foreground" data-testid="text-reciter">{rec?.reciterName ?? reciters[0]?.name ?? "Loading reciter"}</p>
                )}
              </div>
              <div className="flex shrink-0 rounded-full bg-primary-foreground/10 p-0.5" role="group" aria-label="Playback speed">
                {([0.75, 1] as const).map((s) => (
                  <button key={s} type="button" data-testid={`button-speed-${s}`} onClick={() => setSpeed(s)}
                    className={cn("min-h-[44px] px-3 rounded-full text-xs tabular-nums transition-colors", speed === s ? "bg-primary-foreground text-primary" : "text-primary-foreground/70", FOCUS_RING)}>
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          </section>
                )}
              </>
            ) : null}
          </div>
        </section>

        {/* Recite (Feature F3) */}
        {verse && !notInPrelive && (
          <div ref={reciteSectionRef}>
            <ReciteSection
              onRecordingChange={setRecordingBlob}
              verseKey={verse.verseKey}
              textUthmani={verse.textUthmani}
              hasReferenceAudio={Boolean(rec)}
              referencePlaying={playing}
              analysis={shownAnalysis}
              onAnalysisChange={setAnalysis}
              disclosure={{
                stepMode,
                hidden: hiddenPositions,
                revealed: Math.min(revealed, flaggedOrdered.length),
                total: flaggedOrdered.length,
                onNext: () => {
                  const pos = flaggedOrdered[revealed];
                  setRevealed((r) => r + 1);
                  const found = verse.words.find((w) => w.position === pos && w.charType === "word");
                  // after the reveal is applied, open the word
                  if (found) window.setTimeout(() => tapWord(found), 60);
                },
                onAll: () => setRevealed(flaggedOrdered.length),
                onStepModeChange: changeStepMode,
              }}
              onSelectFlaggedWord={(pos) => {
                const found = verse.words.find((w) => w.position === pos && w.charType === "word");
                if (found) tapWord(found);
              }}
              onStopAllAudio={stopAllAudio}
              onPlayReference={(fromStart, onComplete) => play(fromStart, onComplete)}
              onPauseReference={() => stopRef(false)}
              dockAccessory={
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoNext}
                  onClick={toggleAutoNext}
                  data-testid="toggle-auto-next"
                  title="Go to the next ayah automatically when your recitation has no mistakes"
                  className={cn("shrink-0 min-h-[44px] flex items-center gap-2 pl-2 pr-1 rounded-xl text-xs font-medium text-muted-foreground", FOCUS_RING)}
                >
                  <span className="leading-tight text-right">Auto<br />next</span>
                  <span className={cn("relative h-6 w-10 rounded-full transition-colors", autoNext ? "bg-accent" : "bg-muted-foreground/30")} aria-hidden>
                    <span className={cn("absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", autoNext && "translate-x-4")} />
                  </span>
                </button>
              }
              dockNotice={
                pendingNext ? (
                  <div role="status" className="relative overflow-hidden rounded-2xl bg-emerald-600/10 border border-emerald-600/25 pl-3 pr-1.5 py-1.5 flex items-center gap-2 text-sm" data-testid="notice-auto-next">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden />
                    <span className="flex-1 min-w-0 text-emerald-900">No mistakes. Moving to ayah {pendingNext}…</span>
                    <button type="button" onClick={() => goToKey(pendingNext)} data-testid="button-auto-next-now"
                      className={cn("min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium", FOCUS_RING)}>
                      Go now
                    </button>
                    <button type="button" onClick={() => setPendingNext(null)} data-testid="button-auto-next-stay"
                      className={cn("min-h-[36px] px-3 rounded-lg text-xs font-medium text-emerald-900", FOCUS_RING)}>
                      Stay
                    </button>
                    <span key={pendingNext} className="autonext-bar absolute left-0 bottom-0 h-0.5 w-full bg-emerald-600 origin-left" style={{ animationDuration: `${AUTO_NEXT_DELAY_MS}ms` }} aria-hidden />
                  </div>
                ) : null
              }
            />
            <ModelHeardPanel analysis={shownAnalysis} />
          </div>
        )}

        {/* Translation and transliteration */}
        {verse && !notInPrelive && (
          <section className="rise space-y-3" style={{ animationDelay: ".24s" }}>
            <div className="flex gap-2">
              {([
                ...(translit === "off" ? [] : [[translit === "peek" ? "Peek transliteration" : "Transliteration", showTranslit, setShowTranslit, "translit"] as const]),
                ["Translation", showTranslation, setShowTranslation, "translation"] as const,
              ]).map(([l, on, set, id]) => (
                <button key={id} type="button" data-testid={`toggle-${id}`} onClick={() => set(!on)} aria-pressed={on}
                  className={cn("min-h-[44px] px-4 rounded-full text-xs tracking-wide border transition-colors",
                    on ? "bg-foreground text-background border-foreground" : "bg-transparent text-muted-foreground border-border", FOCUS_RING)}>
                  {l}
                </button>
              ))}
            </div>
            {translit !== "on" && (
              <p className="text-xs text-muted-foreground" data-testid="translit-note">
                {translit === "off"
                  ? "Level 2: no transliteration. Read the Arabic script, it's how the Quran is recited."
                  : "Transliteration is hidden from this lesson on. Try the Arabic first, and peek only if you're stuck."}
              </p>
            )}
            {translit !== "off" && showTranslit && verse.transliterationText && (
              <p className="font-serif italic text-[17px] leading-relaxed text-foreground/85 rise" data-testid="text-transliteration">{verse.transliterationText}</p>
            )}
            {showTranslation && verse.translationText && (
              <div className="rise border-l-2 border-accent pl-4">
                <p className="text-[16px] leading-relaxed" data-testid="text-translation">{verse.translationText}</p>
                {verse.translationName && <p className="mt-1.5 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{verse.translationName}</p>}
              </div>
            )}
            <TafsirPanel key={verseKey} verseKey={verseKey} />
          </section>
        )}

        <footer className="pt-2 pb-2 text-center text-xs text-muted-foreground" data-testid="text-attribution">
          Quran text and audio: Quran Foundation
        </footer>
      </main>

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
            ayahRecording={recordingBlob}
            onClose={() => setFixWordPos(null)}
            onStopAllAudio={stopAllAudio}
            onReciteAyahAgain={() => {
              document.querySelector<HTMLButtonElement>('[data-testid="button-record"]')?.focus();
            }}
          />
        );
      })()}
    </div>
  );
}
