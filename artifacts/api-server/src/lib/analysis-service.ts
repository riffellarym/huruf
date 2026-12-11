import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { logger } from "./logger";
import { applySuppressions } from "./ai-feedback-store";

const ANALYSIS_PORT = Number(process.env["ANALYSIS_PORT"] ?? "5055");
const ANALYSIS_BASE_URL = `http://127.0.0.1:${ANALYSIS_PORT}`;
const ANALYSIS_TIMEOUT_MS = 20_000;

let child: ChildProcess | null = null;
let shuttingDown = false;
let restartTimer: ReturnType<typeof setTimeout> | null = null;

function resolveWorkspaceRoot(): string {
  // Works whether running from workspace root (production) or artifacts/api-server (dev)
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "analysis", "server.py"))) {
    return cwd;
  }
  const twoUp = path.resolve(cwd, "..", "..");
  if (fs.existsSync(path.join(twoUp, "analysis", "server.py"))) {
    return twoUp;
  }
  return cwd;
}

function resolvePythonBin(workspaceRoot: string): string {
  const venvPython = path.join(workspaceRoot, ".pythonlibs", "bin", "python");
  if (fs.existsSync(venvPython)) {
    return venvPython;
  }
  return "python3";
}

// Remote mode: when ANALYSIS_SPACE (e.g. "FellaRym/huruf-analysis") or
// ANALYSIS_SPACE_URL is set, analysis runs on a Hugging Face Gradio Space
// instead of a local Python process.
const ANALYSIS_SPACE = process.env["ANALYSIS_SPACE"]?.trim();
const ANALYSIS_SPACE_URL =
  process.env["ANALYSIS_SPACE_URL"]?.trim().replace(/\/$/, "") ||
  (ANALYSIS_SPACE
    ? `https://${ANALYSIS_SPACE.toLowerCase().replace(/[/_.]/g, "-")}.hf.space`
    : "");
const REMOTE_TIMEOUT_MS = Number(process.env["ANALYSIS_REMOTE_TIMEOUT_MS"] ?? "45000");

export function isRemoteAnalysis(): boolean {
  return ANALYSIS_SPACE_URL !== "";
}

