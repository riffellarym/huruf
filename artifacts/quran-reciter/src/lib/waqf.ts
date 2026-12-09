import rawWaqfQabih from "@data/waqf-qabih.json";

export interface WaqfQabihEntry {
  verse_key: string;
  word_position: number;
  reason_en: string;
  source: string;
}

export const WAQF_QABIH_LIST: WaqfQabihEntry[] = rawWaqfQabih as WaqfQabihEntry[];

export type WaqfSignKind =
  | "must_stop" // م (U+06D8)
  | "stop_preferred" // قلى (U+06D7)
  | "either" // ج (U+06DA)
  | "continue_preferred" // صلى (U+06D6)
  | "dont_stop" // لا (U+06D9)
  | "muanaqah"; // ∴ (U+06DB)

export interface WaqfSignMeta {
  kind: WaqfSignKind;
  glyph: string;
  displaySign: string;
  label: string;
  shortRule: string;
  plainEnglish: string;
}

export const WAQF_SIGN_INFO: Record<WaqfSignKind, WaqfSignMeta> = {
  must_stop: {
    kind: "must_stop",
    glyph: "\u06D8",
    displaySign: "م",
    label: "Must stop (م)",
    shortRule: "Good stop — required",
    plainEnglish:
      "Compulsory stop (Waqf Lazim). Continuing without stopping here can change the meaning.",
  },
  stop_preferred: {
    kind: "stop_preferred",
    glyph: "\u06D7",
    displaySign: "قلى",
    label: "Stop preferred (قلى)",
    shortRule: "Good stop",
    plainEnglish:
      "Stopping is preferred (Al-Waqf Awla), though continuing is also permitted.",
  },
  either: {
    kind: "either",
    glyph: "\u06DA",
    displaySign: "ج",
    label: "Either (ج)",
    shortRule: "Fine",
    plainEnglish:
      "Permissible stop (Waqf Ja'iz). Stopping and continuing are equally good here.",
  },
  continue_preferred: {
    kind: "continue_preferred",
    glyph: "\u06D6",
    displaySign: "صلى",
    label: "Continue preferred (صلى)",
    shortRule: "Note",
    plainEnglish:
      "Continuing is preferred (Al-Wasl Awla). Stopping is allowed if you need breath, but try to continue.",
  },
  dont_stop: {
    kind: "dont_stop",
    glyph: "\u06D9",
    displaySign: "لا",
    label: "Don't stop (لا)",
    shortRule: "Warning",
    plainEnglish:
      "Do not stop here (La Waqf). The phrase is still connected to what follows; if you stopped for breath, go back to restart the phrase.",
  },
  muanaqah: {
    kind: "muanaqah",
    glyph: "\u06DB",
    displaySign: "∴",
    label: "Pair stop (∴)",
    shortRule: "Stop at only one",
    plainEnglish:
      "Embracing stop (Mu'anaqah). These signs come in pairs: stop at only ONE of the two—not both and not neither.",
  },
};

export interface PageWordItem {
  id: number;
  verseKey: string;
  verseNumber: number;
  position: number;
  charType: string;
  textUthmani: string;
  /** Mushaf (KFGQPC) spelling for display. */
  textMushaf?: string;
  lineNumber: number;
  tajweed?: Array<{ text: string; rule: string | null }>;
}

export interface PageDetail {
  pageNumber: number;
  mushafId: number;
  verses: Array<{
    verseKey: string;
    chapterId: number;
    verseNumber: number;
    textUthmani: string;
    words: PageWordItem[];
  }>;
  lines: Array<{
    lineNumber: number;
    words: PageWordItem[];
  }>;
}

export interface IndexedPageWord extends PageWordItem {
  globalIndex: number;
  isEndOfAyah: boolean;
  waqfSign: WaqfSignKind | null;
  muanaqahPairId: number | null;
}

export function detectWaqfSign(text: string): WaqfSignKind | null {
  if (text.includes("\u06D8")) return "must_stop";
  if (text.includes("\u06D7")) return "stop_preferred";
  if (text.includes("\u06DA")) return "either";
  if (text.includes("\u06D6")) return "continue_preferred";
  if (text.includes("\u06D9")) return "dont_stop";
  if (text.includes("\u06DB")) return "muanaqah";
  return null;
}

export function buildIndexedPageWords(page: PageDetail): IndexedPageWord[] {
  const flat: IndexedPageWord[] = [];
  let muanaqahOpenPairId: number | null = null;
  let nextPairId = 1;

  for (const verse of page.verses) {
    const spokenWords = verse.words.filter((w) => w.charType === "word");
    for (let i = 0; i < spokenWords.length; i++) {
      const w = spokenWords[i];
      const waqfSign = detectWaqfSign(w.textUthmani);
      let muanaqahPairId: number | null = null;

      if (waqfSign === "muanaqah") {
        if (muanaqahOpenPairId === null) {
          muanaqahPairId = nextPairId;
          muanaqahOpenPairId = nextPairId;
          nextPairId += 1;
        } else {
          muanaqahPairId = muanaqahOpenPairId;
          muanaqahOpenPairId = null;
        }
      }

      flat.push({
        ...w,
        globalIndex: flat.length,
        isEndOfAyah: i === spokenWords.length - 1,
        waqfSign,
        muanaqahPairId,
      });
    }
  }

  return flat;
}

