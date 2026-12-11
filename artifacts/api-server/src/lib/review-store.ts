import crypto from "node:crypto";
import { logger } from "./logger";

/**
 * Teacher reviews: a learner uploads one recording and gets two links.
 *  - view link  (/review/:id)          — learner sees status and corrections
 *  - teacher link (/review/:id?k=KEY)  — teacher listens and writes corrections
 * Stored in Postgres (DATABASE_URL). Without it, the feature reports disabled.
 * Recordings are deleted after REVIEW_TTL_DAYS. Requests made from an account (learner_id) keep the
 * corrections after that; only the recording goes.
 */
// rows that can still be opened: link-only ones until they expire, account ones for good
const LIVE = "(expires_at > now() OR learner_id IS NOT NULL)";

export const REVIEW_TTL_DAYS = Number(process.env["REVIEW_TTL_DAYS"] ?? "14");

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };

let poolPromise: Promise<Pool | null> | null = null;

export async function getPool(): Promise<Pool | null> {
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
        );
        ALTER TABLE recitation_reviews ADD COLUMN IF NOT EXISTS learner_id integer;
        ALTER TABLE recitation_reviews ADD COLUMN IF NOT EXISTS teacher_id integer;
        ALTER TABLE recitation_reviews ADD COLUMN IF NOT EXISTS open_to_all boolean NOT NULL DEFAULT false;
        ALTER TABLE recitation_reviews ADD COLUMN IF NOT EXISTS answered_by integer;
        ALTER TABLE recitation_reviews ADD COLUMN IF NOT EXISTS learner_seen_at timestamptz;
        CREATE INDEX IF NOT EXISTS recitation_reviews_learner ON recitation_reviews (learner_id);
        CREATE INDEX IF NOT EXISTS recitation_reviews_teacher ON recitation_reviews (teacher_id)`);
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
  audioExpired: boolean;
  review: TeacherReview | null;
}

export async function createReview(input: {
  verseKey: string;
  textUthmani: string;
  words: ReviewWord[];
  audio: Buffer;
  aiResult: unknown;
  learnerNote: string | null;
  learnerId?: number | null;
  teacherId?: number | null;
  openToAll?: boolean;
}): Promise<{ id: string; key: string; expiresAt: string } | null> {
  const pool = await getPool();
  if (!pool) return null;
  await pool.query("DELETE FROM recitation_reviews WHERE expires_at < now() AND learner_id IS NULL");
  await pool.query(
    "UPDATE recitation_reviews SET audio = ''::bytea WHERE expires_at < now() AND learner_id IS NOT NULL AND octet_length(audio) > 0",
  );
  const id = crypto.randomBytes(12).toString("base64url");
  const key = crypto.randomBytes(18).toString("base64url");
  const { rows } = await pool.query(
    `INSERT INTO recitation_reviews
       (id, review_key, verse_key, text_uthmani, words, audio, ai_result, learner_note, expires_at,
        learner_id, teacher_id, open_to_all)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + ($9 || ' days')::interval, $10, $11, $12)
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
      input.learnerId ?? null,
      input.teacherId ?? null,
      Boolean(input.openToAll),
    ],
  );
  return { id, key, expiresAt: new Date(rows[0].expires_at).toISOString() };
}

