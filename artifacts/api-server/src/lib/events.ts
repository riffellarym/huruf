// Live group recitation sessions scheduled for a class. The session itself happens in a meeting app
// (Zoom, Google Meet…) whose link the teacher gives; HURUF handles scheduling, notice and sign-up.
import { getPool as accountsPool } from "./accounts";

type Pool = NonNullable<Awaited<ReturnType<typeof accountsPool>>>;

let ready: Promise<Pool | null> | null = null;
async function pool(): Promise<Pool | null> {
  if (!ready) {
    ready = (async () => {
      const p = await accountsPool();
      if (!p) return null;
      await p.query(`
        CREATE TABLE IF NOT EXISTS class_events (
          id            serial PRIMARY KEY,
          class_id      integer NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          created_by    integer REFERENCES users(id) ON DELETE SET NULL,
          title         text NOT NULL,
          description   text,
          starts_at     timestamptz NOT NULL,
          duration_min  integer NOT NULL,
          link          text,
          capacity      integer,
          cancelled_at  timestamptz,
          created_at    timestamptz NOT NULL DEFAULT now(),
          updated_at    timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS class_events_class ON class_events (class_id, starts_at);
        CREATE TABLE IF NOT EXISTS event_enrollments (
          event_id    integer NOT NULL REFERENCES class_events(id) ON DELETE CASCADE,
          user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          going       boolean NOT NULL,
          updated_at  timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (event_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS event_seen (
          event_id  integer NOT NULL REFERENCES class_events(id) ON DELETE CASCADE,
          user_id   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          seen_at   timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (event_id, user_id)
        )`);
      return p;
    })().catch(() => {
      ready = null;
      return null;
    });
  }
  return ready;
}

export class EventError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export interface EventInput {
  title: string;
  description: string | null;
  startsAt: Date;
  durationMin: number;
  link: string | null;
  capacity: number | null;
}

/** Checks and cleans what a teacher typed. */
export function parseEventInput(b: Record<string, unknown>): EventInput {
  const title = typeof b["title"] === "string" ? b["title"].trim().slice(0, 120) : "";
  if (!title) throw new EventError("Give the session a title.");
  const description = typeof b["description"] === "string" && b["description"].trim() ? b["description"].trim().slice(0, 1500) : null;
  const startsAt = new Date(String(b["startsAt"] ?? ""));
  if (Number.isNaN(startsAt.getTime())) throw new EventError("Choose a date and time.");
  if (startsAt.getTime() < Date.now() - 5 * 60_000) throw new EventError("Choose a time in the future.");
  if (startsAt.getTime() > Date.now() + 366 * 86_400_000) throw new EventError("Choose a time within the next year.");
  const durationMin = Number(b["durationMin"]);
  if (!Number.isInteger(durationMin) || durationMin < 10 || durationMin > 240) throw new EventError("Length must be between 10 and 240 minutes.");
  let link: string | null = typeof b["link"] === "string" && b["link"].trim() ? b["link"].trim() : null;
  if (link) {
    try {
      const u = new URL(link);
      if (u.protocol !== "https:") throw new Error();
      link = u.toString();
    } catch {
      throw new EventError("The meeting link must start with https://");
    }
  }
  const cap = b["capacity"];
  const capacity = cap === null || cap === undefined || cap === "" ? null : Number(cap);
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 500)) throw new EventError("Seats must be between 1 and 500.");
  return { title, description, startsAt, durationMin, link, capacity };
}

async function canManage(p: Pool, user: { id: number; role: string }, classId: number) {
  if (user.role === "admin") return true;
  const { rows } = await p.query(`SELECT 1 FROM classes WHERE id = $1 AND teacher_id = $2`, [classId, user.id]);
  return rows.length > 0;
}

async function eventClass(p: Pool, eventId: number): Promise<number | null> {
  const { rows } = await p.query(`SELECT class_id FROM class_events WHERE id = $1`, [eventId]);
  return rows[0]?.class_id ?? null;
}

