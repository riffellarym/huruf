// One-to-one messages between HURUF accounts.
// Who can write to whom: people in the same class (classmates, and the class teacher), a learner and a
// teacher linked by a correction request, and admins with anyone. Strangers can't contact learners.
import { getPool as accountsPool } from "./accounts";
import { getPool as reviewsPool } from "./review-store";

type Pool = NonNullable<Awaited<ReturnType<typeof accountsPool>>>;

let ready: Promise<Pool | null> | null = null;
async function pool(): Promise<Pool | null> {
  if (!ready) {
    ready = (async () => {
      const p = await accountsPool();
      if (!p || !(await reviewsPool())) return null;
      await p.query(`
        CREATE TABLE IF NOT EXISTS messages (
          id          serial PRIMARY KEY,
          from_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          to_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          body        text NOT NULL,
          created_at  timestamptz NOT NULL DEFAULT now(),
          read_at     timestamptz
        );
        CREATE INDEX IF NOT EXISTS messages_pair ON messages (LEAST(from_id, to_id), GREATEST(from_id, to_id), id);
        CREATE INDEX IF NOT EXISTS messages_unread ON messages (to_id) WHERE read_at IS NULL`);
      return p;
    })().catch(() => {
      ready = null;
      return null;
    });
  }
  return ready;
}

export interface Contact {
  id: number;
  name: string;
  role: string;
  why: string;
}

// people linked to $1, each with the reason they're linked
const LINKED = `
  SELECT c.teacher_id AS id, 'Teacher of ' || c.name AS why FROM class_members m JOIN classes c ON c.id = m.class_id WHERE m.user_id = $1
  UNION ALL
  SELECT m.user_id, 'In your class ' || c.name FROM classes c JOIN class_members m ON m.class_id = c.id WHERE c.teacher_id = $1
  UNION ALL
  SELECT m2.user_id, 'Classmate in ' || c.name FROM class_members m1
    JOIN class_members m2 ON m2.class_id = m1.class_id AND m2.user_id <> m1.user_id
    JOIN classes c ON c.id = m1.class_id WHERE m1.user_id = $1
  UNION ALL
  SELECT COALESCE(r.answered_by, r.teacher_id), 'Your correction request' FROM recitation_reviews r
    WHERE r.learner_id = $1 AND COALESCE(r.answered_by, r.teacher_id) IS NOT NULL
  UNION ALL
  SELECT r.learner_id, 'Sent you a correction request' FROM recitation_reviews r
    WHERE (r.teacher_id = $1 OR r.answered_by = $1) AND r.learner_id IS NOT NULL`;

export async function contacts(me: { id: number; role: string }): Promise<Contact[]> {
  const p = await pool();
  if (!p) return [];
  const { rows } = await p.query(
    me.role === "admin"
      ? `SELECT id, name, role, 'HURUF user' AS why FROM users WHERE id <> $1 ORDER BY name LIMIT 500`
      : `SELECT DISTINCT ON (u.id) u.id, u.name, u.role, l.why FROM (${LINKED}) l JOIN users u ON u.id = l.id
          WHERE u.id <> $1 ORDER BY u.id`,
    [me.id],
  );
  return rows
    .map((r) => ({ id: r.id as number, name: r.name as string, role: r.role as string, why: r.why as string }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function canMessage(me: { id: number; role: string }, otherId: number): Promise<boolean> {
  if (otherId === me.id) return false;
  const p = await pool();
  if (!p) return false;
  const { rows } = await p.query(
    `SELECT EXISTS (SELECT 1 FROM users WHERE id = $2 AND ($3 OR role = 'admin'))
         OR EXISTS (SELECT 1 FROM (${LINKED}) l WHERE l.id = $2)
         OR EXISTS (SELECT 1 FROM messages WHERE from_id = $2 AND to_id = $1) AS ok`,
    [me.id, otherId, me.role === "admin"],
  );
  // anyone may write to an admin, and anyone may answer someone who wrote to them
  return Boolean(rows[0]?.ok);
}

export interface Thread {
  userId: number;
  name: string;
  role: string;
  last: string;
  lastAt: string;
  lastFromMe: boolean;
  unread: number;
}

export async function threads(meId: number): Promise<Thread[]> {
  const p = await pool();
  if (!p) return [];
  const { rows } = await p.query(
    `WITH mine AS (
       SELECT *, CASE WHEN from_id = $1 THEN to_id ELSE from_id END AS other FROM messages WHERE from_id = $1 OR to_id = $1
     ), last AS (
       SELECT DISTINCT ON (other) other, body, created_at, from_id FROM mine ORDER BY other, id DESC
     )
     SELECT l.other, u.name, u.role, l.body, l.created_at, l.from_id = $1 AS from_me,
            (SELECT count(*)::int FROM mine m WHERE m.other = l.other AND m.to_id = $1 AND m.read_at IS NULL) AS unread
       FROM last l JOIN users u ON u.id = l.other ORDER BY l.created_at DESC LIMIT 200`,
    [meId],
  );
  return rows.map((r) => ({
    userId: r.other,
    name: r.name,
    role: r.role,
    last: r.body,
    lastAt: new Date(r.created_at).toISOString(),
    lastFromMe: r.from_me,
    unread: r.unread,
  }));
}

export interface Message {
  id: number;
  fromMe: boolean;
  body: string;
  at: string;
  read: boolean;
}

/** The conversation with another user (latest 300), marking what they sent as read. */
export async function conversation(meId: number, otherId: number, afterId = 0): Promise<Message[]> {
  const p = await pool();
  if (!p) return [];
  await p.query(`UPDATE messages SET read_at = now() WHERE to_id = $1 AND from_id = $2 AND read_at IS NULL`, [meId, otherId]);
  const { rows } = await p.query(
    `SELECT * FROM (
       SELECT * FROM messages
        WHERE ((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)) AND id > $3
        ORDER BY id DESC LIMIT 300) x ORDER BY id`,
    [meId, otherId, afterId],
  );
  return rows.map((r) => ({ id: r.id, fromMe: r.from_id === meId, body: r.body, at: new Date(r.created_at).toISOString(), read: Boolean(r.read_at) }));
}

export async function send(meId: number, otherId: number, body: string): Promise<Message> {
  const p = await pool();
  if (!p) throw new Error("no-db");
  const { rows } = await p.query(`INSERT INTO messages (from_id, to_id, body) VALUES ($1, $2, $3) RETURNING *`, [meId, otherId, body]);
  const r = rows[0];
  return { id: r.id, fromMe: true, body: r.body, at: new Date(r.created_at).toISOString(), read: false };
}

export async function unreadCount(meId: number): Promise<number> {
  const p = await pool();
  if (!p) return 0;
  const { rows } = await p.query(`SELECT count(*)::int AS n FROM messages WHERE to_id = $1 AND read_at IS NULL`, [meId]);
  return rows[0]?.n ?? 0;
}

export async function userName(id: number): Promise<{ id: number; name: string; role: string } | null> {
  const p = await pool();
  if (!p) return null;
  const { rows } = await p.query(`SELECT id, name, role FROM users WHERE id = $1`, [id]);
  return rows[0] ? { id: rows[0].id, name: rows[0].name, role: rows[0].role } : null;
}
