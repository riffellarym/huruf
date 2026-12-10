import { logAnalysis } from "@/lib/mistake-log";
import type { AnalyzeRecitationResult, WordAnalysis } from "@workspace/api-client-react";
import { encodeWav16kMono } from "@/lib/wav-recorder";
import {
  classifyStopsAndIbtida,
  type IndexedPageWord,
  type PageStopResult,
  type StopEventInput,
} from "@/lib/waqf";
import { analysisEngine } from "@/lib/analysis-model";

const SAMPLE_RATE = 16000;
const FRAME_MS = 20;
const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000; // 320 samples
const MIN_PAUSE_MS = 400;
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
 * Split 16 kHz mono audio into spoken segments separated by pauses >= 400 ms.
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

  // Weight each page word by its spoken letter count (rough duration proxy)
  const wordWeights = words.map((w) => Math.max(2, w.textUthmani.replace(/\s+/g, "").length));
  const totalWordWeight = wordWeights.reduce((a, b) => a + b, 0);
  const totalAudioMs = segments.reduce((a, s) => a + s.durationMs, 0) || 1;

  // Assign contiguous word spans to each audio segment
  const spans: Array<{ startIdx: number; endIdx: number }> = [];
  let cursor = 0;
  let cumulativeAudioMs = 0;

  for (let i = 0; i < segments.length; i++) {
    cumulativeAudioMs += segments[i].durationMs;
    const targetWeight = (cumulativeAudioMs / totalAudioMs) * totalWordWeight;
    const remainingSegments = segments.length - 1 - i;

    if (i === segments.length - 1) {
      spans.push({ startIdx: cursor, endIdx: words.length - 1 });
    } else {
      let acc = 0;
      for (let w = 0; w < cursor; w++) acc += wordWeights[w];
      let endIdx = cursor;
      const maxEndIdx = Math.max(cursor, words.length - 1 - remainingSegments);
      while (endIdx < maxEndIdx && acc + wordWeights[endIdx] < targetWeight) {
        acc += wordWeights[endIdx];
        endIdx += 1;
      }
      spans.push({ startIdx: cursor, endIdx });
      cursor = Math.min(words.length - 1, endIdx + 1);
    }
  }

  const wordResultsById: Record<number, WordAnalysis> = {};
  const firstMatchedOffsets: number[] = new Array(segments.length).fill(0);
  let failedSegments = 0;

  onProgress?.(0, segments.length);

  for (let i = 0; i < segments.length; i++) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const seg = segments[i];
    const span = spans[i];
    const segWords = words.slice(span.startIdx, span.endIdx + 1);
    if (segWords.length === 0) continue;

    const wavBlob = encodeWav16kMono(seg.samples);
    const audioBase64 = await blobToBase64(wavBlob);
    const textUthmani = segWords.map((w) => w.textUthmani).join(" ");

    const segController = new AbortController();
    const timeoutId = window.setTimeout(() => segController.abort(), SEGMENT_TIMEOUT_MS);
    const onParentAbort = () => segController.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });

    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verseKey: segWords[0].verseKey,
          textUthmani,
          audioBase64,
          engine: analysisEngine(),
        }),
        signal: segController.signal,
      });

      if (!res.ok) {
        failedSegments += 1;
      } else {
        const data = (await res.json()) as AnalyzeRecitationResult;
        logAnalysis(data, "page");
        // Merge per-word analysis back onto the page's word IDs
        for (let k = 0; k < segWords.length && k < data.words.length; k++) {
          wordResultsById[segWords[k].id] = data.words[k];
        }
        // Detect if leading words of this segment were missed (skipped words on ibtida!)
        const firstNonMissed = data.words.findIndex((w) => w.status !== "missed");
        if (firstNonMissed > 0) {
          firstMatchedOffsets[i] = firstNonMissed;
        }
      }
    } catch {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      failedSegments += 1;
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onParentAbort);
    }

    onProgress?.(i + 1, segments.length);
  }

  // Convert pauses >= 400 ms into stop events
  const stopEvents: StopEventInput[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const span = spans[i];
    const isLastSegment = i === segments.length - 1;
    // Every real pause >= 400 ms between segments (plus final end-of-page stop) is a stop
    if (seg.pauseAfterMs >= MIN_PAUSE_MS || isLastSegment) {
      stopEvents.push({
        stopWordIndex: span.endIdx,
        pauseMs: seg.pauseAfterMs,
        nextSegmentStartIndex: isLastSegment ? null : spans[i + 1].startIdx,
        nextSegmentFirstMatchedOffset: isLastSegment ? 0 : firstMatchedOffsets[i + 1],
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
