import crypto from "node:crypto";
import { logger } from "./logger";

/**
 * Reports from learners or teachers that an AI remark is wrong.
 * An admin (ADMIN_KEY) confirms or rejects each report; confirmed reports
 * become suppressions: that remark type is no longer shown on that word.
 * Stored in Postgres (DATABASE_URL); disabled without it.
 */

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };
let poolPromise: Promise<Pool | null> | null = null;

async function getPool(): Promise<Pool | null> {
  if (!process.env["DATABASE_URL"]) return null;
  if (!poolPromise) {
    poolPromise = (async () => {
      const { pool } = await import("@workspace/db");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS ai_feedback_reports (
          id            serial PRIMARY KEY,
          created_at    timestamptz NOT NULL DEFAULT now(),
          verse_key     text NOT NULL,
          word_position integer NOT NULL,
          word          text NOT NULL,
          mistake_type  text NOT NULL,
          remark        text NOT NULL,
          reason        text NOT NULL,
          comment       text,
          status        text NOT NULL DEFAULT 'new',
          decided_at    timestamptz
        )`);
      return pool as unknown as Pool;
    })().catch((err) => {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, "AI feedback storage unavailable");
      poolPromise = null;
      return null;
    });
  }
  return poolPromise;
}

export function feedbackConfigured(): boolean {
  return Boolean(process.env["DATABASE_URL"]);
}

export function isAdmin(key: unknown): boolean {
  const expected = process.env["ADMIN_KEY"];
  if (!expected || typeof key !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const REASONS = ["rule_not_applicable", "recited_correctly", "wrong_letter_or_word", "other"] as const;
export type Reason = (typeof REASONS)[number];
export type ReportStatus = "new" | "confirmed" | "rejected";

export interface FeedbackReport {
  id: number;
  createdAt: string;
  verseKey: string;
  wordPosition: number;
  word: string;
  mistakeType: string;
  remark: string;
  reason: Reason;
  comment: string | null;
  status: ReportStatus;
}

export async function addReport(r: Omit<FeedbackReport, "id" | "createdAt" | "status">): Promise<boolean> {
  const pool = await getPool();
  if (!pool) return false;
  await pool.query(
    `INSERT INTO ai_feedback_reports (verse_key, word_position, word, mistake_type, remark, reason, comment)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [r.verseKey, r.wordPosition, r.word, r.mistakeType, r.remark, r.reason, r.comment],
  );
  return true;
}

export async function listReports(status?: ReportStatus): Promise<FeedbackReport[] | null> {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT * FROM ai_feedback_reports ${status ? "WHERE status = $1" : ""} ORDER BY created_at DESC LIMIT 500`,
    status ? [status] : [],
  );
  return rows.map((x) => ({
    id: x.id,
    createdAt: new Date(x.created_at).toISOString(),
    verseKey: x.verse_key,
    wordPosition: x.word_position,
    word: x.word,
    mistakeType: x.mistake_type,
    remark: x.remark,
    reason: x.reason,
    comment: x.comment,
    status: x.status,
  }));
}

export async function setReportStatus(id: number, status: ReportStatus): Promise<boolean> {
  const pool = await getPool();
  if (!pool) return false;
  const res = await pool.query(
    "UPDATE ai_feedback_reports SET status = $2, decided_at = now() WHERE id = $1",
    [id, status],
  );
  suppressionCache.clear();
  return (res.rowCount ?? 0) > 0;
}

// ---- Suppressions: confirmed reports hide that remark type on that word ----

const suppressionCache = new Map<string, { at: number; keys: Set<string> }>();
const CACHE_MS = 60_000;

async function suppressionsFor(verseKey: string): Promise<Set<string>> {
  const cached = suppressionCache.get(verseKey);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.keys;
  const pool = await getPool();
  if (!pool) return new Set();
  const { rows } = await pool.query(
    "SELECT DISTINCT word_position, mistake_type FROM ai_feedback_reports WHERE verse_key = $1 AND status = 'confirmed'",
    [verseKey],
  );
  const keys = new Set(rows.map((r) => `${r.word_position}|${r.mistake_type}`));
  suppressionCache.set(verseKey, { at: Date.now(), keys });
  return keys;
}

interface Mistake {
  type: string;
  [k: string]: unknown;
}
interface Word {
  position: number;
  status: string;
  mistakes: Mistake[];
  /** Admin view (see the analysis service's inspect mode). */
  inspect?: { remarks?: Array<{ type: string; shown: boolean; hiddenBy?: string | null }> };
  [k: string]: unknown;
}

const WRONG_TYPES = new Set(["wrong letter", "wrong vowel", "dropped", "added"]);

/** Remove confirmed-wrong remarks from an analysis result and recompute word status. */
export async function applySuppressions(verseKey: string, result: unknown): Promise<unknown> {
  if (!feedbackConfigured() || !result || typeof result !== "object") return result;
  const words = (result as { words?: Word[] }).words;
  if (!Array.isArray(words)) return result;
  let keys: Set<string>;
  try {
    keys = await suppressionsFor(verseKey);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Could not load AI suppressions");
    return result;
  }
  if (keys.size === 0) return result;

  for (const w of words) {
    // admin view: mark the remarks a confirmed report hides
    for (const r of w.inspect?.remarks ?? []) {
      if (r.shown && keys.has(`${w.position}|${r.type}`)) {
        r.shown = false;
        r.hiddenBy = "report";
      }
    }
    const before = w.mistakes.length;
    w.mistakes = w.mistakes.filter((m) => !keys.has(`${w.position}|${m.type}`));
    if (w.mistakes.length === before) continue;
    if (w.mistakes.length === 0) w.status = "correct";
    else if (w.mistakes.some((m) => m.type === "skipped word")) w.status = "missed";
    else if (w.mistakes.some((m) => WRONG_TYPES.has(m.type))) w.status = "wrong";
    else w.status = "minor";
  }
  return result;
}
