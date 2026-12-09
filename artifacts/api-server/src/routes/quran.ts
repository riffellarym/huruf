import { Router, type IRouter } from "express";
import {
  ListChaptersResponse,
  ListRecitersResponse,
  GetVerseQueryParams,
  GetVerseResponse,
  AnalyzeRecitationBody,
  AnalyzeRecitationResponse,
} from "@workspace/api-zod";
import {
  getOrderedChapters,
  getReciters,
  getVerseDetail,
  QuranApiError,
} from "../lib/quran-foundation";

const router: IRouter = Router();

const VERSE_KEY_REGEX = /^\d{1,3}:\d{1,3}$/;

router.get("/chapters", async (req, res): Promise<void> => {
  try {
    const result = await getOrderedChapters();
    res.json(ListChaptersResponse.parse(result));
  } catch (err) {
    if (err instanceof QuranApiError) {
      req.log.warn({ code: err.code, status: err.statusCode }, err.message);
      res.status(err.statusCode).json({ error: err.message, code: err.code ?? null });
      return;
    }
    req.log.error({ err }, "Unexpected error listing chapters");
    res.status(502).json({ error: "Failed to load chapters from Quran Foundation.", code: "UPSTREAM_ERROR" });
  }
});

router.get("/reciters", async (req, res): Promise<void> => {
  try {
    const result = await getReciters();
    res.json(ListRecitersResponse.parse(result));
  } catch (err) {
    if (err instanceof QuranApiError) {
      req.log.warn({ code: err.code, status: err.statusCode }, err.message);
      res.status(err.statusCode).json({ error: err.message, code: err.code ?? null });
      return;
    }
    req.log.error({ err }, "Unexpected error listing reciters");
    res.status(502).json({ error: "Failed to load reciters from Quran Foundation.", code: "UPSTREAM_ERROR" });
  }
});

router.get("/verses/by-key", async (req, res): Promise<void> => {
  const parsed = GetVerseQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message, code: "INVALID_QUERY" });
    return;
  }

  const { verseKey, reciterId } = parsed.data;
  if (!VERSE_KEY_REGEX.test(verseKey)) {
    res.status(400).json({
      error: "verseKey must be in chapter:ayah format (for example, 1:1).",
      code: "INVALID_VERSE_KEY",
    });
    return;
  }

  try {
    const detail = await getVerseDetail(verseKey, reciterId);
    res.json(GetVerseResponse.parse(detail));
  } catch (err) {
    if (err instanceof QuranApiError) {
      req.log.warn({ verseKey, code: err.code, status: err.statusCode }, err.message);
      res.status(err.statusCode).json({ error: err.message, code: err.code ?? null });
      return;
    }
    req.log.error({ verseKey, err }, "Unexpected error fetching verse detail");
    res.status(502).json({ error: "Failed to load ayah from Quran Foundation.", code: "UPSTREAM_ERROR" });
  }
});

router.post("/analyze", async (req, res): Promise<void> => {
  const parsed = AnalyzeRecitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message, code: "INVALID_BODY" });
    return;
  }

  req.log.info(
    { verseKey: parsed.data.verseKey, hasAudio: Boolean(parsed.data.audioBase64) },
    "Recitation analysis requested (stubbed not_available)",
  );

  res.json(AnalyzeRecitationResponse.parse({ status: "not_available" }));
});

export default router;
