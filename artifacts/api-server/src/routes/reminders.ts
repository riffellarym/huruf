import { Router, type IRouter } from "express";
import { checkInput, publicKey, removeReminder, saveReminder, sendTest, tick, updateActivity } from "../lib/reminders";

const router: IRouter = Router();

router.get("/reminders/key", async (_req, res) => {
  const key = await publicKey();
  res.json({ publicKey: key });
});

router.put("/reminders", async (req, res) => {
  const r = checkInput(req.body ?? {});
  if (typeof r === "string") return void res.status(400).json({ error: r });
  try {
    await saveReminder(r, req.user?.id ?? null);
    res.json({ ok: true });
  } catch {
    res.status(503).json({ error: "Reminders aren't available right now." });
  }
});

router.post("/reminders/activity", async (req, res) => {
  const b = req.body ?? {};
  const endpoint = typeof b.endpoint === "string" ? b.endpoint : "";
  if (!endpoint) return void res.status(400).json({ error: "Missing endpoint." });
  const lastActive = typeof b.lastActive === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.lastActive) ? b.lastActive : null;
  const found = await updateActivity(endpoint, lastActive, Number(b.streak) || 0, typeof b.nextUp === "string" ? b.nextUp : null);
  res.json({ ok: true, found });
});

router.delete("/reminders", async (req, res) => {
  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
  if (endpoint) await removeReminder(endpoint);
  res.json({ ok: true });
});

router.post("/reminders/test", async (req, res) => {
  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
  res.json({ ok: endpoint ? await sendTest(endpoint) : false });
});

// Called by the scheduled workflow (and harmless to call more often: each message goes once a day).
router.all("/reminders/tick", async (_req, res) => {
  res.json(await tick());
});

export default router;
