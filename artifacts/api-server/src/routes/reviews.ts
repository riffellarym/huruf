import { Router, type IRouter } from "express";
import { teachersOfLearner } from "../lib/accounts";
import {
  REVIEW_TTL_DAYS,
  createReview,
  getReview,
  getReviewAudio,
  markRequestSeen,
  reviewsConfigured,
  saveTeacherReview,
  type TeacherStatus,
  type TeacherWordNote,
} from "../lib/review-store";

const router: IRouter = Router();

const VERSE_KEY = /^\d{1,3}:\d{1,3}$/;
const ID = /^[A-Za-z0-9_-]{8,40}$/;
const STATUSES: TeacherStatus[] = ["correct", "minor", "wrong", "missed"];
const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // ~2 minutes of 16 kHz mono WAV

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

router.get("/reviews/enabled", (_req, res): void => {
  res.json({ enabled: reviewsConfigured(), ttlDays: REVIEW_TTL_DAYS });
});

router.post("/reviews", async (req, res): Promise<void> => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const verseKey = str(b["verseKey"], 10);
  const textUthmani = str(b["textUthmani"], 4000);
  const audioBase64 = typeof b["audioBase64"] === "string" ? (b["audioBase64"] as string) : "";
  const rawWords = Array.isArray(b["words"]) ? (b["words"] as unknown[]) : [];
  const words = rawWords
    .slice(0, 400)
    .map((w) => w as { position?: unknown; word?: unknown })
    .filter((w) => Number.isInteger(w.position) && typeof w.word === "string")
    .map((w) => ({ position: w.position as number, word: String(w.word).slice(0, 80) }));

  if (!verseKey || !VERSE_KEY.test(verseKey) || !textUthmani || !audioBase64 || words.length === 0) {
    res.status(400).json({ error: "verseKey, textUthmani, words and audioBase64 are required.", code: "INVALID_BODY" });
    return;
  }
  const audio = Buffer.from(audioBase64.replace(/^data:[^,]*,/, ""), "base64");
  if (audio.length < 44 || audio.length > MAX_AUDIO_BYTES || audio.subarray(0, 4).toString() !== "RIFF") {
    res.status(400).json({ error: "Audio must be a WAV recording under 4 MB.", code: "INVALID_AUDIO" });
    return;
  }
  if (!reviewsConfigured()) {
    res.status(503).json({ error: "Teacher reviews are not set up on this server.", code: "REVIEWS_DISABLED" });
    return;
  }

  // signed in: the request can go straight to a teacher of one of their classes, or to any HURUF teacher
  let teacherId: number | null = null;
  let openToAll = false;
  const sendTo = typeof b["sendTo"] === "string" ? (b["sendTo"] as string) : "";
  if (sendTo && !req.user) {
    res.status(401).json({ error: "Sign in to send this to a teacher.", code: "SIGN_IN" });
    return;
  }
  if (sendTo === "any") openToAll = true;
  else if (sendTo.startsWith("teacher:")) {
    const id = Number(sendTo.slice(8));
    if (!(await teachersOfLearner(req.user!.id)).some((t) => t.id === id)) {
      res.status(400).json({ error: "You can send requests to the teachers of your classes.", code: "BAD_TEACHER" });
      return;
    }
    teacherId = id;
  }

  try {
    const created = await createReview({
      learnerId: req.user?.id ?? null,
      teacherId,
      openToAll,
      verseKey,
      textUthmani,
      words,
      audio,
      aiResult: b["aiResult"] ?? null,
      learnerNote: str(b["learnerNote"], 500),
    });
    if (!created) {
      res.status(503).json({ error: "Review storage is unavailable. Try again later.", code: "REVIEWS_UNAVAILABLE" });
      return;
    }
    req.log.info({ verseKey, audioBytes: audio.length }, "Created teacher review");
    res.status(201).json(created);
  } catch (err) {
    req.log.error({ err: err instanceof Error ? err.message : String(err) }, "Creating review failed");
    res.status(500).json({ error: "Could not create the review link.", code: "REVIEW_CREATE_FAILED" });
  }
});

router.get("/reviews/:id", async (req, res): Promise<void> => {
  const id = req.params["id"] ?? "";
  if (!ID.test(id)) {
    res.status(404).json({ error: "Review not found.", code: "NOT_FOUND" });
    return;
  }
  try {
    const review = await getReview(id);
    if (!review) {
      res.status(404).json({ error: "This review link has expired or doesn't exist.", code: "NOT_FOUND" });
      return;
    }
    if (req.user && review.review) await markRequestSeen(id, req.user.id);
    res.json(review);
  } catch (err) {
    req.log.error({ err: err instanceof Error ? err.message : String(err) }, "Loading review failed");
    res.status(500).json({ error: "Could not load the review.", code: "REVIEW_LOAD_FAILED" });
  }
});

router.get("/reviews/:id/audio", async (req, res): Promise<void> => {
  const id = req.params["id"] ?? "";
  if (!ID.test(id)) {
    res.status(404).end();
    return;
  }
  try {
    const audio = await getReviewAudio(id);
    if (!audio) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", "audio/wav");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(audio);
  } catch (err) {
    req.log.error({ err: err instanceof Error ? err.message : String(err) }, "Loading review audio failed");
    res.status(500).end();
  }
});

router.put("/reviews/:id/review", async (req, res): Promise<void> => {
  const id = req.params["id"] ?? "";
  const b = (req.body ?? {}) as Record<string, unknown>;
  const key = typeof b["key"] === "string" ? (b["key"] as string) : "";
  const rawWords = Array.isArray(b["words"]) ? (b["words"] as unknown[]) : [];
  const words: TeacherWordNote[] = rawWords
    .slice(0, 400)
    .map((w) => w as Record<string, unknown>)
    .filter((w) => Number.isInteger(w["position"]) && STATUSES.includes(w["status"] as TeacherStatus))
    .map((w) => ({
      position: w["position"] as number,
      status: w["status"] as TeacherStatus,
      ...(str(w["comment"], 500) ? { comment: str(w["comment"], 500)! } : {}),
      ...(str(w["expectedLetter"], 8) ? { expectedLetter: str(w["expectedLetter"], 8)! } : {}),
      ...(str(w["heardLetter"], 8) ? { heardLetter: str(w["heardLetter"], 8)! } : {}),
    }));

  if (!ID.test(id) || !key) {
    res.status(400).json({ error: "Missing review id or teacher key.", code: "INVALID_BODY" });
    return;
  }
  try {
    const teacher = req.user && (req.user.role === "teacher" || req.user.role === "admin") ? req.user : null;
    const result = await saveTeacherReview(
      id,
      key,
      {
        reviewerName: str(b["reviewerName"], 80) ?? teacher?.name ?? null,
        overall: str(b["overall"], 2000) ?? "",
        words,
      },
      teacher?.id ?? null,
    );
    if (result === "ok") res.json({ ok: true });
    else if (result === "forbidden") res.status(403).json({ error: "This teacher link isn't valid.", code: "FORBIDDEN" });
    else if (result === "not_found") res.status(404).json({ error: "This review link has expired.", code: "NOT_FOUND" });
    else res.status(503).json({ error: "Review storage is unavailable.", code: "REVIEWS_UNAVAILABLE" });
  } catch (err) {
    req.log.error({ err: err instanceof Error ? err.message : String(err) }, "Saving teacher review failed");
    res.status(500).json({ error: "Could not save the corrections.", code: "REVIEW_SAVE_FAILED" });
  }
});

export default router;
