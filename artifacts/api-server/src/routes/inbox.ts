import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { teachersOfLearner } from "../lib/accounts";
import { canMessage, contacts, conversation, send, threads, unreadCount, userName } from "../lib/messages";
import { requestCounts, requestsOfLearner, teacherInbox } from "../lib/review-store";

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
  const [messages, r] = await Promise.all([unreadCount(req.user!.id), requestCounts(req.user!.id, isTeacher(req))]);
  res.json({ messages, newAnswers: r.newAnswers, waitingRequests: r.waiting });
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

export default router;