async function analyzeViaSpace(payload: AnalyzePayload): Promise<unknown> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const hfToken = process.env["HF_TOKEN"]?.trim();
  if (hfToken) headers["Authorization"] = `Bearer ${hfToken}`;
  const signal = AbortSignal.timeout(REMOTE_TIMEOUT_MS);

  // Gradio HTTP API: POST starts a job, GET streams its result as server-sent events.
  // With a chosen model, call analyze_with; a Space without that endpoint yet (404) gets the
  // plain analyze call, so the app and the Space can be updated in either order.
  const base = [payload.verseKey, payload.textUthmani, payload.audioBase64, process.env["ANALYSIS_API_KEY"] ?? ""];
  const post = (api: string, data: unknown[]) =>
    fetch(`${ANALYSIS_SPACE_URL}/gradio_api/call/${api}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data }),
      signal,
    });
  let api = payload.wordMode ? "analyze_word" : payload.inspect ? "analyze_inspect" : payload.engine ? "analyze_with" : "analyze";
  let start = await post(api, api === "analyze" ? base : [...base, payload.engine ?? ""]);
  if (start.status === 404 && api === "analyze_word") {
    // a Space without word mode yet: judge the word as before
    api = "analyze_with";
    start = await post(api, [...base, payload.engine ?? ""]);
  }
  if (start.status === 404 && api === "analyze_inspect") {
    api = "analyze_with";
    start = await post(api, [...base, payload.engine ?? ""]);
  }
  if (start.status === 404 && api === "analyze_with") {
    api = "analyze";
    start = await post(api, base);
  }
  if (!start.ok) throw new Error(`Analysis Space returned status ${start.status}`);
  const { event_id: eventId } = (await start.json()) as { event_id?: string };
  if (!eventId) throw new Error("Analysis Space did not return a job id");

  const res = await fetch(`${ANALYSIS_SPACE_URL}/gradio_api/call/${api}/${eventId}`, {
    headers,
    signal,
  });
  if (!res.ok) throw new Error(`Analysis Space returned status ${res.status}`);
  const text = await res.text();

  let event = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:") && event === "complete") {
      const data = JSON.parse(line.slice(5).trim()) as unknown[];
      return JSON.parse(String(data[0]));
    } else if (line.startsWith("data:") && event === "error") {
      const detail = line.slice(5).trim();
      throw new Error(detail && detail !== "null" ? detail : "Analysis failed on the Space");
    }
  }
  throw new Error("Analysis Space returned no result");
}

export function startAnalysisService(): void {
  if (isRemoteAnalysis()) {
    logger.info({ url: ANALYSIS_SPACE_URL }, "Using remote analysis Space; not starting local Python service");
    return;
  }
  if (child || shuttingDown) return;

  const workspaceRoot = resolveWorkspaceRoot();
  const scriptPath = path.join(workspaceRoot, "analysis", "server.py");
  if (!fs.existsSync(scriptPath)) {
    logger.warn({ scriptPath }, "Python analysis service script not found; skipping spawn");
    return;
  }

  const pythonBin = resolvePythonBin(workspaceRoot);
  logger.info({ pythonBin, scriptPath, port: ANALYSIS_PORT }, "Starting internal Python analysis service");

  const proc = spawn(pythonBin, [scriptPath], {
    cwd: workspaceRoot,
    env: {
      ...process.env,
      ANALYSIS_PORT: String(ANALYSIS_PORT),
      PYTHONUNBUFFERED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  child = proc;

  proc.stdout?.on("data", (chunk: Buffer) => {
    const line = chunk.toString("utf8").trim();
    if (line) logger.info({ service: "analysis" }, line);
  });

  proc.stderr?.on("data", (chunk: Buffer) => {
    const line = chunk.toString("utf8").trim();
    if (line) logger.info({ service: "analysis" }, line);
  });

  proc.on("exit", (code, signal) => {
    logger.warn({ code, signal }, "Python analysis service exited");
    if (child === proc) {
      child = null;
    }
    if (!shuttingDown) {
      restartTimer = setTimeout(() => {
        restartTimer = null;
        startAnalysisService();
      }, 2000);
    }
  });
}

export function stopAnalysisService(): void {
  shuttingDown = true;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (child) {
    child.kill("SIGTERM");
    child = null;
  }
}

export async function waitForAnalysisReady(maxWaitMs = 15_000): Promise<boolean> {
  if (isRemoteAnalysis()) return true;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${ANALYSIS_BASE_URL}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const data = (await res.json()) as { modelLoaded?: boolean };
        if (data.modelLoaded) return true;
      }
    } catch {
      // Service still starting up
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

export interface AnalyzePayload {
  verseKey: string;
  textUthmani: string;
  audioBase64: string;
  /** "muaalem" (Accurate) or "hisn" (Fast); undefined = the service's default. */
  engine?: "muaalem" | "hisn";
  /** Admin view: add what the model heard per word (the route checks the admin key). */
  inspect?: boolean;
  /** A single word on its own, judged in its connected form (like the word-by-word references). */
  wordMode?: boolean;
}

export async function analyzeRecitationViaPython(payload: AnalyzePayload): Promise<unknown> {
  // Hide AI remarks that an admin confirmed as wrong (see ai-feedback-store)
  const raw = isRemoteAnalysis() ? await analyzeViaSpace(payload) : await analyzeLocally(payload);
  return applySuppressions(payload.verseKey, raw);
}

async function analyzeLocally(payload: AnalyzePayload): Promise<unknown> {
  // Ensure the child process is up if it was still warming up
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);

  try {
    const res = await fetch(`${ANALYSIS_BASE_URL}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { detail?: string };
      throw new Error(errBody.detail ?? `Analysis service returned status ${res.status}`);
    }

    return await res.json();
  } finally {
    clearTimeout(timeoutId);
  }
}