export async function getReview(id: string): Promise<PublicReview | null> {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT id, verse_key, text_uthmani, words, ai_result, learner_note, created_at, expires_at,
            review, reviewer_name, reviewed_at, octet_length(audio) = 0 OR expires_at < now() AS audio_expired
       FROM recitation_reviews WHERE id = $1 AND ${LIVE}`,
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
    audioExpired: Boolean(r.audio_expired),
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
  const audio = rows[0]?.audio as Buffer | undefined;
  return audio && audio.length > 0 ? audio : null;
}

/** Returns "ok", "not_found" or "forbidden" (wrong teacher key). */
export async function saveTeacherReview(
  id: string,
  key: string,
  review: { reviewerName: string | null; overall: string; words: TeacherWordNote[] },
  reviewerId: number | null = null,
): Promise<"ok" | "not_found" | "forbidden" | "unavailable"> {
  const pool = await getPool();
  if (!pool) return "unavailable";
  const { rows } = await pool.query(
    `SELECT review_key FROM recitation_reviews WHERE id = $1 AND ${LIVE}`,
    [id],
  );
  if (!rows[0]) return "not_found";
  const expected = Buffer.from(String(rows[0].review_key));
  const given = Buffer.from(key);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return "forbidden";
  await pool.query(
    `UPDATE recitation_reviews SET review = $2, reviewer_name = $3, reviewed_at = now(), learner_seen_at = NULL,
            answered_by = COALESCE($4, answered_by), teacher_id = COALESCE(teacher_id, $4)
      WHERE id = $1`,
    [id, JSON.stringify({ overall: review.overall, words: review.words }), review.reviewerName, reviewerId],
  );
  return "ok";
}

// ---------- requests sent from an account ----------

export interface RequestRow {
  id: string;
  verseKey: string;
  note: string | null;
  createdAt: string;
  answeredAt: string | null;
  reviewerName: string | null;
  learnerId: number | null;
  learnerName: string | null;
  teacherId: number | null;
  teacherName: string | null;
  openToAll: boolean;
  seen: boolean;
  key?: string;
}

const REQUEST_SELECT = `
  SELECT r.id, r.verse_key, r.learner_note, r.created_at, r.reviewed_at, r.reviewer_name, r.review_key,
         r.learner_id, l.name AS learner_name, COALESCE(r.answered_by, r.teacher_id) AS teacher_id, t.name AS teacher_name,
         r.open_to_all, r.learner_seen_at
    FROM recitation_reviews r
    LEFT JOIN users l ON l.id = r.learner_id
    LEFT JOIN users t ON t.id = COALESCE(r.answered_by, r.teacher_id)`;

const toRequest = (r: any, withKey: boolean): RequestRow => ({
  id: r.id,
  verseKey: r.verse_key,
  note: r.learner_note,
  createdAt: new Date(r.created_at).toISOString(),
  answeredAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
  reviewerName: r.reviewer_name,
  learnerId: r.learner_id,
  learnerName: r.learner_name,
  teacherId: r.teacher_id,
  teacherName: r.teacher_name,
  openToAll: r.open_to_all,
  seen: Boolean(r.learner_seen_at),
  ...(withKey ? { key: r.review_key } : {}),
});

/** A learner's own requests, newest first. */
export async function requestsOfLearner(learnerId: number): Promise<RequestRow[]> {
  const pool = await getPool();
  if (!pool) return [];
  const { rows } = await pool.query(`${REQUEST_SELECT} WHERE r.learner_id = $1 ORDER BY r.created_at DESC LIMIT 200`, [learnerId]);
  return rows.map((r) => toRequest(r, false));
}

/**
 * A teacher's inbox. "waiting": sent to them, or open to all teachers and not answered yet.
 * "answered": the ones they answered. Keys are included so they can open the correction form.
 */
export async function teacherInbox(teacherId: number): Promise<{ waiting: RequestRow[]; answered: RequestRow[] }> {
  const pool = await getPool();
  if (!pool) return { waiting: [], answered: [] };
  const { rows: waiting } = await pool.query(
    `${REQUEST_SELECT}
      WHERE r.review IS NULL AND r.expires_at > now()
        AND (r.teacher_id = $1 OR (r.open_to_all AND r.teacher_id IS NULL))
      ORDER BY r.created_at ASC LIMIT 200`,
    [teacherId],
  );
  const { rows: answered } = await pool.query(
    `${REQUEST_SELECT} WHERE r.answered_by = $1 ORDER BY r.reviewed_at DESC LIMIT 100`,
    [teacherId],
  );
  return { waiting: waiting.map((r) => toRequest(r, true)), answered: answered.map((r) => toRequest(r, true)) };
}

/** The learner opened the corrections: no longer "new". */
export async function markRequestSeen(id: string, learnerId: number): Promise<void> {
  const pool = await getPool();
  if (!pool) return;
  await pool.query(
    `UPDATE recitation_reviews SET learner_seen_at = now() WHERE id = $1 AND learner_id = $2 AND review IS NOT NULL`,
    [id, learnerId],
  );
}

export async function requestCounts(userId: number, isTeacher: boolean): Promise<{ newAnswers: number; waiting: number }> {
  const pool = await getPool();
  if (!pool) return { newAnswers: 0, waiting: 0 };
  const { rows: a } = await pool.query(
    `SELECT count(*)::int AS n FROM recitation_reviews WHERE learner_id = $1 AND review IS NOT NULL AND learner_seen_at IS NULL`,
    [userId],
  );
  let waiting = 0;
  if (isTeacher) {
    const { rows: w } = await pool.query(
      `SELECT count(*)::int AS n FROM recitation_reviews
        WHERE review IS NULL AND expires_at > now() AND (teacher_id = $1 OR (open_to_all AND teacher_id IS NULL))`,
      [userId],
    );
    waiting = w[0]?.n ?? 0;
  }
  return { newAnswers: a[0]?.n ?? 0, waiting };
}
