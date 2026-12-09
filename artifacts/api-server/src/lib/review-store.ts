import crypto from "node:crypto";
import { logger } from "./logger";

/**
 * Teacher reviews: a learner uploads one recording and gets two links.
 *  - view link  (/review/:id)          — learner sees status and corrections
 *  - teacher link (/review/:id?k=KEY)  — teacher listens and writes corrections
 * Stored in Postgres (DATABASE_URL). Without it, the feature reports disabled.
 * Recordings are deleted after REVIEW_TTL_DAYS.
 */

export const REVIEW_TTL_DAYS = Number(process.env["REVIEW_TTL_DAYS"] ?? "14");

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };

let poolPromise: Promise<Pool | null> | null = null;

async function getPool(): Promise<Pool | null> {
  if (!process.env["DATABASE_URL"]) return null;
  if (!poolPromise) {
    poolPromise = (async () => {
      // @workspace/db throws at import time without DATABASE_URL, so import lazily
      const { pool } = await import("@workspace/db");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS recitation_reviews (
          id            text PRIMARY KEY,
          review_key    text NOT NULL,
          verse_key     text NOT NULL,
          text_uthmani  text NOT NULL,
          words         jsonb NOT NULL,
          audio         bytea NOT NULL,
          ai_result     jsonb,
          learner_note  text,
          created_at    timestamptz NOT NULL DEFAULT now(),
          expires_at    timestamptz NOT NULL,
          review        jsonb,
          reviewer_name text,
          reviewed_at   timestamptz
        )`);
      logger.info("Teacher review storage ready");
      return pool as unknown as Pool;
    })().catch((err) => {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, "Review storage unavailable");
      poolPromise = null;
      return null;
    });
  }
  return poolPromise;
}

export function reviewsConfigured(): boolean {
  return Boolean(process.env["DATABASE_URL"]);
}

export interface ReviewWord {
  position: number;
  word: string;
}

export type TeacherStatus = "correct" | "minor" | "wrong" | "missed";

export interface TeacherWordNote {
  position: number;
  status: TeacherStatus;
  comment?: string;
  expectedLetter?: string;
  heardLetter?: string;
}

export interface TeacherReview {
  reviewerName: string | null;
  overall: string;
  words: TeacherWordNote[];
  reviewedAt: string;
}

export interface PublicReview {
  id: string;
  verseKey: string;
  textUthmani: string;
  words: ReviewWord[];
  aiResult: unknown;
  learnerNote: string | null;
  createdAt: string;
  expiresAt: string;
  review: TeacherReview | null;
}

export async function createReview(input: {
  verseKey: string;
  textUthmani: string;
  words: ReviewWord[];
  audio: Buffer;
  aiResult: unknown;
  learnerNote: string | null;
}): Promise<{ id: string; key: string; expiresAt: string } | null> {
  const pool = await getPool();
  if (!pool) return null;
  await pool.query("DELETE FROM recitation_reviews WHERE expires_at < now()");
  const id = crypto.randomBytes(12).toString("base64url");
  const key = crypto.randomBytes(18).toString("base64url");
  const { rows } = await pool.query(
    `INSERT INTO recitation_reviews
       (id, review_key, verse_key, text_uthmani, words, audio, ai_result, learner_note, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + ($9 || ' days')::interval)
     RETURNING expires_at`,
    [
      id,
      key,
      input.verseKey,
      input.textUthmani,
      JSON.stringify(input.words),
      input.audio,
      input.aiResult === undefined ? null : JSON.stringify(input.aiResult),
      input.learnerNote,
      String(REVIEW_TTL_DAYS),
    ],
  );
  return { id, key, expiresAt: new Date(rows[0].expires_at).toISOString() };
}

export async function getReview(id: string): Promise<PublicReview | null> {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT id, verse_key, text_uthmani, words, ai_result, learner_note, created_at, expires_at,
            review, reviewer_name, reviewed_at
       FROM recitation_reviews WHERE id = $1 AND expires_at > now()`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    verseKey: r.verse_key,
    textUthmani: r.text_uthmani,
    words: r.words,
    aiResult: r.ai_result,
    learnerNote: r.learner_note,
    createdAt: new Date(r.created_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
    review: r.review
      ? {
          reviewerName: r.reviewer_name,
          overall: r.review.overall ?? "",
          words: r.review.words ?? [],
          reviewedAt: new Date(r.reviewed_at).toISOString(),
        }
      : null,
  };
}

export async function getReviewAudio(id: string): Promise<Buffer | null> {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    "SELECT audio FROM recitation_reviews WHERE id = $1 AND expires_at > now()",
    [id],
  );
  return rows[0]?.audio ?? null;
}

/** Returns "ok", "not_found" or "forbidden" (wrong teacher key). */
export async function saveTeacherReview(
  id: string,
  key: string,
  review: { reviewerName: string | null; overall: string; words: TeacherWordNote[] },
): Promise<"ok" | "not_found" | "forbidden" | "unavailable"> {
  const pool = await getPool();
  if (!pool) return "unavailable";
  const { rows } = await pool.query(
    "SELECT review_key FROM recitation_reviews WHERE id = $1 AND expires_at > now()",
    [id],
  );
  if (!rows[0]) return "not_found";
  const expected = Buffer.from(String(rows[0].review_key));
  const given = Buffer.from(key);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return "forbidden";
  await pool.query(
    "UPDATE recitation_reviews SET review = $2, reviewer_name = $3, reviewed_at = now() WHERE id = $1",
    [id, JSON.stringify({ overall: review.overall, words: review.words }), review.reviewerName],
  );
  return "ok";
}
