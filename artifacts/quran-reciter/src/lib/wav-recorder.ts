const TARGET_SAMPLE_RATE = 16000;
const MAX_DURATION_MS = 60_000;
const SILENCE_DURATION_MS = 3_000;
const SILENCE_RMS_THRESHOLD = 0.015;
const INITIAL_GRACE_MS = 1_200;

export type MicErrorKind = "blocked" | "unsupported" | "not_found" | "unknown";

export interface RecordingResult {
  blob: Blob;
  durationMs: number;
  stopReason: "user" | "silence" | "max_duration";
  samples16k: Float32Array;
}

export interface RecorderOptions {
  /** Maximum recording length in ms (default: 60_000 for ayah mode). */
  maxDurationMs?: number;
  /** Silence auto-stop duration in ms, or null to disable auto-stop on silence (default: 3_000). */
  silenceDurationMs?: number | null;
}

export interface RecorderCallbacks {
  onLevel: (level: number) => void;
  onElapsed: (elapsedMs: number) => void;
  onStop: (result: RecordingResult) => void;
  onError: (kind: MicErrorKind, message: string) => void;
}

export interface ActiveRecorder {
  stop: () => void;
  cancel: () => void;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function isMicSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    getAudioContextConstructor() !== null
  );
}

function classifyMicError(err: unknown): { kind: MicErrorKind; message: string } {
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err);

  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError" ||
    /denied|permission/i.test(msg)
  ) {
    return {
      kind: "blocked",
      message: "Microphone access is blocked in this browser.",
    };
  }

  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return {
      kind: "not_found",
      message: "No microphone was found on this device.",
    };
  }

  if (name === "NotSupportedError" || !isMicSupported()) {
    return {
      kind: "unsupported",
      message: "Microphone recording is not supported in this browser.",
    };
  }

  return {
    kind: "unknown",
    message: msg || "Could not start microphone recording.",
  };
}

function mergeFloat32Chunks(chunks: Float32Array[], totalLength: number): Float32Array {
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function resampleTo16kHz(samples: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === TARGET_SAMPLE_RATE || samples.length === 0) {
    return samples;
  }
  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(low + 1, samples.length - 1);
    const frac = srcIndex - low;
    result[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }

  return result;
}

export function encodeWav16kMono(samples: Float32Array): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = TARGET_SAMPLE_RATE * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function startWavRecording(
  callbacks: RecorderCallbacks,
  options?: RecorderOptions,
): Promise<ActiveRecorder | null> {
  const maxDurationMs = options?.maxDurationMs ?? MAX_DURATION_MS;
  const silenceDurationMs =
    options?.silenceDurationMs === undefined ? SILENCE_DURATION_MS : options.silenceDurationMs;

  if (!isMicSupported()) {
    callbacks.onError(
      "unsupported",
      "Microphone recording is not supported in this browser or requires HTTPS.",
    );
    return null;
  }

  const AudioCtx = getAudioContextConstructor()!;
  let audioCtx: AudioContext | null = null;
  let stream: MediaStream | null = null;

  try {
    // Create and resume AudioContext immediately inside the user tap gesture (iOS Safari requirement)
    audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume();
    }

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch (err) {
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    const classified = classifyMicError(err);
    callbacks.onError(classified.kind, classified.message);
    return null;
  }

  const source = audioCtx.createMediaStreamSource(stream);
  // ScriptProcessorNode works reliably on both mobile Safari and Chrome
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  // Route through zero-gain node so Safari processes frames without speaker feedback
  const zeroGain = audioCtx.createGain();
  zeroGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  const startedAt = performance.now();
  let lastLoudAt = startedAt;
  let finished = false;
  const sourceSampleRate = audioCtx.sampleRate;

  const cleanup = () => {
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
      zeroGain.disconnect();
    } catch {
      // Ignore disconnect errors on teardown
    }
    stream?.getTracks().forEach((track) => track.stop());
    audioCtx?.close().catch(() => {});
    clearInterval(timerId);
  };

  const finalize = (reason: "user" | "silence" | "max_duration") => {
    if (finished) return;
    finished = true;
    const elapsedMs = Math.min(maxDurationMs, Math.max(0, Math.round(performance.now() - startedAt)));
    cleanup();
    callbacks.onLevel(0);

    const merged = mergeFloat32Chunks(chunks, totalSamples);
    const resampled = resampleTo16kHz(merged, sourceSampleRate);
    const blob = encodeWav16kMono(resampled);
    callbacks.onStop({ blob, durationMs: elapsedMs, stopReason: reason, samples16k: resampled });
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
    callbacks.onLevel(0);
  };

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (finished) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    chunks.push(copy);
    totalSamples += copy.length;

    let sumSquares = 0;
    for (let i = 0; i < copy.length; i++) {
      sumSquares += copy[i] * copy[i];
    }
    const rms = Math.sqrt(sumSquares / copy.length);
    const normalizedLevel = Math.min(1, rms * 6.5);
    callbacks.onLevel(normalizedLevel);

    const now = performance.now();
    const elapsed = now - startedAt;

    if (rms >= SILENCE_RMS_THRESHOLD || elapsed < INITIAL_GRACE_MS) {
      lastLoudAt = now;
    } else if (silenceDurationMs !== null && now - lastLoudAt >= silenceDurationMs) {
      finalize("silence");
    }
  };

  const timerId = window.setInterval(() => {
    if (finished) return;
    const elapsed = performance.now() - startedAt;
    callbacks.onElapsed(Math.min(maxDurationMs, elapsed));
    if (elapsed >= maxDurationMs) {
      finalize("max_duration");
    }
  }, 100);

  source.connect(processor);
  processor.connect(zeroGain);
  zeroGain.connect(audioCtx.destination);

  return {
    stop: () => finalize("user"),
    cancel,
  };
}
