import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { logger } from "./logger";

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

export function startAnalysisService(): void {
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
}

export async function analyzeRecitationViaPython(payload: AnalyzePayload): Promise<unknown> {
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
