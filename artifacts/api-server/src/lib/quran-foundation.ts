import { logger } from "./logger";
import { ALL_CHAPTERS_META } from "./quran-chapters-index";

const AUTH_BASE_URL = "https://prelive-oauth2.quran.foundation";
const CONTENT_API_BASE_URL = "https://apis-prelive.quran.foundation/content/api/v4";
const PROD_AUTH_BASE_URL = "https://oauth2.quran.foundation";
const PROD_CONTENT_API_BASE_URL = "https://apis.quran.foundation/content/api/v4";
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
let prodTokenCache: TokenCache | null = null;
let inflightProdTokenPromise: Promise<string> | null = null;

function getProdCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env["QF_PROD_ID_SECRET"];
  const clientSecret = process.env["QF_PROD_CLIENT_SECRET"];
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

async function getProdAccessToken(forceRefresh = false): Promise<string | null> {
  const creds = getProdCredentials();
  if (!creds) return null;
  if (!forceRefresh && prodTokenCache && Date.now() < prodTokenCache.expiresAtMs) {
    return prodTokenCache.accessToken;
  }
  if (!inflightProdTokenPromise) {
    inflightProdTokenPromise = (async () => {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
      const res = await fetch(`${PROD_AUTH_BASE_URL}/oauth2/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "HURUF-Server/1.0",
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          scope: GRANULAR_SCOPES,
        }).toString(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
      };
      if (!res.ok || !data.access_token) {
        throw new QuranApiError("Unable to authenticate with Quran Foundation production API.", 502, "AUTH_FAILED");
      }
      const expiresInSec = typeof data.expires_in === "number" ? data.expires_in : 3600;
      prodTokenCache = {
        accessToken: data.access_token,
        expiresAtMs: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
      };
      return prodTokenCache.accessToken;
    })().finally(() => {
      inflightProdTokenPromise = null;
    });
  }
  return inflightProdTokenPromise;
}

async function qfProdGet<T>(pathWithQuery: string, retryOn401 = true): Promise<T> {
  const creds = getProdCredentials();
  if (!creds) {
    return qfGet<T>(pathWithQuery, retryOn401);
  }
  const token = await getProdAccessToken(false);
  if (!token) {
    return qfGet<T>(pathWithQuery, retryOn401);
  }

  const res = await fetch(`${PROD_CONTENT_API_BASE_URL}${pathWithQuery}`, {
    headers: {
      "x-auth-token": token,
      "x-client-id": creds.clientId,
      "User-Agent": "HURUF-Server/1.0",
      Accept: "application/json",
    },
  });

  if (res.status === 401 && retryOn401) {
    prodTokenCache = null;
    await getProdAccessToken(true);
    return qfProdGet<T>(pathWithQuery, false);
  }

  if (res.status === 404) {
    throw new QuranApiError("Requested Quran content was not found.", 404, "NOT_FOUND");
  }

  if (!res.ok) {
    throw new QuranApiError(`Quran Foundation API returned status ${res.status}`, 502, "UPSTREAM_ERROR");
  }

  return (await res.json()) as T;
}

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

  const data = await qfProdGet<{ chapters?: QfChapter[] }>("/chapters?language=en");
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

  const data = await qfProdGet<{ recitations?: QfRecitation[] }>(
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

  const data = await qfProdGet<{ translations?: QfTranslationResource[] }>(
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
    const data = await qfProdGet<{ audio_file?: ChapterAudioFile }>(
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

/**
 * A word's word-by-word recording. The files are numbered by word position (wbw/SSS_AAA_WWW.mp3), but in
 * ayat with pause marks (ۚ ۖ…) the API's audio_url counts the marks too and points to a later word, or to a
 * file that doesn't exist (36:19: بَلْ, word 6, was given 008, قَوْمٌ). Build it from the position instead.
 */
function wordAudioUrl(verseKey: string, position: number, charType: string, apiUrl: string | null | undefined): string | null {
  const [s, a] = verseKey.split(":").map(Number);
  if (charType !== "word" || !s || !a || !position) return resolveAudioUrl(apiUrl);
  const pad = (n: number) => String(n).padStart(3, "0");
  return new URL(`wbw/${pad(s)}_${pad(a)}_${pad(position)}.mp3`, AUDIO_CDN_BASE).toString();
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
  /** King Fahd Complex (KFGQPC) Hafs spelling, for the KFGQPC font. */
  text_qpc_hafs?: string;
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
  text_uthmani_tajweed?: string;
  words?: QfWord[];
  translations?: Array<{ resource_id: number; text: string }>;
}

export type DrillRule =
  | "qalqalah_end"
  | "qalqalah_middle"
  | "ghunnah"
  | "madd"
  | "tafkhim_tarqiq"
  | "noon_sakinah"
  | "meem_sakinah"
  | "lam_shamsiyyah"
  | "makharij"
  | "heavy_light";

export interface DrillConfig {
  id: string;
  rule: DrillRule;
  title_en: string;
  explanation_en: string;
  surah: number;
  surah_name_en: string;
  ayah_start: number;
  ayah_end: number;
  source: string;
  reviewed: boolean;
  /** Lesson this drill practises (id in data/lessons.json). */
  lesson?: string;
  /** Quran Foundation tajweed classes to mark as targets (overrides the rule's default). */
  target_classes?: string[];
  /** Letters to mark as targets (space separated), for rules the tajweed markup doesn't tag. */
  target_letters?: string;
  /** Mistake types that count against the targets. */
  score?: string[];
}

export interface TajweedSegment {
  text: string;
  tajweedClass: string | null;
  isTarget: boolean;
}

export interface DrillWordItem {
  id: number;
  position: number;
  charType: string;
  textUthmani: string;
  /** Mushaf (KFGQPC) spelling for display; segments spell this text. */
  textMushaf: string;
  audioUrl: string | null;
  translation: string | null;
  transliteration: string | null;
  segments: TajweedSegment[];
  targetMarkCount: number;
}

export interface DrillVerseItem {
  verseKey: string;
  verseNumber: number;
  textUthmani: string;
  words: DrillWordItem[];
  targetMarkCount: number;
}

export interface DrillDetailResponse {
  drill: DrillConfig;
  verses: DrillVerseItem[];
  totalTargetMarks: number;
  recitation: {
    reciterId: number;
    reciterName: string;
    audioUrl: string;
    timestampFromMs: number;
    timestampToMs: number;
  } | null;
}

function isTargetTajweedClass(drill: DrillConfig, cls: string | null): boolean {
  if (!cls) return false;
  if (drill.target_classes) return drill.target_classes.includes(cls);
  if (drill.target_letters) return false;
  const rule = drill.rule;
  if (rule === "qalqalah_end" || rule === "qalqalah_middle") {
    return cls === "qalaqah";
  }
  if (rule === "ghunnah") {
    return (
      cls === "ghunnah" ||
      cls === "idgham_ghunnah" ||
      cls === "ikhafa" ||
      cls === "ikhafa_shafawi" ||
      cls === "iqlab"
    );
  }
  if (rule === "madd") {
    return cls.startsWith("madda_");
  }
  if (rule === "tafkhim_tarqiq") {
    return cls === "tafkheem";
  }
  return false;
}

export interface TajweedPart {
  text: string;
  /** Quran Foundation tajweed class (e.g. "madda_necessary", "qalaqah"), or null for plain text. */
  rule: string | null;
}

/**
 * Parse Quran Foundation's `text_uthmani_tajweed` HTML string into per-word
 * parts, strictly preserving the API's `<tajweed class=...>` tags without
 * inferring any rules ourselves.
 */
export function parseTajweedSegments(html: string): TajweedPart[][] {
  // Remove end-of-ayah <span class=end>...</span> markers before splitting into spoken words
  const cleaned = html.replace(/<span\s+class=["']?end["']?[^>]*>[\s\S]*?<\/span>/gi, "").trim();

  const words: TajweedPart[][] = [[]];
  const tokenRegex = /<tajweed\s+class=["']?([a-zA-Z0-9_-]+)["']?[^>]*>([\s\S]*?)<\/tajweed>|([^<]+)/gi;
  let match: RegExpExecArray | null;

  const pushText = (text: string, rule: string | null) => {
    const parts = text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        if (words[words.length - 1].length > 0) {
          words.push([]);
        }
      } else {
        words[words.length - 1].push({ text: part, rule });
      }
    }
  };

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    if (match[1] !== undefined && match[2] !== undefined) {
      pushText(match[2], match[1]);
    } else if (match[3] !== undefined) {
      pushText(match[3], null);
    }
  }

  return words.filter((w) => w.length > 0);
}

function parseTajweedWords(html: string, drill: DrillConfig): TajweedSegment[][] {
  return parseTajweedSegments(html).map((word) =>
    markTargetLetters(
      // The target (highlight) covers the whole tagged span; the colour only the merged sound.
      reachBackToTanweenLetter(
        word.flatMap((p) => refineTajweedPart(p).map((q) => ({ ...q, isTarget: isTargetTajweedClass(drill, p.rule) }))),
      ).map((q) => ({ text: q.text, tajweedClass: q.rule, isTarget: q.isTarget })),
      drill.target_letters,
    ),
  );
}

// ---- Colouring only the sound a rule changes ----
// Quran Foundation's tags for noon/meem rules cover the whole stretch where the rule
// happens, e.g. "تًا ل" for idgham without ghunnah in أَشْتَاتًا لِّيُرَوْا. Coloured as
// is, the ت and the ل (both pronounced) would turn grey. Printed tajweed mushafs colour
// only the merged or hidden sound: the tanween or the noon/meem sakinah (and, for
// idgham with ghunnah, the letter the ghunnah is held on).

const TANWEEN = /[\u064B-\u064D\u08F0-\u08F2\u06E2\u06ED]/;
const VOWEL = /[\u064E-\u0651\u0670]/;
const NOON_RULES = new Set(["idgham_wo_ghunnah", "idgham_ghunnah", "ikhafa", "iqlab"]);
const MEEM_RULES = new Set(["idgham_shafawi", "ikhafa_shafawi"]);
const LETTER_RULES = new Set(["idgham_mutajanisayn", "idgham_mutaqaribayn"]);

function clusters(text: string): string[] {
  const out: string[] = [];
  for (const ch of text) {
    if (out.length && (COMBINING.test(ch) || /[\u08F0-\u08F2]/.test(ch))) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/**
 * A tag can start at the tanween itself (نَجِي<ikhafa>ًّا ق), leaving its letter outside.
 * Browsers paint a mark in its letter's colour, so for the coloured (non-grey) rules
 * the letter before the tanween takes the rule too.
 */
export function reachBackToTanweenLetter<T extends TajweedPart>(parts: T[]): T[] {
  const out = parts.map((p) => ({ ...p }));
  for (let k = 1; k < out.length; k++) {
    const p = out[k]!;
    const prev = out[k - 1]!;
    if (!p.rule || p.rule === "idgham_wo_ghunnah" || prev.rule || !/^[\u064B-\u064D\u08F0-\u08F2]/.test(p.text)) continue;
    const cs = clusters(prev.text);
    const last = cs.pop();
    if (!last || !/\p{L}/u.test(last)) continue;
    prev.text = cs.join("");
    p.text = last + p.text;
  }
  return out.filter((p) => p.text);
}

/** Split a tagged part so only the letters/marks the rule changes keep its class. */
export function refineTajweedPart(part: TajweedPart): TajweedPart[] {
  const rule = part.rule;
  if (!rule || !(NOON_RULES.has(rule) || MEEM_RULES.has(rule) || LETTER_RULES.has(rule))) return [part];
  const out: TajweedPart[] = [];
  const push = (text: string, r: string | null) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.rule === r) last.text += text;
    else out.push({ text, rule: r });
  };
  let prevTanweenFath = false;
  for (const c of clusters(part.text)) {
    const chars = [...c];
    // A tag can start on the previous letter's vowel (e.g. م<iqlab>ِنۢ ب): then the
    // cluster has no letter of its own.
    const base = /\p{L}/u.test(chars[0]!) ? chars[0]! : null;
    const marks = base ? chars.slice(1) : chars;
    // Before iqlab/ikhfa a tanween may be written as a vowel plus a small meem (طُۢ).
    const smallMeem = marks.some((m) => m === "\u06E2" || m === "\u06ED");
    const hasTanween = smallMeem || marks.some((m) => /[\u064B-\u064D\u08F0-\u08F2]/.test(m));
    const hasVowel = marks.some((m) => VOWEL.test(m));
    const sakin = base !== null && !hasTanween && !hasVowel;
    if (!base) {
      for (const m of marks) push(m, NOON_RULES.has(rule) && /[\u064B-\u064D\u08F0-\u08F2]/.test(m) ? rule : null);
    } else if (NOON_RULES.has(rule)) {
      if (base === "\u0646" && !hasVowel && !marks.some((m) => /[\u064B-\u064D\u08F0-\u08F2]/.test(m)))
        push(c, rule); // noon sakinah (with its small meem in iqlab)
      else if (hasTanween) {
        if (rule === "idgham_wo_ghunnah") {
          // Grey means "not pronounced", and the letter carrying the tanween is pronounced:
          // only the tanween mark is grey. (Chrome paints a mark in its letter's colour, so
          // there the silent alif after it is what shows grey.)
          push(base, null);
          for (const m of marks) push(m, TANWEEN.test(m) ? rule : null);
        } else push(c, rule); // ghunnah/ikhfa/iqlab: the letter with its tanween, as a mark can't be coloured alone
      } else if (prevTanweenFath && (base === "\u0627" || base === "\u0649") && !hasVowel)
        push(c, rule === "idgham_wo_ghunnah" ? rule : null); // alif after tanween: silent when joined
      else if (rule === "idgham_ghunnah" && "\u064A\u0646\u0645\u0648".includes(base))
        push(c, rule); // the letter the ghunnah is held on
      else push(c, null);
    } else if (MEEM_RULES.has(rule)) {
      if (base === "\u0645" && (sakin || rule === "idgham_shafawi")) push(c, rule);
      else push(c, null);
    } else {
      push(c, sakin ? rule : null); // the first, unvoweled letter merges into the next
    }
    prevTanweenFath = marks.includes("\u064B") || marks.includes("\u08F0");
  }
  return out;
}

const COMBINING = /[\u064B-\u065F\u0670\u06D6-\u06ED]/;

/** Split segments so each target letter (with its vowel marks) is its own target segment. */
export function markTargetLetters(segments: TajweedSegment[], letters: string | undefined): TajweedSegment[] {
  if (!letters) return segments;
  const set = new Set(letters.split(/\s+/).filter(Boolean));
  const out: TajweedSegment[] = [];
  for (const seg of segments) {
    let buf = "";
    let bufTarget = false;
    const flush = () => {
      if (buf) out.push({ text: buf, tajweedClass: seg.tajweedClass, isTarget: seg.isTarget || bufTarget });
      buf = "";
    };
    for (const ch of seg.text) {
      if (COMBINING.test(ch)) {
        buf += ch; // marks stay with their letter
        continue;
      }
      const isTarget = set.has(ch);
      if (isTarget || bufTarget) flush();
      buf += ch;
      bufTarget = isTarget;
    }
    flush();
  }
  return out;
}

const IS_LETTER = /\p{L}/u;

/**
 * Copy tajweed colours from Quran Foundation's tajweed text onto the word's
 * own text. The two texts sometimes encode the same marks differently
 * (e.g. tanween before iqlab, the small iqlab meem, tatweel), so letters are
 * aligned (longest common subsequence) rather than compared exactly. The
 * displayed letters always come from the word text; only colours move.
 * Returns null when the two texts don't line up closely enough to be safe.
 */
export function alignTajweedToWord(wordText: string, parts: TajweedPart[]): TajweedPart[] | null {
  if (!parts.some((p) => p.rule)) return null;
  const out = alignLabels(wordText, parts.map((p) => ({ text: p.text, label: p.rule })));
  return out && out.some((p) => p.label) ? out.map((p) => ({ text: p.text, rule: p.label })) : null;
}

/** Re-spell drill segments (colour + target flag) in another text of the same word. */
export function alignSegmentsToWord(wordText: string, segments: TajweedSegment[]): TajweedSegment[] | null {
  const out = alignLabels(
    wordText,
    segments.map((s) => ({ text: s.text, label: `${s.isTarget ? 1 : 0}|${s.tajweedClass ?? ""}` })),
  );
  return out
    ? out.map((p) => {
        const [flag, cls] = (p.label ?? "0|").split("|");
        return { text: p.text, isTarget: flag === "1", tajweedClass: cls || null };
      })
    : null;
}

/**
 * The word as printed in the King Fahd Complex mushaf: Quran Foundation's text_qpc_hafs,
 * which the KFGQPC Hafs font is made for. If it is missing, the Uthmani text is
 * adjusted so that font can show it (it has no place for some Tanzil-style marks).
 */
export function mushafText(qpc: string | undefined | null, uthmani: string): string {
  const q = qpc?.trim();
  if (q) return q;
  return uthmani
    .replace(/\u0652/g, "\u06E1") // sukun: KFGQPC's jazm shape
    .replace(/\u06DF/g, "\u0652") // silent letter: KFGQPC's round zero
    .replace(/\u06EB/g, "\u06EC")
    .replace(/\u06E3/g, "\u06DC")
    .replace(/\u0640(?=\u0670)/g, "");
}

/**
 * Copy labels (tajweed classes) from one spelling of a word onto another, letter by letter.
 * Returns null when the two texts don't line up closely enough to be safe.
 */
function alignLabels(
  wordText: string,
  parts: Array<{ text: string; label: string | null }>,
): Array<{ text: string; label: string | null }> | null {
  const w = [...wordText];
  const t: Array<{ ch: string; rule: string | null }> = [];
  for (const p of parts) for (const ch of p.text) t.push({ ch, rule: p.label });
  if (w.length === 0 || t.length === 0) return null;

  // LCS table
  const n = w.length;
  const m = t.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let a = n - 1; a >= 0; a--) {
    for (let b = m - 1; b >= 0; b--) {
      dp[a][b] = w[a] === t[b].ch ? dp[a + 1][b + 1] + 1 : Math.max(dp[a + 1][b], dp[a][b + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  for (let a = 0, b = 0; a < n && b < m; ) {
    if (w[a] === t[b].ch) {
      pairs.push([a, b]);
      a++;
      b++;
    } else if (dp[a + 1][b] >= dp[a][b + 1]) a++;
    else b++;
  }

  // Safety: at most one unmatched letter on either side (marks may differ freely).
  const matchedW = new Set(pairs.map(([a]) => a));
  const matchedT = new Set(pairs.map(([, b]) => b));
  const unmatchedLetters = (chars: string[], matched: Set<number>) =>
    chars.filter((c, k) => !matched.has(k) && c !== "\u0640" && IS_LETTER.test(c)).length;
  if (unmatchedLetters(w, matchedW) > 1 || unmatchedLetters(t.map((c) => c.ch), matchedT) > 1) {
    return null;
  }

  // Assign a rule to every character of the word text.
  const rules: Array<string | null> = new Array(n).fill(null);
  const anchors: Array<[number, number]> = [[-1, -1], ...pairs, [n, m]];
  for (let k = 0; k < anchors.length - 1; k++) {
    const [a0, b0] = anchors[k];
    const [a1, b1] = anchors[k + 1];
    if (a1 < n) rules[a1] = t[b1].rule;
    const gapW = a1 - a0 - 1;
    const gapT = b1 - b0 - 1;
    for (let g = 0; g < gapW; g++) {
      const idx = a0 + 1 + g;
      if (gapT > 0) rules[idx] = t[b0 + 1 + Math.min(g, gapT - 1)].rule;
      else rules[idx] = idx > 0 ? rules[idx - 1] : null;
    }
  }

  const out: Array<{ text: string; label: string | null }> = [];
  w.forEach((ch, k) => {
    const last = out[out.length - 1];
    if (last && last.label === rules[k]) last.text += ch;
    else out.push({ text: ch, label: rules[k] });
  });
  return out;
}

/**
 * Pair each spoken word (char_type "word", in order) with its tajweed parts,
 * re-spelled in the word's own letters (see alignTajweedToWord).
 */
export function tajweedPartsForWords(
  html: string | undefined,
  words: Array<{ charType: string; textUthmani: string; textMushaf?: string }>,
): Array<TajweedPart[] | null> {
  if (!html) return words.map(() => null);
  const parsed = parseTajweedSegments(html);
  let spokenIdx = 0;
  return words.map((w) => {
    if (w.charType !== "word") return null;
    const raw = parsed[spokenIdx];
    spokenIdx += 1;
    if (!raw) return null;
    const parts = reachBackToTanweenLetter(raw.flatMap(refineTajweedPart));
    if (!w.textMushaf) return alignTajweedToWord(w.textUthmani, parts);
    return alignTajweedToWord(w.textMushaf, parts) ?? alignTajweedToWord(mushafText(null, w.textUthmani), parts);
  });
}

export interface HizbBoundary {
  hizb: number;
  juz: number;
  startPage: number;
  endPage: number;
}

export interface MushafBoundariesResult {
  mushafId: number;
  totalPages: number;
  totalHizbs: number;
  hizbs: HizbBoundary[];
}

let mushafBoundariesCache: CachedValue<MushafBoundariesResult> | null = null;

interface QfHizbVerse {
  hizb_number: number;
  juz_number: number;
  page_number: number;
}

/**
 * Fetch authentic Madani Mushaf (mushaf=1) hizb and juz' page boundaries
 * directly from the Quran Foundation API (cached in memory for 24h).
 */
export async function getMushafBoundaries(): Promise<MushafBoundariesResult> {
  if (mushafBoundariesCache && Date.now() < mushafBoundariesCache.expiresAtMs) {
    return mushafBoundariesCache.value;
  }

  const rawStarts: Array<{ hizb: number; juz: number; startPage: number }> = [];
  const batchSize = 10;

  for (let start = 1; start <= 60; start += batchSize) {
    const nums = Array.from(
      { length: Math.min(batchSize, 61 - start) },
      (_, idx) => start + idx,
    );
    const batch = await Promise.all(
      nums.map(async (h) => {
        const res = await qfProdGet<{ verses?: QfHizbVerse[] }>(
          `/verses/by_hizb/${h}?mushaf=1&per_page=1`,
        );
        const first = res.verses?.[0];
        if (!first) {
          throw new QuranApiError(
            `Could not resolve Mushaf boundary for hizb ${h}.`,
            502,
            "UPSTREAM_ERROR",
          );
        }
        return {
          hizb: h,
          juz: first.juz_number,
          startPage: first.page_number,
        };
      }),
    );
    rawStarts.push(...batch);
  }

  rawStarts.sort((a, b) => a.hizb - b.hizb);

  const hizbs: HizbBoundary[] = rawStarts.map((item, idx) => {
    const next = rawStarts[idx + 1];
    const endPage = next ? Math.max(item.startPage, next.startPage - 1) : 604;
    return {
      hizb: item.hizb,
      juz: item.juz,
      startPage: item.startPage,
      endPage,
    };
  });

  const result: MushafBoundariesResult = {
    mushafId: 1,
    totalPages: 604,
    totalHizbs: 60,
    hizbs,
  };

  mushafBoundariesCache = {
    value: result,
    expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
  };
  return result;
}

export async function getDrillDetail(drill: DrillConfig): Promise<DrillDetailResponse> {
  const recitersResult = await getReciters();
  const husary =
    recitersResult.reciters.find((r) => r.id === recitersResult.defaultReciterId) ??
    recitersResult.reciters[0];

  const query = new URLSearchParams({
    language: "en",
    words: "true",
    fields: "text_uthmani,text_uthmani_tajweed",
    word_fields: "text_uthmani,text_qpc_hafs,audio_url,position,char_type_name",
    per_page: "50",
  });

  const firstPage = Math.floor((drill.ayah_start - 1) / 50) + 1;
  const lastPage = Math.floor((drill.ayah_end - 1) / 50) + 1;
  const pages = Array.from({ length: lastPage - firstPage + 1 }, (_, i) => firstPage + i);
  const [versesRes, audioRes] = await Promise.all([
    Promise.all(
      pages.map((page) =>
        qfProdGet<{ verses?: QfVerse[] }>(`/verses/by_chapter/${drill.surah}?${query.toString()}&page=${page}`),
      ),
    ).then((rs) => ({ verses: rs.flatMap((r) => r.verses ?? []) })),
    qfProdGet<{ audio_file?: ChapterAudioFile }>(
      `/chapter_recitations/${husary.id}/${drill.surah}?segments=true`,
    ).catch(() => ({ audio_file: undefined })),
  ]);

  const filtered = (versesRes.verses ?? []).filter(
    (v) => v.verse_number >= drill.ayah_start && v.verse_number <= drill.ayah_end,
  );

  if (filtered.length === 0) {
    throw new QuranApiError(
      `Ayat ${drill.surah}:${drill.ayah_start}-${drill.ayah_end} could not be loaded.`,
      404,
      "NOT_FOUND",
    );
  }

  let totalTargetMarks = 0;

  const verses: DrillVerseItem[] = filtered.map((v) => {
    const tajweedWordSegs = v.text_uthmani_tajweed
      ? parseTajweedWords(v.text_uthmani_tajweed, drill)
      : [];

    let spokenIdx = 0;
    let verseTargetMarks = 0;

    const words: DrillWordItem[] = (v.words ?? []).map((w) => {
      const charType = w.char_type_name ?? "word";
      let segments: TajweedSegment[] = [];
      let targetMarkCount = 0;

      const uthmani = w.text_uthmani ?? w.text ?? "";
      const mushaf = mushafText(w.text_qpc_hafs, uthmani);
      if (charType === "word") {
        segments =
          tajweedWordSegs[spokenIdx] ??
          markTargetLetters([{ text: uthmani, tajweedClass: null, isTarget: false }], drill.target_letters);
        spokenIdx += 1;
        // one target per highlighted stretch (a stretch may be split into pieces by colour)
        targetMarkCount = segments.filter((s, k) => s.isTarget && !segments[k - 1]?.isTarget).length;
        verseTargetMarks += targetMarkCount;
        // Show the mushaf spelling; keep the Uthmani segments if the letters don't line up.
        segments =
          alignSegmentsToWord(mushaf, segments) ?? alignSegmentsToWord(mushafText(null, uthmani), segments) ?? segments;
      }

      return {
        id: w.id,
        position: w.position,
        charType,
        textUthmani: uthmani,
        textMushaf: segments.length ? segments.map((x) => x.text).join("") : mushaf,
        audioUrl: wordAudioUrl(v.verse_key, w.position, charType, w.audio_url),
        translation: w.translation?.text ? stripHtml(w.translation.text) : null,
        transliteration: w.transliteration?.text ? stripHtml(w.transliteration.text) : null,
        segments,
        targetMarkCount,
      };
    });

    totalTargetMarks += verseTargetMarks;

    return {
      verseKey: v.verse_key,
      verseNumber: v.verse_number,
      textUthmani: v.text_uthmani ?? words.filter((w) => w.charType === "word").map((w) => w.textUthmani).join(" "),
      words,
      targetMarkCount: verseTargetMarks,
    };
  });

  // Resolve Husary audio range covering ayah_start..ayah_end
  let recitation: DrillDetailResponse["recitation"] = null;
  const audioFile = audioRes.audio_file;
  if (audioFile?.audio_url && audioFile.timestamps) {
    const startKey = `${drill.surah}:${drill.ayah_start}`;
    const endKey = `${drill.surah}:${drill.ayah_end}`;
    const tsStart = audioFile.timestamps.find((t) => t.verse_key === startKey);
    const tsEnd = audioFile.timestamps.find((t) => t.verse_key === endKey);
    if (tsStart && tsEnd) {
      recitation = {
        reciterId: husary.id,
        reciterName: husary.name,
        audioUrl: audioFile.audio_url,
        timestampFromMs: Math.round(tsStart.timestamp_from),
        timestampToMs: Math.round(tsEnd.timestamp_to),
      };
    }
  }

  return {
    drill,
    verses,
    totalTargetMarks,
    recitation,
  };
}

export interface PageWordItem {
  id: number;
  verseKey: string;
  verseNumber: number;
  position: number;
  charType: string;
  textUthmani: string;
  /** Mushaf (KFGQPC) spelling for display. */
  textMushaf: string;
  lineNumber: number;
  tajweed?: TajweedPart[];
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
    word_fields: "text_uthmani,text_qpc_hafs,line_number,location,position,char_type_name",
    fields: "text_uthmani,text_uthmani_tajweed",
    per_page: "50",
  });

  const data = await qfProdGet<{ verses?: QfVerse[] }>(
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
        textMushaf: mushafText(w.text_qpc_hafs, w.text_uthmani ?? w.text ?? ""),
        lineNumber: typeof w.line_number === "number" ? w.line_number : 1,
      };
      return item;
    });
    const pageTajweed = tajweedPartsForWords(v.text_uthmani_tajweed, words);
    words.forEach((item, i) => {
      const parts = pageTajweed[i];
      if (parts) item.tajweed = parts;
      const existing = lineMap.get(item.lineNumber);
      if (existing) existing.push(item);
      else lineMap.set(item.lineNumber, [item]);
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
    fields: "text_uthmani,text_uthmani_tajweed",
    word_fields: "text_uthmani,text_qpc_hafs,audio_url,location,position",
  });
  if (translationParamIds.length > 0) {
    verseQuery.set("translations", translationParamIds.join(","));
  }

  const [verseRes, chapterAudio] = await Promise.all([
    qfProdGet<{ verse?: QfVerse }>(`/verses/by_key/${encodeURIComponent(verseKey)}?${verseQuery.toString()}`),
    getChapterAudio(activeReciter.id, chapterId),
  ]);

  const verse = verseRes.verse;
  if (!verse) {
    throw new QuranApiError(`Ayah ${verseKey} not found.`, 404, "NOT_FOUND");
  }

  const baseWords = (verse.words ?? []).map((w) => ({
    id: w.id,
    position: w.position,
    charType: w.char_type_name ?? "word",
    textUthmani: w.text_uthmani ?? w.text ?? "",
    textMushaf: mushafText(w.text_qpc_hafs, w.text_uthmani ?? w.text ?? ""),
    audioUrl: wordAudioUrl(verseKey, w.position, w.char_type_name ?? "word", w.audio_url),
    translation: w.translation?.text ? stripHtml(w.translation.text) : null,
    transliteration: w.transliteration?.text ? stripHtml(w.transliteration.text) : null,
  }));
  const verseTajweed = tajweedPartsForWords(verse.text_uthmani_tajweed, baseWords);
  const words = baseWords.map((w, i) => {
    const parts = verseTajweed[i];
    return parts ? { ...w, tajweed: parts } : w;
  });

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

// ---------- Tafsir ----------
// Ibn Kathir (abridged, English) and al-Muyassar (Arabic, short and simple).
export const TAFSIRS = {
  en: { id: 169, name: "Tafsir Ibn Kathir (abridged)" },
  ar: { id: 16, name: "التفسير الميسر" },
} as const;

export interface TafsirResult {
  verseKey: string;
  lang: "en" | "ar";
  name: string;
  blocks: Array<{ heading: boolean; text: string }>;
}

const tafsirCache = new Map<string, { at: number; value: TafsirResult }>();
let tafsirToken: { token: string; until: number } | null = null;

async function tafsirAccessToken(): Promise<string | null> {
  const creds = getProdCredentials();
  if (!creds) return null;
  if (tafsirToken && Date.now() < tafsirToken.until) return tafsirToken.token;
  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
  // the tafsir scope may or may not be granted to this client: try it, then the broad one
  for (const scope of ["content.tafsirs.read", "content"]) {
    const res = await fetch(`${PROD_AUTH_BASE_URL}/oauth2/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "HURUF-Server/1.0" },
      body: new URLSearchParams({ grant_type: "client_credentials", scope }).toString(),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (res?.ok && data.access_token) {
      tafsirToken = { token: data.access_token, until: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 60) * 1000 };
      return tafsirToken.token;
    }
  }
  return null;
}

/** Tafsir HTML to plain blocks (headings and paragraphs), so nothing from it runs as markup. */
function tafsirBlocks(html: string): Array<{ heading: boolean; text: string }> {
  const decode = (s: string) =>
    s
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
      .replace(/&ldquo;|&rdquo;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)));
  const out: Array<{ heading: boolean; text: string }> = [];
  const parts = html.split(/(<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>)|<\/p>|<br\s*\/?>|<\/div>/i);
  for (const part of parts) {
    if (!part) continue;
    const heading = /^<h[1-6]/i.test(part);
    const text = decode(part.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (text) out.push({ heading, text });
  }
  return out;
}

