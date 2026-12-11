import { Router, type IRouter } from "express";
import {
  REASONS,
  addReport,
  feedbackConfigured,
  isAdmin,
  listReports,
  setReportStatus,
  type Reason,
  type ReportStatus,
} from "../lib/ai-feedback-store";

const router: IRouter = Router();
const VERSE_KEY = /^\d{1,3}:\d{1,3}$/;
const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

router.get("/ai-feedback/enabled", (_req, res): void => {
  res.json({ enabled: feedbackConfigured() });
});

// Anyone can report an AI remark as wrong
router.post("/ai-feedback", async (req, res): Promise<void> => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const verseKey = str(b["verseKey"], 10);
  const word = str(b["word"], 80);
  const mistakeType = str(b["mistakeType"], 40);
  const remark = str(b["remark"], 500);
  const reason = b["reason"] as Reason;
  const wordPosition = b["wordPosition"];
  if (
    !verseKey || !VERSE_KEY.test(verseKey) || !word || !mistakeType || !remark ||
    !Number.isInteger(wordPosition) || !REASONS.includes(reason)
  ) {
    res.status(400).json({ error: "Missing or invalid report fields.", code: "INVALID_BODY" });
    return;
  }
  try {
    const ok = await addReport({
      verseKey,
      wordPosition: wordPosition as number,
      word,
      mistakeType,
      remark,
      reason,
      comment: str(b["comment"], 1000),
    });
    if (!ok) {
      res.status(503).json({ error: "Feedback isn't set up on this server.", code: "FEEDBACK_DISABLED" });
      return;
    }
    req.log.info({ verseKey, wordPosition, mistakeType, reason }, "AI feedback report received");
    res.status(201).json({ ok: true });
  } catch (err) {
    req.log.error({ err: err instanceof Error ? err.message : String(err) }, "Saving AI feedback failed");
    res.status(500).json({ error: "Could not save your report.", code: "FEEDBACK_SAVE_FAILED" });
  }
});

// Admin only (ADMIN_KEY): list and decide reports
router.get("/ai-feedback", async (req, res): Promise<void> => {
  if (!(isAdmin(req.header("x-admin-key")) || req.user?.role === "admin")) {
    res.status(403).json({ error: "Admin key required.", code: "FORBIDDEN" });
    return;
  }
  const status = req.query["status"] as ReportStatus | undefined;
  const reports = await listReports(
    status && ["new", "confirmed", "rejected"].includes(status) ? status : undefined,
  );
  if (!reports) {
    res.status(503).json({ error: "Feedback storage unavailable.", code: "FEEDBACK_DISABLED" });
    return;
  }
  res.json({ reports });
});

router.post("/ai-feedback/:id/status", async (req, res): Promise<void> => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (!(isAdmin(req.header("x-admin-key")) || req.user?.role === "admin")) {
    res.status(403).json({ error: "Admin key required.", code: "FORBIDDEN" });
    return;
  }
  const id = Number(req.params["id"]);
  const status = b["status"] as ReportStatus;
  if (!Number.isInteger(id) || !["new", "confirmed", "rejected"].includes(status)) {
    res.status(400).json({ error: "Invalid id or status.", code: "INVALID_BODY" });
    return;
  }
  const ok = await setReportStatus(id, status);
  if (!ok) {
    res.status(404).json({ error: "Report not found.", code: "NOT_FOUND" });
    return;
  }
  res.json({ ok: true });
});

export default router;
