import { logAnalysis } from "@/lib/mistake-log";
import type { AnalyzeRecitationResult, WordAnalysis } from "@workspace/api-client-react";
import { encodeWav16kMono } from "@/lib/wav-recorder";
import {
  classifyStopsAndIbtida,
  type IndexedPageWord,
  type PageStopResult,
  type StopEventInput,
} from "@/lib/waqf";
import { analysisHeaders, analysisOptions } from "@/lib/analysis-model";

const SAMPLE_RATE = 16000;
const FRAME_MS = 20;
const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000; // 320 samples
// A stop is a silence long enough to breathe in. Shorter gaps (between words, a sakt, a quiet ه or
// held ghunnah) are not stops.
const MIN_PAUSE_MS = 600;
// Words around the estimate sent with each stretch of speech, so the model can say where it really
// started (a restart often repeats a few words) and ended.
const BACK_WORDS = 3;
const MIN_EXTRA_WORDS = 3;
const MIN_SEGMENT_MS = 250;
const MAX_SEGMENT_MS = 28_000; // Strictly under 30 s per segment
const SEGMENT_TIMEOUT_MS = 25_000;

export interface AudioSegment {
  startSample: number;
  endSample: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  pauseAfterMs: number;
  samples: Float32Array;
}

export interface PageAnalysisResult {
  segmentsCount: number;
  wordResultsById: Record<number, WordAnalysis>;
  stops: PageStopResult[];
  failedSegments: number;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read audio"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Split 16 kHz mono audio into spoken segments separated by pauses >= 600 ms.
 * Any single segment exceeding 28 s is sub-split at its quietest internal point
 * so every segment sent to the analysis service stays strictly under 30 s.
 */
export function splitAudioAtPauses(samples: Float32Array): AudioSegment[] {
  const numFrames = Math.floor(samples.length / FRAME_SAMPLES);
  if (numFrames === 0) return [];

  const rmsPerFrame = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    let sum = 0;
    const base = f * FRAME_SAMPLES;
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const v = samples[base + i];
      sum += v * v;
    }
    rmsPerFrame[f] = Math.sqrt(sum / FRAME_SAMPLES);
  }

  // Adaptive silence threshold from 15th-percentile RMS, clamped safely
  const sorted = Array.from(rmsPerFrame).sort((a, b) => a - b);
  const p15 = sorted[Math.floor(sorted.length * 0.15)] ?? 0.01;
  const p90 = sorted[Math.floor(sorted.length * 0.9)] ?? 0.05;
  const threshold = Math.max(0.008, Math.min(0.03, Math.max(p15 * 2.2, p90 * 0.12)));

  const minPauseFrames = Math.ceil(MIN_PAUSE_MS / FRAME_MS); // 20 frames = 400 ms
  const minSegFrames = Math.ceil(MIN_SEGMENT_MS / FRAME_MS);

  const rawSegments: Array<{ startFrame: number; endFrame: number; pauseAfterFrames: number }> = [];
  let segStart: number | null = null;
  let silentRun = 0;

  for (let f = 0; f < numFrames; f++) {
    const isSilent = rmsPerFrame[f] < threshold;
    if (!isSilent) {
      if (segStart === null) segStart = f;
      silentRun = 0;
    } else if (segStart !== null) {
      silentRun += 1;
      if (silentRun >= minPauseFrames) {
        const segEnd = f - silentRun + 1;
        // Look ahead to measure full pause duration
        let pauseEnd = f;
        while (pauseEnd + 1 < numFrames && rmsPerFrame[pauseEnd + 1] < threshold) {
          pauseEnd += 1;
        }
        const totalPauseFrames = pauseEnd - segEnd + 1;
        if (segEnd - segStart >= minSegFrames) {
          rawSegments.push({
            startFrame: segStart,
            endFrame: segEnd,
            pauseAfterFrames: totalPauseFrames,
          });
        }
        segStart = null;
        silentRun = 0;
        f = pauseEnd;
      }
    }
  }

  if (segStart !== null && numFrames - segStart >= minSegFrames) {
    rawSegments.push({
      startFrame: segStart,
      endFrame: numFrames,
      pauseAfterFrames: 0,
    });
  }

  // Fallback: if entire recording was quiet/short, treat the whole clip as one segment
  if (rawSegments.length === 0) {
    rawSegments.push({ startFrame: 0, endFrame: numFrames, pauseAfterFrames: 0 });
  }

  // Sub-split any segment > 28 s at its quietest internal frame
  const maxFrames = Math.floor(MAX_SEGMENT_MS / FRAME_MS);
  const boundedSegments: Array<{ startFrame: number; endFrame: number; pauseAfterFrames: number }> = [];

  for (const seg of rawSegments) {
    let curStart = seg.startFrame;
    while (seg.endFrame - curStart > maxFrames) {
      const searchFrom = curStart + Math.floor(maxFrames * 0.6);
      const searchTo = Math.min(seg.endFrame - minSegFrames, curStart + maxFrames);
      let minRms = Infinity;
      let splitAt = Math.min(curStart + maxFrames, seg.endFrame);
      for (let f = searchFrom; f < searchTo; f++) {
        if (rmsPerFrame[f] < minRms) {
          minRms = rmsPerFrame[f];
          splitAt = f;
        }
      }
      boundedSegments.push({
        startFrame: curStart,
        endFrame: splitAt,
        pauseAfterFrames: 0,
      });
      curStart = splitAt;
    }
    boundedSegments.push({
      startFrame: curStart,
      endFrame: seg.endFrame,
      pauseAfterFrames: seg.pauseAfterFrames,
    });
  }

  return boundedSegments.map((seg) => {
    const padSamples = Math.floor(0.08 * SAMPLE_RATE); // 80 ms breathing margin
    const startSample = Math.max(0, seg.startFrame * FRAME_SAMPLES - padSamples);
    const endSample = Math.min(samples.length, seg.endFrame * FRAME_SAMPLES + padSamples);
    const startMs = Math.round((seg.startFrame * FRAME_SAMPLES * 1000) / SAMPLE_RATE);
    const endMs = Math.round((seg.endFrame * FRAME_SAMPLES * 1000) / SAMPLE_RATE);
    return {
      startSample,
      endSample,
      startMs,
      endMs,
      durationMs: Math.max(FRAME_MS, endMs - startMs),
      pauseAfterMs: seg.pauseAfterFrames * FRAME_MS,
      samples: samples.slice(startSample, endSample),
    };
  });
}