export async function getTafsir(verseKey: string, lang: "en" | "ar"): Promise<TafsirResult> {
  const cacheKey = `${lang}:${verseKey}`;
  const hit = tafsirCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.value;
  const t = TAFSIRS[lang];
  const path = `/tafsirs/${t.id}/by_ayah/${encodeURIComponent(verseKey)}`;
  let text: string | null = null;

  const token = await tafsirAccessToken().catch(() => null);
  const creds = getProdCredentials();
  if (token && creds) {
    const res = await fetch(`${PROD_CONTENT_API_BASE_URL}${path}`, {
      headers: { "x-auth-token": token, "x-client-id": creds.clientId, "User-Agent": "HURUF-Server/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (res?.ok) text = ((await res.json()) as { tafsir?: { text?: string } }).tafsir?.text ?? null;
    else logger.warn({ status: res?.status, path }, "Quran Foundation tafsir unavailable; trying the public Quran.com API");
  }
  if (text === null) {
    const res = await fetch(`https://api.quran.com/api/v4${path}`, {
      headers: { "User-Agent": "HURUF-Server/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!res?.ok) throw new QuranApiError("Tafsir isn't available right now.", 502, "UPSTREAM_ERROR");
    text = ((await res.json()) as { tafsir?: { text?: string } }).tafsir?.text ?? "";
  }
  const value: TafsirResult = { verseKey, lang, name: t.name, blocks: tafsirBlocks(text ?? "") };
  tafsirCache.set(cacheKey, { at: Date.now(), value });
  if (tafsirCache.size > 2000) tafsirCache.delete(tafsirCache.keys().next().value!);
  return value;
}