export type StopSeverity = "good" | "fine" | "note" | "warning" | "serious";
export type MarkerColor = "green" | "amber" | "red";

export interface IbtidaCheck {
  ok: boolean;
  kind: "ok" | "skipped_words" | "mid_phrase_restart";
  message: string;
}

export interface PageStopResult {
  id: string;
  wordGlobalIndex: number;
  wordId: number;
  verseKey: string;
  wordPosition: number;
  wordText: string;
  lineNumber: number;
  waqfSign: WaqfSignKind | null;
  isEndOfAyah: boolean;
  /** True when the learner passed a compulsory م sign or missed both ∴ signs without stopping. */
  missedStop?: boolean;
  pauseMs?: number;
  severity: StopSeverity;
  color: MarkerColor;
  badge: string;
  explanation: string;
  qabihSource?: string;
  ibtida?: IbtidaCheck;
}

export interface StopEventInput {
  stopWordIndex: number;
  pauseMs: number;
  nextSegmentStartIndex: number | null;
  nextSegmentFirstMatchedOffset?: number;
}

function severityToColor(severity: StopSeverity): MarkerColor {
  if (severity === "good" || severity === "fine") return "green";
  if (severity === "note") return "amber";
  return "red";
}

function findWaqfQabih(verseKey: string, wordPosition: number): WaqfQabihEntry | undefined {
  return WAQF_QABIH_LIST.find(
    (entry) => entry.verse_key === verseKey && entry.word_position === wordPosition,
  );
}