/**
 * Align spoken segments to the ordered words on the Mushaf page using character-length weighting,
 * then send each < 30 s segment to the existing POST /api/analyze endpoint and merge results.
 */
export async function analyseFullPage(params: {
  words: IndexedPageWord[];
  samples16k: Float32Array;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}): Promise<PageAnalysisResult> {
  const { words, samples16k, signal, onProgress } = params;
  const segments = splitAudioAtPauses(samples16k);
  if (segments.length === 0 || words.length === 0) {
    return {
      segmentsCount: 0,
      wordResultsById: {},
      stops: [],
      failedSegments: 0,
    };
  }

  // Weight each page word by its spoken letter count (rough duration proxy), only to choose how many
  // words to send with each stretch of speech. Where it really started and ended comes from what the
  // model heard: the words it marks "missed" at either end were not in that stretch.
  const wordWeights = words.map((w) => Math.max(2, w.textUthmani.replace(/\s+/g, "").length));
  const totalWordWeight = wordWeights.reduce((a, b) => a + b, 0);
  const totalAudioMs = segments.reduce((a, s) => a + s.durationMs, 0) || 1;
  let heardWeight = 0;
  let heardMs = 0;
  const msPerWeight = () => (heardWeight > 20 && heardMs > 0 ? heardMs / heardWeight : totalAudioMs / totalWordWeight);
  const lastIdx = words.length - 1;

  const spans: Array<{ startIdx: number; endIdx: number }> = [];
  const wordResultsById: Record<number, WordAnalysis> = {};
  let failedSegments = 0;
  let cursor = 0; // the word expected next

  const analyseWindow = async (
    seg: AudioSegment,
    winStart: number,
    winEnd: number,
  ): Promise<AnalyzeRecitationResult | null> => {
    const segWords = words.slice(winStart, winEnd + 1);
    const wavBlob = encodeWav16kMono(seg.samples);
    const audioBase64 = await blobToBase64(wavBlob);
    const segController = new AbortController();
    const timeoutId = window.setTimeout(() => segController.abort(), SEGMENT_TIMEOUT_MS);
    const onParentAbort = () => segController.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/analyze`, {
        method: "POST",
        headers: analysisHeaders(),
        body: JSON.stringify({
          verseKey: segWords[0].verseKey,
          textUthmani: segWords.map((w) => w.textUthmani).join(" "),
          audioBase64,
          ...analysisOptions(),
        }),
        signal: segController.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as AnalyzeRecitationResult;
      return data.words.length === segWords.length ? data : null;
    } catch {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      return null;
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onParentAbort);
    }
  };

  // The stretch the model heard: the longest run of words not marked "missed", joined across a single
  // missed word when at least 2 heard words follow (a skipped word). A lone word heard beyond a gap is a
  // stray match on leftover sounds, not part of the stretch.
  const heardRun = (data: AnalyzeRecitationResult): { first: number; last: number } | null => {
    const h = data.words.map((w) => w.status !== "missed");
    const runs: Array<[number, number]> = [];
    for (let k = 0; k < h.length; k++) {
      if (!h[k]) continue;
      let e = k;
      while (e + 1 < h.length && h[e + 1]) e++;
      runs.push([k, e]);
      k = e;
    }
    if (runs.length === 0) return null;
    let best = 0;
    runs.forEach((r, k) => { if (r[1] - r[0] > runs[best][1] - runs[best][0]) best = k; });
    let [first, last] = runs[best];
    for (let k = best + 1; k < runs.length && runs[k][0] === last + 2 && runs[k][1] > runs[k][0]; k++) last = runs[k][1];
    for (let k = best - 1; k >= 0 && runs[k][1] === first - 2 && runs[k][1] > runs[k][0]; k--) first = runs[k][0];
    return { first, last };
  };

  onProgress?.(0, segments.length);

  for (let i = 0; i < segments.length; i++) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const seg = segments[i];
    const isLast = i === segments.length - 1;
    if (cursor > lastIdx) {
      // Everything was already heard: this is a repeat of the end of the page
      cursor = Math.max(0, lastIdx - BACK_WORDS);
    }

    // How many words this stretch probably holds, at the pace heard so far
    let est = 0;
    for (let acc = 0, w = cursor; w <= lastIdx && acc < seg.durationMs; w++) {
      acc += wordWeights[w] * msPerWeight();
      est += 1;
    }
    est = Math.max(1, est);
    const winStart = i === 0 ? 0 : Math.max(0, cursor - BACK_WORDS);
    let extra = Math.max(MIN_EXTRA_WORDS, Math.ceil(est * 0.5));
    let winEnd = isLast ? lastIdx : Math.min(lastIdx, cursor + est - 1 + extra);

    let data: AnalyzeRecitationResult | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      data = await analyseWindow(seg, winStart, winEnd);
      if (!data) break;
      const run = heardRun(data);
      // The very last word sent was heard: the stretch may go further, widen and ask again
      if (!run || winStart + run.last < winEnd || winEnd >= lastIdx) break;
      extra *= 2;
      winEnd = Math.min(lastIdx, cursor + est - 1 + extra);
    }

    let startIdx: number;
    let endIdx: number;
    const run = data ? heardRun(data) : null;
    if (data && run) {
      startIdx = winStart + run.first;
      // A restart counts as a repeat only if the repeated words were heard cleanly
      if (startIdx < cursor) {
        const repeated = data.words.slice(run.first, cursor - winStart);
        if (repeated.some((w) => w.status === "wrong")) startIdx = Math.min(cursor, winStart + run.last);
      }
      endIdx = Math.max(startIdx, winStart + run.last);
      // Words between the expected next word and the actual start were skipped
      for (let w = cursor; w < startIdx; w++) {
        const r = data.words[w - winStart];
        if (r) wordResultsById[words[w].id] = r;
      }
      // Judge the stretch on its own words, so its last word is taken in its pausal form (waqf)
      // and the extra words sent around it leave no trace
      const exact = await analyseWindow(seg, startIdx, endIdx);
      const final = exact ?? data;
      const offset = exact ? startIdx : winStart;
      logAnalysis(final, "page");
      for (let w = startIdx; w <= endIdx; w++) {
        const r = final.words[w - offset];
        if (r) wordResultsById[words[w].id] = r;
      }
      for (let w = startIdx; w <= endIdx; w++) heardWeight += wordWeights[w];
      heardMs += seg.durationMs;
    } else if (data) {
      startIdx = cursor;
      endIdx = Math.min(lastIdx, cursor + est - 1);
    } else {
      failedSegments += 1;
      startIdx = cursor;
      endIdx = Math.min(lastIdx, cursor + est - 1);
    }
    spans.push({ startIdx, endIdx });
    cursor = endIdx + 1;
    onProgress?.(i + 1, segments.length);
  }

  // Convert pauses >= 600 ms into stop events
  const stopEvents: StopEventInput[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const span = spans[i];
    const isLastSegment = i === segments.length - 1;
    // Every real pause >= 600 ms between segments (plus the end of the recording) is a stop
    if (seg.pauseAfterMs >= MIN_PAUSE_MS || isLastSegment) {
      stopEvents.push({
        stopWordIndex: span.endIdx,
        pauseMs: seg.pauseAfterMs,
        nextSegmentStartIndex: isLastSegment ? null : spans[i + 1].startIdx,
        nextSegmentFirstMatchedOffset: 0, // spans already start where the model heard the restart
      });
    }
  }

  const stops = classifyStopsAndIbtida(words, stopEvents);

  return {
    segmentsCount: segments.length,
    wordResultsById,
    stops,
    failedSegments,
  };
}
