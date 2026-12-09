import { logger } from "./logger";
import { ALL_CHAPTERS_META } from "./quran-chapters-index";

const AUTH_BASE_URL = "https://prelive-oauth2.quran.foundation";
const CONTENT_API_BASE_URL = "https://apis-prelive.quran.foundation/content/api/v4";
const AUDIO_CDN_BASE = "https://audio.qurancdn.com/";
const GRANULAR_SCOPES =
  "content.quran.read content.translations.read content.audio.read content.metadata.read";

export class QuranApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "QuranApiError";
  }
}

interface TokenCache {
  accessToken: string;
  expiresAtMs: number;
}

let tokenCache: TokenCache | null = null;
let inflightTokenPromise: Promise<string> | null = null;

function getCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env["QF_PRELIVE_ID_SECRET"];
  const clientSecret = process.env["QF_PRELIVE_CLIENT_SECRET"];
  if (!clientId || !clientSecret) {
    throw new QuranApiError(
      "Quran Foundation pre-live credentials are not configured on the server.",
      500,
      "MISSING_CREDENTIALS",
    );
  }
  return { clientId, clientSecret };
}

async function requestClientCredentialsToken(): Promise<TokenCache> {
  const { clientId, clientSecret } = getCredentials();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const tryScope = async (scope: string) => {
    const res = await fetch(`${AUTH_BASE_URL}/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "HURUF-Server/1.0",
      },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        scope,
      }).toString(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    return { res, data };
  };

  let { res, data } = await tryScope(GRANULAR_SCOPES);
  if (!res.ok && data.error === "invalid_scope") {
    ({ res, data } = await tryScope("content"));
  }

  if (!res.ok || !data.access_token) {
    logger.error(
      { status: res.status, error: data.error },
      "Failed to obtain Quran Foundation OAuth2 access token",
    );
    throw new QuranApiError(
      "Unable to authenticate with Quran Foundation API.",
      502,
      "AUTH_FAILED",
    );
  }

  const expiresInSec = typeof data.expires_in === "number" ? data.expires_in : 3600;
  return {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
  };
}

async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && tokenCache && Date.now() < tokenCache.expiresAtMs) {
    return tokenCache.accessToken;
  }

  if (!inflightTokenPromise) {
    inflightTokenPromise = requestClientCredentialsToken()
      .then((cached) => {
        tokenCache = cached;
        return cached.accessToken;
      })
      .finally(() => {
        inflightTokenPromise = null;
      });
  }

  return inflightTokenPromise;
}

async function qfGet<T>(pathWithQuery: string, retryOn401 = true): Promise<T> {
  const { clientId } = getCredentials();
  const token = await getAccessToken(false);

  const res = await fetch(`${CONTENT_API_BASE_URL}${pathWithQuery}`, {
    headers: {
      "x-auth-token": token,
      "x-client-id": clientId,
      "User-Agent": "HURUF-Server/1.0",
      Accept: "application/json",
    },
  });

  if (res.status === 401 && retryOn401) {
    logger.warn({ path: pathWithQuery }, "Quran Foundation token rejected (401); refreshing once");
    tokenCache = null;
    await getAccessToken(true);
    return qfGet<T>(pathWithQuery, false);
  }

  if (res.status === 404) {
    throw new QuranApiError("Requested Quran content was not found in pre-live.", 404, "NOT_FOUND");
  }

  if (!res.ok) {
    logger.error(
      { status: res.status, path: pathWithQuery },
      "Quran Foundation Content API error",
    );
    throw new QuranApiError(
      `Quran Foundation API returned status ${res.status}`,
      502,
      "UPSTREAM_ERROR",
    );
  }

  return (await res.json()) as T;
}

// --- In-memory caches for metadata & chapter audio timings ---

interface CachedValue<T> {
  value: T;
  expiresAtMs: number;
}

let chaptersCache: CachedValue<OrderedChaptersResult> | null = null;
let recitersCache: CachedValue<RecitersResult> | null = null;
let translationIdsCache: CachedValue<TranslationIds> | null = null;
const chapterAudioCache = new Map<string, CachedValue<ChapterAudioFile | null>>();

export interface OrderedChapter {
  id: number;
  nameSimple: string;
  nameArabic: string;
  translatedName: string;
  versesCount: number;
  revelationPlace: string;
  isJuz30: boolean;
  available: boolean;
}

export interface OrderedChaptersResult {
  environment: string;
  chapters: OrderedChapter[];
}

interface QfChapter {
  id: number;
  name_simple: string;
  name_arabic: string;
  verses_count: number;
  revelation_place?: string;
  translated_name?: { name?: string };
}

export async function getOrderedChapters(): Promise<OrderedChaptersResult> {
  if (chaptersCache && Date.now() < chaptersCache.expiresAtMs) {
    return chaptersCache.value;
  }

  const data = await qfGet<{ chapters?: QfChapter[] }>("/chapters?language=en");
  const liveMap = new Map<number, QfChapter>();
  for (const ch of data.chapters ?? []) {
    liveMap.set(ch.id, ch);
  }

  const allChapters: OrderedChapter[] = ALL_CHAPTERS_META.map((meta) => {
    const live = liveMap.get(meta.id);
    return {
      id: meta.id,
      nameSimple: live?.name_simple ?? meta.nameSimple,
      nameArabic: live?.name_arabic ?? meta.nameArabic,
      translatedName: live?.translated_name?.name ?? meta.translatedName,
      versesCount: live?.verses_count ?? meta.versesCount,
      revelationPlace: live?.revelation_place ?? meta.revelationPlace,
      isJuz30: meta.id >= 78,
      available: live !== undefined,
    };
  });

  // Order: Al-Fatihah (1) first, then Juz' 30 (78..114), then Surahs 2..77
  const fatiha = allChapters.filter((c) => c.id === 1);
  const juz30 = allChapters.filter((c) => c.id >= 78).sort((a, b) => a.id - b.id);
  const rest = allChapters.filter((c) => c.id >= 2 && c.id <= 77).sort((a, b) => a.id - b.id);

  const result: OrderedChaptersResult = {
    environment: liveMap.size < 114 ? "prelive" : "production",
    chapters: [...fatiha, ...juz30, ...rest],
  };

  chaptersCache = { value: result, expiresAtMs: Date.now() + 10 * 60 * 1000 };
  return result;
}

export interface ReciterItem {
  id: number;
  name: string;
  style: string | null;
  isDefault: boolean;
}

export interface RecitersResult {
  defaultReciterId: number;
  reciters: ReciterItem[];
}

interface QfRecitation {
  id: number;
  reciter_name: string;
  style?: string | null;
  translated_name?: { name?: string };
}

export async function getReciters(): Promise<RecitersResult> {
  if (recitersCache && Date.now() < recitersCache.expiresAtMs) {
    return recitersCache.value;
  }

  const data = await qfGet<{ recitations?: QfRecitation[] }>(
    "/resources/recitations?language=en",
  );
  const raw = data.recitations ?? [];
  if (raw.length === 0) {
    throw new QuranApiError("No recitations available from Quran Foundation.", 502, "NO_RECITERS");
  }

  // Dynamically locate Mahmoud Khalil Al-Husary from the recitations endpoint
  const husary =
    raw.find(
      (r) =>
        /husar/i.test(r.reciter_name) &&
        (!r.style || /murattal/i.test(r.style)),
    ) ??
    raw.find((r) => /husar/i.test(r.reciter_name)) ??
    raw[0];

  const defaultReciterId = husary.id;
  const reciters: ReciterItem[] = raw
    .map((r) => ({
      id: r.id,
      name: r.translated_name?.name ?? r.reciter_name,
      style: r.style ?? null,
      isDefault: r.id === defaultReciterId,
    }))
    .sort((a, b) => (a.isDefault === b.isDefault ? a.name.localeCompare(b.name) : a.isDefault ? -1 : 1));

  const result: RecitersResult = { defaultReciterId, reciters };
  recitersCache = { value: result, expiresAtMs: Date.now() + 10 * 60 * 1000 };
  return result;
}

interface TranslationIds {
  englishId: number | null;
  englishName: string | null;
  transliterationId: number | null;
}

interface QfTranslationResource {
  id: number;
  name: string;
  author_name?: string;
  language_name?: string;
}

async function getTranslationIds(): Promise<TranslationIds> {
  if (translationIdsCache && Date.now() < translationIdsCache.expiresAtMs) {
    return translationIdsCache.value;
  }

  const data = await qfGet<{ translations?: QfTranslationResource[] }>(
    "/resources/translations?language=en",
  );
  const english = (data.translations ?? []).filter(
    (t) => t.language_name?.toLowerCase() === "english",
  );

  const transliteration = english.find((t) => /transliteration/i.test(t.name));
  const englishTranslation =
    english.find((t) => !/transliteration/i.test(t.name) && /haleem|saheeh|clear/i.test(t.name)) ??
    english.find((t) => !/transliteration/i.test(t.name));

  const value: TranslationIds = {
    englishId: englishTranslation?.id ?? null,
    englishName: englishTranslation?.name ?? null,
    transliterationId: transliteration?.id ?? null,
  };

  translationIdsCache = { value, expiresAtMs: Date.now() + 10 * 60 * 1000 };
  return value;
}

interface ChapterAudioTimestamp {
  verse_key: string;
  timestamp_from: number;
  timestamp_to: number;
  segments?: number[][];
}

interface ChapterAudioFile {
  audio_url: string;
  timestamps?: ChapterAudioTimestamp[];
}

async function getChapterAudio(
  reciterId: number,
  chapterId: number,
): Promise<ChapterAudioFile | null> {
  const cacheKey = `${reciterId}:${chapterId}`;
  const cached = chapterAudioCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAtMs) {
    return cached.value;
  }

  try {
    const data = await qfGet<{ audio_file?: ChapterAudioFile }>(
      `/chapter_recitations/${reciterId}/${chapterId}?segments=true`,
    );
    const file = data.audio_file ?? null;
    chapterAudioCache.set(cacheKey, {
      value: file,
      expiresAtMs: Date.now() + 30 * 60 * 1000,
    });
    return file;
  } catch (err) {
    logger.warn(
      { reciterId, chapterId, err: err instanceof Error ? err.message : String(err) },
      "Chapter audio with segments unavailable for reciter/chapter",
    );
    return null;
  }
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveAudioUrl(relativeOrAbsolute: string | null | undefined): string | null {
  if (!relativeOrAbsolute) return null;
  if (relativeOrAbsolute.startsWith("//")) {
    return `https:${relativeOrAbsolute}`;
  }
  try {
    return new URL(relativeOrAbsolute, AUDIO_CDN_BASE).toString();
  } catch {
    return null;
  }
}

interface QfWord {
  id: number;
  position: number;
  char_type_name?: string;
  text_uthmani?: string;
  text?: string;
  line_number?: number;
  audio_url?: string | null;
  translation?: { text?: string | null } | null;
  transliteration?: { text?: string | null } | null;
}

interface QfVerse {
  id: number;
  verse_number: number;
  verse_key: string;
  text_uthmani?: string;
  words?: QfWord[];
  translations?: Array<{ resource_id: number; text: string }>;
}

export interface PageWordItem {
  id: number;
  verseKey: string;
  verseNumber: number;
  position: number;
  charType: string;
  textUthmani: string;
  lineNumber: number;
}

export interface PageVerseItem {
  verseKey: string;
  chapterId: number;
  verseNumber: number;
  textUthmani: string;
  words: PageWordItem[];
}

export interface PageDetail {
  pageNumber: number;
  mushafId: number;
  verses: PageVerseItem[];
  lines: Array<{
    lineNumber: number;
    words: PageWordItem[];
  }>;
}

export async function getPageVerses(pageNumber: number): Promise<PageDetail> {
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) {
    throw new QuranApiError("Page number must be between 1 and 604.", 400, "INVALID_PAGE");
  }

  const query = new URLSearchParams({
    mushaf: "1",
    words: "true",
    word_fields: "text_uthmani,line_number,location,position,char_type_name",
    fields: "text_uthmani",
    per_page: "50",
  });

  const data = await qfGet<{ verses?: QfVerse[] }>(
    `/verses/by_page/${pageNumber}?${query.toString()}`,
  );

  const rawVerses = data.verses ?? [];
  if (rawVerses.length === 0) {
    throw new QuranApiError(
      `Mushaf page ${pageNumber} is not available in the connected pre-live dataset.`,
      404,
      "NOT_FOUND",
    );
  }

  const lineMap = new Map<number, PageWordItem[]>();
  const verses: PageVerseItem[] = rawVerses.map((v) => {
    const chapterId = Number(v.verse_key.split(":")[0]);
    const words: PageWordItem[] = (v.words ?? []).map((w) => {
      const item: PageWordItem = {
        id: w.id,
        verseKey: v.verse_key,
        verseNumber: v.verse_number,
        position: w.position,
        charType: w.char_type_name ?? "word",
        textUthmani: w.text_uthmani ?? w.text ?? "",
        lineNumber: typeof w.line_number === "number" ? w.line_number : 1,
      };
      const existing = lineMap.get(item.lineNumber);
      if (existing) existing.push(item);
      else lineMap.set(item.lineNumber, [item]);
      return item;
    });

    return {
      verseKey: v.verse_key,
      chapterId,
      verseNumber: v.verse_number,
      textUthmani: v.text_uthmani ?? words.map((w) => w.textUthmani).join(" "),
      words,
    };
  });

  const lines = Array.from(lineMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([lineNumber, words]) => ({ lineNumber, words }));

  return {
    pageNumber,
    mushafId: 1,
    verses,
    lines,
  };
}

export async function getVerseDetail(verseKey: string, requestedReciterId?: number) {
  const [chapterStr, verseStr] = verseKey.split(":");
  const chapterId = Number(chapterStr);
  const verseNumber = Number(verseStr);

  const [chaptersResult, recitersResult, translationIds] = await Promise.all([
    getOrderedChapters(),
    getReciters(),
    getTranslationIds(),
  ]);

  const chapter = chaptersResult.chapters.find((c) => c.id === chapterId);
  if (!chapter || verseNumber < 1 || verseNumber > chapter.versesCount) {
    throw new QuranApiError(`Invalid ayah reference: ${verseKey}`, 400, "INVALID_VERSE_KEY");
  }

  const activeReciterId = requestedReciterId ?? recitersResult.defaultReciterId;
  const activeReciter =
    recitersResult.reciters.find((r) => r.id === activeReciterId) ??
    recitersResult.reciters[0];

  const translationParamIds = [
    translationIds.englishId,
    translationIds.transliterationId,
  ].filter((id): id is number => id !== null);

  const verseQuery = new URLSearchParams({
    language: "en",
    words: "true",
    fields: "text_uthmani",
    word_fields: "text_uthmani,audio_url,location,position",
  });
  if (translationParamIds.length > 0) {
    verseQuery.set("translations", translationParamIds.join(","));
  }

  const [verseRes, chapterAudio] = await Promise.all([
    qfGet<{ verse?: QfVerse }>(`/verses/by_key/${encodeURIComponent(verseKey)}?${verseQuery.toString()}`),
    getChapterAudio(activeReciter.id, chapterId),
  ]);

  const verse = verseRes.verse;
  if (!verse) {
    throw new QuranApiError(`Ayah ${verseKey} not found.`, 404, "NOT_FOUND");
  }

  const words = (verse.words ?? []).map((w) => ({
    id: w.id,
    position: w.position,
    charType: w.char_type_name ?? "word",
    textUthmani: w.text_uthmani ?? w.text ?? "",
    audioUrl: resolveAudioUrl(w.audio_url),
    translation: w.translation?.text ? stripHtml(w.translation.text) : null,
    transliteration: w.transliteration?.text ? stripHtml(w.transliteration.text) : null,
  }));

  const rawTranslations = verse.translations ?? [];
  const engEntry =
    translationIds.englishId !== null
      ? rawTranslations.find((t) => t.resource_id === translationIds.englishId)
      : undefined;
  const translitEntry =
    translationIds.transliterationId !== null
      ? rawTranslations.find((t) => t.resource_id === translationIds.transliterationId)
      : undefined;

  // Fallback transliteration assembled from word-level transliterations if verse-level is absent
  const fallbackTranslit = words
    .filter((w) => w.charType === "word" && w.transliteration)
    .map((w) => w.transliteration)
    .join(" ");

  let recitation: {
    reciterId: number;
    reciterName: string;
    audioUrl: string;
    timestampFromMs: number;
    timestampToMs: number;
    segments: Array<{ wordPosition: number; startMs: number; endMs: number }>;
  } | null = null;

  if (chapterAudio?.audio_url && chapterAudio.timestamps) {
    const ts = chapterAudio.timestamps.find((t) => t.verse_key === verseKey);
    if (ts) {
      const segments = (ts.segments ?? [])
        .map((seg) => {
          // Handle both 3-tuple [wordPosition, startMs, endMs] and 4-tuple [idx, wordPosition, startMs, endMs]
          if (seg.length >= 4) {
            return {
              wordPosition: Math.round(seg[1]),
              startMs: Math.round(seg[2]),
              endMs: Math.round(seg[3]),
            };
          }
          if (seg.length === 3) {
            return {
              wordPosition: Math.round(seg[0]),
              startMs: Math.round(seg[1]),
              endMs: Math.round(seg[2]),
            };
          }
          return null;
        })
        .filter((s): s is { wordPosition: number; startMs: number; endMs: number } => s !== null);

      recitation = {
        reciterId: activeReciter.id,
        reciterName: activeReciter.name,
        audioUrl: chapterAudio.audio_url,
        timestampFromMs: Math.round(ts.timestamp_from),
        timestampToMs: Math.round(ts.timestamp_to),
        segments,
      };
    }
  }

  return {
    verseKey: verse.verse_key,
    chapterId,
    verseNumber: verse.verse_number,
    chapterNameSimple: chapter.nameSimple,
    chapterNameArabic: chapter.nameArabic,
    chapterVersesCount: chapter.versesCount,
    textUthmani: verse.text_uthmani ?? words.map((w) => w.textUthmani).join(" "),
    translationText: engEntry?.text ? stripHtml(engEntry.text) : null,
    translationName: translationIds.englishName,
    transliterationText: translitEntry?.text
      ? stripHtml(translitEntry.text)
      : fallbackTranslit || null,
    words,
    recitation,
  };
}
