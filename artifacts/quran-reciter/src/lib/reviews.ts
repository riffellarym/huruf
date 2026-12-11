// Teacher review links: client helpers and the learner's local list of reviews.

export type TeacherStatus = "correct" | "minor" | "wrong" | "missed";

export interface ReviewWord {
  position: number;
  word: string;
}

export interface TeacherWordNote {
  position: number;
  status: TeacherStatus;
  comment?: string;
  expectedLetter?: string;
  heardLetter?: string;
}

export interface TeacherReview {
  reviewerName: string | null;
  overall: string;
  words: TeacherWordNote[];
  reviewedAt: string;
}

export interface PublicReview {
  id: string;
  verseKey: string;
  textUthmani: string;
  words: ReviewWord[];
  aiResult: { words?: { position: number; status: string; mistakes?: { remark?: string; type?: string }[] }[] } | null;
  learnerNote: string | null;
  createdAt: string;
  expiresAt: string;
  audioExpired?: boolean;
  review: TeacherReview | null;
}

/** What the learner keeps on their device for each review they created. */
export interface MyReview {
  id: string;
  key: string;
  verseKey: string;
  createdAt: string;
  expiresAt: string;
}

const STORAGE_KEY = "huruf.myReviews";
const api = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;

export function loadMyReviews(): MyReview[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as MyReview[]) : [];
    const now = Date.now();
    return list.filter((r) => new Date(r.expiresAt).getTime() > now);
  } catch {
    return [];
  }
}

function saveMyReviews(list: MyReview[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

export function rememberReview(r: MyReview): void {
  saveMyReviews([r, ...loadMyReviews().filter((x) => x.id !== r.id)]);
}

export function forgetReview(id: string): void {
  saveMyReviews(loadMyReviews().filter((x) => x.id !== id));
}

export function reviewLinks(id: string, key: string): { learner: string; teacher: string } {
  const base = `${window.location.origin}${import.meta.env.BASE_URL}review/${id}`;
  return { learner: base, teacher: `${base}?k=${encodeURIComponent(key)}` };
}

/** Split Uthmani text into spoken words (skips standalone pause signs). */
export function wordsFromText(text: string): ReviewWord[] {
  return text
    .split(/\s+/)
    .filter((t) => t && /[ء-يٱ-ۓ]/.test(t))
    .map((word, i) => ({ position: i + 1, word }));
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error ?? fallback;
}

export async function reviewsEnabled(): Promise<boolean> {
  try {
    const res = await fetch(api("reviews/enabled"));
    if (!res.ok) return false;
    return Boolean(((await res.json()) as { enabled?: boolean }).enabled);
  } catch {
    return false;
  }
}

export async function createReview(input: {
  verseKey: string;
  textUthmani: string;
  words: ReviewWord[];
  audioBase64: string;
  aiResult: unknown;
  learnerNote: string;
  /** signed in: "teacher:<id>" or "any" sends it to a teacher's inbox */
  sendTo?: string;
}): Promise<MyReview> {
  const res = await fetch(api("reviews"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not create the review link."));
  const data = (await res.json()) as { id: string; key: string; expiresAt: string };
  const mine: MyReview = {
    id: data.id,
    key: data.key,
    verseKey: input.verseKey,
    createdAt: new Date().toISOString(),
    expiresAt: data.expiresAt,
  };
  rememberReview(mine);
  return mine;
}

export async function fetchReview(id: string): Promise<PublicReview> {
  const res = await fetch(api(`reviews/${encodeURIComponent(id)}`));
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load the review."));
  return (await res.json()) as PublicReview;
}

export function reviewAudioUrl(id: string): string {
  return api(`reviews/${encodeURIComponent(id)}/audio`);
}

export async function submitTeacherReview(
  id: string,
  body: { key: string; reviewerName: string; overall: string; words: TeacherWordNote[] },
): Promise<void> {
  const res = await fetch(api(`reviews/${encodeURIComponent(id)}/review`), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not save the corrections."));
}

export const STATUS_LABEL: Record<TeacherStatus, string> = {
  correct: "Correct",
  minor: "Tajweed",
  wrong: "Wrong",
  missed: "Missed",
};