export function classifyStopsAndIbtida(
  words: IndexedPageWord[],
  stopEvents: StopEventInput[],
): PageStopResult[] {
  const results: PageStopResult[] = [];
  const stoppedIndices = new Set(stopEvents.map((e) => e.stopWordIndex));

  // Track which mu'anaqah (∴) pairs had stops
  const muanaqahPairs = new Map<number, IndexedPageWord[]>();
  for (const w of words) {
    if (w.waqfSign === "muanaqah" && w.muanaqahPairId !== null) {
      const list = muanaqahPairs.get(w.muanaqahPairId) ?? [];
      list.push(w);
      muanaqahPairs.set(w.muanaqahPairId, list);
    }
  }

  for (let i = 0; i < stopEvents.length; i++) {
    const ev = stopEvents[i];
    const word = words[ev.stopWordIndex];
    if (!word) continue;

    let severity: StopSeverity;
    let badge: string;
    let explanation: string;
    let qabihSource: string | undefined;

    const qabih = findWaqfQabih(word.verseKey, word.position);

    if (qabih) {
      severity = "serious";
      badge = "Serious";
      explanation = `This stop changes the meaning. ${qabih.reason_en}`;
      qabihSource = qabih.source;
    } else if (word.waqfSign === "must_stop") {
      severity = "good";
      badge = "Good · م";
      explanation = WAQF_SIGN_INFO.must_stop.plainEnglish;
    } else if (word.waqfSign === "stop_preferred") {
      severity = "good";
      badge = "Good · قلى";
      explanation = WAQF_SIGN_INFO.stop_preferred.plainEnglish;
    } else if (word.waqfSign === "either") {
      severity = "fine";
      badge = "Fine · ج";
      explanation = WAQF_SIGN_INFO.either.plainEnglish;
    } else if (word.waqfSign === "continue_preferred") {
      severity = "note";
      badge = "Note · صلى";
      explanation = WAQF_SIGN_INFO.continue_preferred.plainEnglish;
    } else if (word.waqfSign === "dont_stop") {
      severity = "warning";
      badge = "Warning · لا";
      explanation = WAQF_SIGN_INFO.dont_stop.plainEnglish;
    } else if (word.waqfSign === "muanaqah" && word.muanaqahPairId !== null) {
      const pair = muanaqahPairs.get(word.muanaqahPairId) ?? [];
      const stoppedCount = pair.filter((pw) => stoppedIndices.has(pw.globalIndex)).length;
      if (stoppedCount === 1) {
        severity = "good";
        badge = "Good · ∴";
        explanation =
          "Pair stop (∴) — well done stopping at just one of the two signs.";
      } else {
        severity = "warning";
        badge = "Warning · ∴";
        explanation =
          "Pair stop (∴) — you stopped at both signs in the pair. Stop at only one of the two.";
      }
    } else if (word.isEndOfAyah) {
      severity = "fine";
      badge = "Fine · End of ayah";
      explanation = "End of ayah — natural and complete place to stop.";
    } else {
      severity = "note";
      badge = "Note · Mid-phrase";
      explanation = "Stopping here can cut the meaning.";
    }

    // Ibtida (restart) check after this stop
    let ibtida: IbtidaCheck | undefined;
    if (ev.nextSegmentStartIndex !== null && ev.stopWordIndex < words.length - 1) {
      const expectedNext = ev.stopWordIndex + 1;
      const actualStart = ev.nextSegmentStartIndex + (ev.nextSegmentFirstMatchedOffset ?? 0);
      const needsPhraseRestart =
        severity === "serious" ||
        word.waqfSign === "dont_stop" ||
        (!word.isEndOfAyah && !word.waqfSign);

      if (actualStart > expectedNext) {
        ibtida = {
          ok: false,
          kind: "skipped_words",
          message: `Ibtida: skipped ${actualStart - expectedNext} word(s) after stopping. Restart at the next word or the start of the phrase.`,
        };
      } else if (actualStart < expectedNext) {
        // Learner backed up to repeat earlier words — check if they backed up to a clean phrase start
        const restartWord = words[actualStart];
        const prevBeforeRestart = actualStart > 0 ? words[actualStart - 1] : null;
        const cleanStart =
          actualStart === 0 ||
          prevBeforeRestart?.isEndOfAyah ||
          Boolean(prevBeforeRestart?.waqfSign);
        if (cleanStart) {
          ibtida = {
            ok: true,
            kind: "ok",
            message: `Ibtida: restarted cleanly from "${restartWord?.textUthmani ?? ""}".`,
          };
        } else {
          ibtida = {
            ok: false,
            kind: "mid_phrase_restart",
            message:
              "Ibtida: restarted mid-phrase. Go back to the start of the phrase or ayah before continuing.",
          };
        }
      } else if (needsPhraseRestart) {
        ibtida = {
          ok: false,
          kind: "mid_phrase_restart",
          message:
            "Ibtida: continued mid-phrase after an incomplete stop. Go back a few words to restart the phrase cleanly.",
        };
      } else {
        ibtida = {
          ok: true,
          kind: "ok",
          message: "Ibtida: restarted cleanly at the next word.",
        };
      }
    }

    results.push({
      id: `stop-${ev.stopWordIndex}-${i}`,
      wordGlobalIndex: word.globalIndex,
      wordId: word.id,
      verseKey: word.verseKey,
      wordPosition: word.position,
      wordText: word.textUthmani,
      lineNumber: word.lineNumber,
      waqfSign: word.waqfSign,
      isEndOfAyah: word.isEndOfAyah,
      pauseMs: ev.pauseMs,
      severity,
      color: severityToColor(severity),
      badge,
      explanation,
      qabihSource,
      ibtida,
    });
  }

  // Check for must-stop signs (م) that were passed without stopping
  for (const w of words) {
    if (w.waqfSign === "must_stop" && !stoppedIndices.has(w.globalIndex)) {
      results.push({
        id: `missed-must-stop-${w.globalIndex}`,
        wordGlobalIndex: w.globalIndex,
        wordId: w.id,
        verseKey: w.verseKey,
        wordPosition: w.position,
        wordText: w.textUthmani,
        lineNumber: w.lineNumber,
        waqfSign: "must_stop",
        isEndOfAyah: w.isEndOfAyah,
        missedStop: true,
        severity: "warning",
        color: "red",
        badge: "Warning · Missed م",
        explanation:
          "You passed a must-stop sign (م) without stopping. Stopping here is required so the meaning stays intact.",
      });
    }
  }

  // Check for mu'anaqah (∴) pairs where NEITHER sign was stopped at
  for (const [pairId, pair] of muanaqahPairs.entries()) {
    if (pair.length >= 2) {
      const stoppedCount = pair.filter((pw) => stoppedIndices.has(pw.globalIndex)).length;
      if (stoppedCount === 0) {
        const first = pair[0];
        results.push({
          id: `missed-muanaqah-${pairId}`,
          wordGlobalIndex: first.globalIndex,
          wordId: first.id,
          verseKey: first.verseKey,
          wordPosition: first.position,
          wordText: first.textUthmani,
          lineNumber: first.lineNumber,
          waqfSign: "muanaqah",
          isEndOfAyah: first.isEndOfAyah,
          missedStop: true,
          severity: "warning",
          color: "red",
          badge: "Warning · Missed ∴",
          explanation:
            "Pair stop (∴) — you did not stop at either sign in this pair. Stop at one of the two.",
        });
      }
    }
  }

  return results.sort((a, b) => a.wordGlobalIndex - b.wordGlobalIndex);
}