export async function createEvent(user: { id: number; role: string }, classId: number, e: EventInput) {
  const p = await pool();
  if (!p) throw new EventError("Accounts aren't available.", 503);
  if (!(await canManage(p, user, classId))) throw new EventError("Only the class teacher can schedule sessions.", 403);
  const { rows } = await p.query(
    `INSERT INTO class_events (class_id, created_by, title, description, starts_at, duration_min, link, capacity)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [classId, user.id, e.title, e.description, e.startsAt, e.durationMin, e.link, e.capacity],
  );
  // the teacher has seen their own session
  await p.query(`INSERT INTO event_seen (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [rows[0].id, user.id]);
  return rows[0].id as number;
}

export async function updateEvent(user: { id: number; role: string }, eventId: number, e: EventInput) {
  const p = await pool();
  if (!p) throw new EventError("Accounts aren't available.", 503);
  const classId = await eventClass(p, eventId);
  if (!classId) throw new EventError("This session doesn't exist.", 404);
  if (!(await canManage(p, user, classId))) throw new EventError("Only the class teacher can change this session.", 403);
  await p.query(
    `UPDATE class_events SET title = $2, description = $3, starts_at = $4, duration_min = $5, link = $6, capacity = $7, updated_at = now()
      WHERE id = $1`,
    [eventId, e.title, e.description, e.startsAt, e.durationMin, e.link, e.capacity],
  );
}

export async function cancelEvent(user: { id: number; role: string }, eventId: number) {
  const p = await pool();
  if (!p) throw new EventError("Accounts aren't available.", 503);
  const classId = await eventClass(p, eventId);
  if (!classId) throw new EventError("This session doesn't exist.", 404);
  if (!(await canManage(p, user, classId))) throw new EventError("Only the class teacher can cancel this session.", 403);
  await p.query(`UPDATE class_events SET cancelled_at = now(), updated_at = now() WHERE id = $1 AND cancelled_at IS NULL`, [eventId]);
}

export async function rsvp(userId: number, eventId: number, going: boolean) {
  const p = await pool();
  if (!p) throw new EventError("Accounts aren't available.", 503);
  const { rows } = await p.query(
    `SELECT e.*, (SELECT count(*)::int FROM event_enrollments x WHERE x.event_id = e.id AND x.going AND x.user_id <> $2) AS others
       FROM class_events e
      WHERE e.id = $1 AND EXISTS (SELECT 1 FROM class_members m WHERE m.class_id = e.class_id AND m.user_id = $2)`,
    [eventId, userId],
  );
  const e = rows[0];
  if (!e) throw new EventError("Only members of this class can sign up.", 403);
  if (e.cancelled_at) throw new EventError("This session was cancelled.");
  if (new Date(e.starts_at).getTime() + e.duration_min * 60_000 < Date.now()) throw new EventError("This session has ended.");
  if (going && e.capacity !== null && e.others >= e.capacity) throw new EventError("This session is full.", 409);
  await p.query(
    `INSERT INTO event_enrollments (event_id, user_id, going) VALUES ($1, $2, $3)
     ON CONFLICT (event_id, user_id) DO UPDATE SET going = EXCLUDED.going, updated_at = now()`,
    [eventId, userId, going],
  );
}

export interface EventRow {
  id: number;
  classId: number;
  className: string;
  teacherName: string;
  title: string;
  description: string | null;
  startsAt: string;
  durationMin: number;
  link: string | null;
  hasLink: boolean;
  capacity: number | null;
  cancelled: boolean;
  going: number;
  myAnswer: "going" | "not_going" | null;
  canManage: boolean;
  isNew: boolean;
  updated: boolean;
  attendees?: Array<{ id: number; name: string; going: boolean }>;
}

/**
 * Sessions of the classes someone belongs to or teaches: upcoming ones, and those of the last 7 days.
 * The meeting link is only given to people who signed up, and to the teacher.
 */
export async function eventsFor(user: { id: number; role: string }): Promise<EventRow[]> {
  const p = await pool();
  if (!p) return [];
  const { rows } = await p.query(
    `SELECT e.*, c.name AS class_name, t.name AS teacher_name, c.teacher_id,
            (SELECT count(*)::int FROM event_enrollments x WHERE x.event_id = e.id AND x.going) AS going_count,
            mine.going AS my_going, s.seen_at
       FROM class_events e
       JOIN classes c ON c.id = e.class_id
       JOIN users t ON t.id = c.teacher_id
       LEFT JOIN event_enrollments mine ON mine.event_id = e.id AND mine.user_id = $1
       LEFT JOIN event_seen s ON s.event_id = e.id AND s.user_id = $1
      WHERE (c.teacher_id = $1 OR EXISTS (SELECT 1 FROM class_members m WHERE m.class_id = c.id AND m.user_id = $1))
        AND e.starts_at + (e.duration_min || ' minutes')::interval > now() - interval '7 days'
      ORDER BY e.starts_at`,
    [user.id],
  );
  const managed = new Set<number>();
  for (const r of rows) if (r.teacher_id === user.id || user.role === "admin") managed.add(r.id);
  const attendees = new Map<number, Array<{ id: number; name: string; going: boolean }>>();
  if (managed.size) {
    const { rows: a } = await p.query(
      `SELECT x.event_id, u.id, u.name, x.going FROM event_enrollments x JOIN users u ON u.id = x.user_id
        WHERE x.event_id = ANY($1::int[]) ORDER BY x.going DESC, u.name`,
      [[...managed]],
    );
    for (const r of a) attendees.set(r.event_id, [...(attendees.get(r.event_id) ?? []), { id: r.id, name: r.name, going: r.going }]);
  }
  return rows.map((r) => {
    const manage = managed.has(r.id);
    const seen = r.seen_at ? new Date(r.seen_at).getTime() : 0;
    const showLink = manage || r.my_going === true;
    return {
      id: r.id,
      classId: r.class_id,
      className: r.class_name,
      teacherName: r.teacher_name,
      title: r.title,
      description: r.description,
      startsAt: new Date(r.starts_at).toISOString(),
      durationMin: r.duration_min,
      link: showLink ? r.link : null,
      hasLink: Boolean(r.link),
      capacity: r.capacity,
      cancelled: Boolean(r.cancelled_at),
      going: r.going_count,
      myAnswer: r.my_going === true ? "going" : r.my_going === false ? "not_going" : null,
      canManage: manage,
      isNew: !manage && !seen,
      updated: !manage && seen > 0 && new Date(r.updated_at).getTime() > seen,
      ...(manage ? { attendees: attendees.get(r.id) ?? [] } : {}),
    };
  });
}

/** Sessions that are new or changed since the person last looked (upcoming only). */
export async function newEventCount(userId: number): Promise<number> {
  const p = await pool();
  if (!p) return 0;
  const { rows } = await p.query(
    `SELECT count(*)::int AS n FROM class_events e
       JOIN class_members m ON m.class_id = e.class_id AND m.user_id = $1
       LEFT JOIN event_seen s ON s.event_id = e.id AND s.user_id = $1
      WHERE e.starts_at + (e.duration_min || ' minutes')::interval > now()
        AND (s.seen_at IS NULL OR e.updated_at > s.seen_at)`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}

/** The next session someone signed up for that starts within 30 minutes (or is running), for the banner. */
export async function soonEvent(userId: number) {
  const p = await pool();
  if (!p) return null;
  const { rows } = await p.query(
    `SELECT e.id, e.title, e.starts_at, e.duration_min, e.link, c.name AS class_name FROM class_events e
       JOIN classes c ON c.id = e.class_id
       LEFT JOIN event_enrollments x ON x.event_id = e.id AND x.user_id = $1
      WHERE e.cancelled_at IS NULL AND (x.going OR c.teacher_id = $1)
        AND e.starts_at < now() + interval '30 minutes'
        AND e.starts_at + (e.duration_min || ' minutes')::interval > now()
      ORDER BY e.starts_at LIMIT 1`,
    [userId],
  );
  const r = rows[0];
  return r
    ? { id: r.id as number, title: r.title as string, className: r.class_name as string, startsAt: new Date(r.starts_at).toISOString(), durationMin: r.duration_min as number, link: r.link as string | null }
    : null;
}

export async function markEventsSeen(userId: number) {
  const p = await pool();
  if (!p) return;
  await p.query(
    `INSERT INTO event_seen (event_id, user_id)
       SELECT e.id, $1 FROM class_events e JOIN class_members m ON m.class_id = e.class_id AND m.user_id = $1
     ON CONFLICT (event_id, user_id) DO UPDATE SET seen_at = now()`,
    [userId],
  );
}

/** A calendar file (.ics) for one session, for people who can see it. */
export async function eventIcs(user: { id: number; role: string }, eventId: number, appUrl: string): Promise<string | null> {
  const list = await eventsFor(user);
  const e = list.find((x) => x.id === eventId);
  if (!e) return null;
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const start = new Date(e.startsAt);
  const end = new Date(start.getTime() + e.durationMin * 60_000);
  const desc = [e.description, e.link ? `Join: ${e.link}` : null, `Class: ${e.className} (${e.teacherName})`, `HURUF: ${appUrl}/live`]
    .filter(Boolean)
    .join("\n");
  const fold = (line: string) => line.match(/.{1,73}/gu)?.join("\r\n ") ?? line;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HURUF//Live sessions//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:huruf-event-${e.id}@huruf`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    fold(`SUMMARY:${esc(`${e.title} · ${e.className}`)}`),
    fold(`DESCRIPTION:${esc(desc)}`),
    ...(e.link ? [fold(`URL:${e.link}`), fold(`LOCATION:${esc(e.link)}`)] : []),
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Live recitation session in 15 minutes",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
