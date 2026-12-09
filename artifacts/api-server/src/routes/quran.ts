import fs from "node:fs";
import path from "node:path";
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
  getPageVerses,
  getDrillDetail,
  QuranApiError,
  type DrillConfig,
} from "../lib/quran-foundation";
import { analyzeRecitationViaPython } from "../lib/analysis-service";

const router: IRouter = Router();

const VERSE_KEY_REGEX = /^\d{1,3}:\d{1,3}$/;

function loadDrillsFromDisk(): DrillConfig[] {
  const candidates = [
    path.resolve(process.cwd(), "data/drills.json"),
    path.resolve(process.cwd(), "../../data/drills.json"),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) return [];
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as DrillConfig[];
}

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

router.get("/verses/by-page/:page", async (req, res): Promise<void> => {
  const pageNumber = Number(req.params.page);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) {
    res.status(400).json({
      error: "Page number must be an integer between 1 and 604.",
      code: "INVALID_PAGE",
    });
    return;
  }

  try {
    const detail = await getPageVerses(pageNumber);
    res.json(detail);
  } catch (err) {
    if (err instanceof QuranApiError) {
      req.log.warn({ pageNumber, code: err.code, status: err.statusCode }, err.message);
      res.status(err.statusCode).json({ error: err.message, code: err.code ?? null });
      return;
    }
    req.log.error({ pageNumber, err }, "Unexpected error fetching page verses");
    res.status(502).json({ error: "Failed to load Mushaf page from Quran Foundation.", code: "UPSTREAM_ERROR" });
  }
});

router.get("/drills", (_req, res): void => {
  const drills = loadDrillsFromDisk();
  res.json({ drills });
});

router.get("/drills/:id", async (req, res): Promise<void> => {
  const drills = loadDrillsFromDisk();
  const drill = drills.find((d) => d.id === req.params.id);
  if (!drill) {
    res.status(404).json({ error: `Drill "${req.params.id}" not found.`, code: "NOT_FOUND" });
    return;
  }

  try {
    const detail = await getDrillDetail(drill);
    res.json(detail);
  } catch (err) {
    if (err instanceof QuranApiError) {
      req.log.warn({ drillId: drill.id, code: err.code, status: err.statusCode }, err.message);
      res.status(err.statusCode).json({ error: err.message, code: err.code ?? null });
      return;
    }
    req.log.error({ drillId: drill.id, err }, "Unexpected error fetching drill detail");
    res.status(502).json({ error: "Failed to load drill from Quran Foundation.", code: "UPSTREAM_ERROR" });
  }
});

router.post("/analyze", async (req, res): Promise<void> => {
  const parsed = AnalyzeRecitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message, code: "INVALID_BODY" });
    return;
  }

  req.log.info(
    { verseKey: parsed.data.verseKey, audioBytesB64: parsed.data.audioBase64.length },
    "Forwarding recitation audio to internal Python analysis service",
  );

  try {
    const rawResult = await analyzeRecitationViaPython({
      verseKey: parsed.data.verseKey,
      textUthmani: parsed.data.textUthmani,
      audioBase64: parsed.data.audioBase64,
    });
    res.json(AnalyzeRecitationResponse.parse(rawResult));
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    req.log.error(
      { verseKey: parsed.data.verseKey, isTimeout, err: err instanceof Error ? err.message : String(err) },
      "Pronunciation analysis failed",
    );
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? "Pronunciation analysis timed out after 20 seconds."
        : "Pronunciation analysis service could not process the recording.",
      code: isTimeout ? "ANALYSIS_TIMEOUT" : "ANALYSIS_FAILED",
    });
  }
});

export default router;
