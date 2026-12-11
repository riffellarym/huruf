import crypto from "node:crypto";
import { logger } from "./logger";

/**
 * Accounts: users (learner / teacher / admin), sessions, saved progress and teachers' classes.
 * Stored in Postgres (DATABASE_URL); accounts are off without it.
 * Passwords are hashed with scrypt; sessions are random tokens kept as SHA-256 hashes.
 */

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };
let poolPromise: Promise<Pool | null> | null = null;

export async function getPool(): Promise<Pool | null> {
  if (!process.env["DATABASE_URL"]) return null;
  if (!poolPromise) {
    poolPromise = (async () => {
      const { pool } = await import("@workspace/db");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id            serial PRIMARY KEY,
          email         text NOT NULL UNIQUE,
          name          text NOT NULL,
          password_hash text,
          google_sub    text UNIQUE,
          role          text NOT NULL DEFAULT 'learner',
          created_at    timestamptz NOT NULL DEFAULT now(),
          last_seen_at  timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash  text PRIMARY KEY,
          user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at  timestamptz NOT NULL
        );
        CREATE TABLE IF NOT EXISTS progress (
          user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key         text NOT NULL,
          value       jsonb NOT NULL,
          updated_at  bigint NOT NULL,
          PRIMARY KEY (user_id, key)
        );
        CREATE TABLE IF NOT EXISTS classes (
          id          serial PRIMARY KEY,
          teacher_id  integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name        text NOT NULL,
          code        text NOT NULL UNIQUE,
          created_at  timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS class_members (
          class_id    integer NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          joined_at   timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (class_id, user_id)
        );
        ALTER TABLE users ADD COLUMN IF NOT EXISTS quran_id_sub text UNIQUE;
        ALTER TABLE users ALTER COLUMN email DROP NOT NULL`);
      return pool as unknown as Pool;
    })().catch((err) => {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, "Account storage unavailable");
      poolPromise = null;
      return null;
    });
  }
  return poolPromise;
}

export const ROLES = ["learner", "teacher", "admin"] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  hasPassword: boolean;
  hasGoogle: boolean;
  hasQuranId: boolean;
  createdAt: string;
}

const toUser = (r: any): User => ({
  id: r.id,
  email: r.email ?? "",
  name: r.name,
  role: r.role,
  hasPassword: Boolean(r.password_hash),
  hasGoogle: Boolean(r.google_sub),
  hasQuranId: Boolean(r.quran_id_sub),
  createdAt: new Date(r.created_at).toISOString(),
});

// ---------- passwords ----------

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [kind, saltB64, hashB64] = stored.split("$");
  if (kind !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const got = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, got);
}

/** Emails that become admins when they sign up or sign in (ADMIN_EMAILS, comma-separated). */
function adminEmails(): Set<string> {
  return new Set(
    (process.env["ADMIN_EMAILS"] ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}
export const normalizeEmail = (e: string) => e.trim().toLowerCase();

// ---------- users ----------

export async function createUser(
  email: string | null,
  name: string,
  password: string | null,
  role: Role,
  googleSub: string | null = null,
  quranIdSub: string | null = null,
): Promise<User> {
  const pool = await getPool();
  if (!pool) throw new Error("no-db");
  const finalRole: Role = email && adminEmails().has(email) ? "admin" : role;
  const { rows } = await pool.query(
    `INSERT INTO users (email, name, password_hash, role, google_sub, quran_id_sub) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [email, name, password ? hashPassword(password) : null, finalRole, googleSub, quranIdSub],
  );
  return toUser(rows[0]);
}

export async function findUserRowByEmail(email: string): Promise<any | null> {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
  return rows[0] ?? null;
}

/** Promote a listed admin email on sign-in (so ADMIN_EMAILS works for accounts made before it was set). */
export async function applyAdminEmails(row: any): Promise<any> {
  if (row.role !== "admin" && adminEmails().has(row.email)) {
    const pool = await getPool();
    const { rows } = await pool!.query(`UPDATE users SET role = 'admin' WHERE id = $1 RETURNING *`, [row.id]);
    return rows[0];
  }
  return row;
}

export async function loginWithPassword(email: string, password: string): Promise<User | null> {
  const row = await findUserRowByEmail(email);
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return toUser(await applyAdminEmails(row));
}

/** Google sign-in: the account with this Google id, else the account with this (verified) email, else a new learner. */
export async function loginWithGoogle(sub: string, email: string, name: string): Promise<User> {
  const pool = await getPool();
  if (!pool) throw new Error("no-db");
  let { rows } = await pool.query(`SELECT * FROM users WHERE google_sub = $1`, [sub]);
  if (!rows[0]) {
    ({ rows } = await pool.query(`UPDATE users SET google_sub = $1 WHERE email = $2 AND google_sub IS NULL RETURNING *`, [sub, email]));
  }
  if (rows[0]) return toUser(await applyAdminEmails(rows[0]));
  return createUser(email, name || email.split("@")[0]!, null, "learner", sub);
}

export class AccountError extends Error {}

/**
 * Quran ID sign-in: the account already linked to this Quran ID; else an account with the same email when
 * Quran ID says that email is verified (it gets linked); else a new learner account. An unverified email that
 * belongs to an existing account is refused, so nobody can take over an account by claiming its email.
 */
export async function loginWithQuranId(sub: string, email: string | null, emailVerified: boolean, name: string): Promise<User> {
  const pool = await getPool();
  if (!pool) throw new Error("no-db");
  let { rows } = await pool.query(`SELECT * FROM users WHERE quran_id_sub = $1`, [sub]);
  if (!rows[0] && email && emailVerified) {
    ({ rows } = await pool.query(`UPDATE users SET quran_id_sub = $1 WHERE email = $2 AND quran_id_sub IS NULL RETURNING *`, [sub, email]));
  }
  if (rows[0]) return toUser(await applyAdminEmails(rows[0]));
  if (email && (await findUserRowByEmail(email))) {
    throw new AccountError(
      "A HURUF account already uses this email. Sign in with it, then use Sign in with Quran ID on your Account page to connect the two.",
    );
  }
  return createUser(email, name || (email ? email.split("@")[0]! : "Learner"), null, "learner", null, sub);
}

/** Connects a Quran ID to the signed-in account. */
export async function linkQuranId(userId: number, sub: string): Promise<User> {
  const pool = await getPool();
  if (!pool) throw new Error("no-db");
  const { rows: taken } = await pool.query(`SELECT id FROM users WHERE quran_id_sub = $1`, [sub]);
  if (taken[0] && taken[0].id !== userId) throw new AccountError("This Quran ID is already connected to another HURUF account.");
  const { rows } = await pool.query(`UPDATE users SET quran_id_sub = $2 WHERE id = $1 RETURNING *`, [userId, sub]);
  return toUser(rows[0]);
}

export async function listUsers(): Promise<Array<User & { lastSeenAt: string }>> {
  const pool = await getPool();
  if (!pool) return [];
  const { rows } = await pool.query(`SELECT * FROM users ORDER BY created_at DESC LIMIT 500`);
  return rows.map((r) => ({ ...toUser(r), lastSeenAt: new Date(r.last_seen_at).toISOString() }));
}

export async function setRole(userId: number, role: Role): Promise<User | null> {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(`UPDATE users SET role = $2 WHERE id = $1 RETURNING *`, [userId, role]);
  return rows[0] ? toUser(rows[0]) : null;
}

// ---------- sessions ----------

export const SESSION_COOKIE = "huruf_session";
export const SESSION_DAYS = 30;
const sha = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export async function createSession(userId: number): Promise<string> {
  const pool = await getPool();
  if (!pool) throw new Error("no-db");
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`, [sha(token), userId]);
  return token;
}

export async function userForSession(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    `UPDATE users SET last_seen_at = now() FROM sessions
      WHERE sessions.token_hash = $1 AND sessions.expires_at > now() AND users.id = sessions.user_id
      RETURNING users.*`,
    [sha(token)],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const pool = await getPool();
  await pool?.query(`DELETE FROM sessions WHERE token_hash = $1`, [sha(token)]);
}

// ---------- progress ----------

export async function getProgress(userId: number, keys?: string[]): Promise<Record<string, { value: unknown; updatedAt: number }>> {
  const pool = await getPool();
  if (!pool) return {};
  const { rows } = keys
    ? await pool.query(`SELECT key, value, updated_at FROM progress WHERE user_id = $1 AND key = ANY($2)`, [userId, keys])
    : await pool.query(`SELECT key, value, updated_at FROM progress WHERE user_id = $1`, [userId]);
  return Object.fromEntries(rows.map((r) => [r.key, { value: r.value, updatedAt: Number(r.updated_at) }]));
}

/** Save one store; an older copy never overwrites a newer one. */
export async function putProgress(userId: number, key: string, value: unknown, updatedAt: number): Promise<void> {
  const pool = await getPool();
  if (!pool) return;
  await pool.query(
    `INSERT INTO progress (user_id, key, value, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
     WHERE progress.updated_at <= EXCLUDED.updated_at`,
    [userId, key, JSON.stringify(value), updatedAt],
  );
}

// ---------- classes ----------

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");

export async function createClass(teacherId: number, name: string) {
  const pool = await getPool();
  if (!pool) throw new Error("no-db");
  for (let i = 0; i < 5; i++) {
    try {
      const { rows } = await pool.query(`INSERT INTO classes (teacher_id, name, code) VALUES ($1, $2, $3) RETURNING *`, [teacherId, name, newCode()]);
      return { id: rows[0].id as number, name: rows[0].name as string, code: rows[0].code as string, students: 0 };
    } catch (e) {
      if (i === 4) throw e;
    }
  }
  throw new Error("unreachable");
}

export async function teacherClasses(teacherId: number) {
  const pool = await getPool();
  if (!pool) return [];
  const { rows } = await pool.query(
    `SELECT c.id, c.name, c.code, count(m.user_id)::int AS students
       FROM classes c LEFT JOIN class_members m ON m.class_id = c.id
      WHERE c.teacher_id = $1 GROUP BY c.id ORDER BY c.created_at`,
    [teacherId],
  );
  return rows as Array<{ id: number; name: string; code: string; students: number }>;
}

export async function deleteClass(teacherId: number, classId: number) {
  const pool = await getPool();
  await pool?.query(`DELETE FROM classes WHERE id = $1 AND teacher_id = $2`, [classId, teacherId]);
}

export async function learnerClasses(userId: number) {
  const pool = await getPool();
  if (!pool) return [];
  const { rows } = await pool.query(
    `SELECT c.id, c.name, u.name AS teacher FROM class_members m
       JOIN classes c ON c.id = m.class_id JOIN users u ON u.id = c.teacher_id
      WHERE m.user_id = $1 ORDER BY m.joined_at`,
    [userId],
  );
  return rows as Array<{ id: number; name: string; teacher: string }>;
}

export async function joinClass(userId: number, code: string) {
  const pool = await getPool();
  if (!pool) return null;
  const { rows } = await pool.query(`SELECT c.id, c.name, u.name AS teacher FROM classes c JOIN users u ON u.id = c.teacher_id WHERE c.code = $1`, [
    code.trim().toUpperCase(),
  ]);
  if (!rows[0]) return null;
  await pool.query(`INSERT INTO class_members (class_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [rows[0].id, userId]);
  return rows[0] as { id: number; name: string; teacher: string };
}

export async function leaveClass(userId: number, classId: number) {
  const pool = await getPool();
  await pool?.query(`DELETE FROM class_members WHERE class_id = $1 AND user_id = $2`, [classId, userId]);
}

/** The students of one of the teacher's classes (an admin may see any), with the progress a teacher needs. */
export const TEACHER_PROGRESS_KEYS = ["huruf.foundationTracks", "huruf.track", "huruf.mistakeLog", "huruf.practicePlans", "khatm"];
export async function classStudents(classId: number, viewer: User) {
  const pool = await getPool();
  if (!pool) return null;
  const { rows: cls } = await pool.query(`SELECT * FROM classes WHERE id = $1`, [classId]);
  if (!cls[0] || (cls[0].teacher_id !== viewer.id && viewer.role !== "admin")) return null;
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.last_seen_at, m.joined_at FROM class_members m JOIN users u ON u.id = m.user_id
      WHERE m.class_id = $1 ORDER BY u.name`,
    [classId],
  );
  const students = [];
  for (const r of rows) {
    const progress = await getProgress(r.id, TEACHER_PROGRESS_KEYS);
    students.push({
      id: r.id as number,
      name: r.name as string,
      email: r.email as string,
      joinedAt: new Date(r.joined_at).toISOString(),
      lastSeenAt: new Date(r.last_seen_at).toISOString(),
      progress: Object.fromEntries(Object.entries(progress).map(([k, v]) => [k, v.value])),
    });
  }
  return { id: cls[0].id as number, name: cls[0].name as string, code: cls[0].code as string, students };
}

/** Teachers of the classes a learner is in (whom they can send a correction request to). */
export async function teachersOfLearner(learnerId: number): Promise<Array<{ id: number; name: string; className: string }>> {
  const pool = await getPool();
  if (!pool) return [];
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (u.id) u.id, u.name, c.name AS class_name FROM class_members m
       JOIN classes c ON c.id = m.class_id JOIN users u ON u.id = c.teacher_id
      WHERE m.user_id = $1 AND u.id <> $1 ORDER BY u.id, c.created_at`,
    [learnerId],
  );
  return rows.map((r) => ({ id: r.id as number, name: r.name as string, className: r.class_name as string }));
}
