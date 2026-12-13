import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { teachersOfLearner } from "../lib/accounts";
import { canMessage, contacts, conversation, send, threads, unreadCount, userName } from "../lib/messages";
import { requestCounts, requestsOfLearner, teacherInbox } from "../lib/review-store";
import {
  EventError,
  cancelEvent,
  createEvent,
  eventIcs,
  eventsFor,
  markEventsSeen,
  newEventCount,
  parseEventInput,
  rsvp,
  soonEvent,
  updateEvent,
} from "../lib/events";

const router: IRouter = Router();

const signedIn = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user) return void res.status(401).json({ error: "Sign in first." });
  next();
};
const isTeacher = (req: Request) => req.user?.role === "teacher" || req.user?.role === "admin";

// a small brake on floods: 30 messages a minute per sender
const sent = new Map<number, number[]>();
function tooFast(userId: number) {
  const now = Date.now();
  const recent = (sent.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  sent.set(userId, recent);
  return recent.length > 30;
}

// ---------- counts for the menu badges ----------

router.get("/inbox/counts", signedIn, async (req, res) => {
  const [messages, r, newEvents, soon] = await Promise.all([
    unreadCount(req.user!.id),
    requestCounts(req.user!.id, isTeacher(req)),
    newEventCount(req.user!.id),
    soonEvent(req.user!.id),
  ]);
  res.json({ messages, newAnswers: r.newAnswers, waitingRequests: r.waiting, newEvents, soonEvent: soon });
});

// ---------- messages ----------

router.get("/messages/contacts", signedIn, async (req, res) => {
  res.json({ contacts: await contacts(req.user!) });
});

router.get("/messages", signedIn, async (req, res) => {
  res.json({ threads: await threads(req.user!.id) });
});

router.get("/messages/:userId", signedIn, async (req, res) => {
  const other = Number(req.params["userId"]);
  if (!Number.isInteger(other)) return void res.status(400).json({ error: "Bad user." });
  const person = await userName(other);
  if (!person) return void res.status(404).json({ error: "This person doesn't exist." });
  const after = Number(req.query["after"] ?? 0) || 0;
  res.json({
    with: person,
    canWrite: await canMessage(req.user!, other),
    messages: await conversation(req.user!.id, other, after),
  });
});

router.post("/messages/:userId", signedIn, async (req, res) => {
  const other = Number(req.params["userId"]);
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if (!Number.isInteger(other) || !body) return void res.status(400).json({ error: "Write a message first." });
  if (body.length > 2000) return void res.status(400).json({ error: "Keep messages under 2000 characters." });
  if (!(await canMessage(req.user!, other)))
    return void res.status(403).json({ error: "You can only message people in your classes or linked by a correction request." });
  if (tooFast(req.user!.id)) return void res.status(429).json({ error: "You're sending messages too fast. Wait a moment." });
  res.status(201).json({ message: await send(req.user!.id, other, body) });
});

// ---------- correction requests ----------

router.get("/corrections/teachers", signedIn, async (req, res) => {
  res.json({ teachers: await teachersOfLearner(req.user!.id) });
});

router.get("/corrections/mine", signedIn, async (req, res) => {
  res.json({ requests: await requestsOfLearner(req.user!.id) });
});

router.get("/corrections/inbox", signedIn, async (req, res) => {
  if (!isTeacher(req)) return void res.status(403).json({ error: "This is for teachers." });
  res.json(await teacherInbox(req.user!.id));
});

// ---------- live sessions ----------

const handle =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof EventError) return void res.status(err.status).json({ error: err.message });
      throw err;
    }
  };
const idOf = (req: Request, name: string) => {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n)) throw new EventError("Not found.", 404);
  return n;
};

router.get("/events", signedIn, handle(async (req, res) => {
  res.json({ events: await eventsFor(req.user!) });
}));

router.post("/events/seen", signedIn, handle(async (req, res) => {
  await markEventsSeen(req.user!.id);
  res.json({ ok: true });
}));

router.post("/classes/:classId/events", signedIn, handle(async (req, res) => {
  const id = await createEvent(req.user!, idOf(req, "classId"), parseEventInput(req.body ?? {}));
  res.status(201).json({ id });
}));

router.put("/events/:id", signedIn, handle(async (req, res) => {
  await updateEvent(req.user!, idOf(req, "id"), parseEventInput(req.body ?? {}));
  res.json({ ok: true });
}));

router.post("/events/:id/cancel", signedIn, handle(async (req, res) => {
  await cancelEvent(req.user!, idOf(req, "id"));
  res.json({ ok: true });
}));

router.put("/events/:id/rsvp", signedIn, handle(async (req, res) => {
  const going = req.body?.going;
  if (typeof going !== "boolean") throw new EventError("Say whether you're coming.");
  await rsvp(req.user!.id, idOf(req, "id"), going);
  res.json({ ok: true });
}));

router.get("/events/:id/calendar.ics", signedIn, handle(async (req, res) => {
  const ics = await eventIcs(req.user!, idOf(req, "id"), `${req.protocol}://${req.get("host")}`);
  if (!ics) throw new EventError("This session doesn't exist.", 404);
  res.setHeader("content-type", "text/calendar; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="huruf-session-${req.params["id"]}.ics"`);
  res.send(ics);
}));

export default router;
