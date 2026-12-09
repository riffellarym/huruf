// Reporting wrong AI remarks, and the admin view of those reports.

export type FeedbackReason = "rule_not_applicable" | "recited_correctly" | "wrong_letter_or_word" | "other";
export type ReportStatus = "new" | "confirmed" | "rejected";

export const REASON_LABEL: Record<FeedbackReason, string> = {
  rule_not_applicable: "This rule doesn't apply here",
  recited_correctly: "I recited it correctly",
  wrong_letter_or_word: "It points at the wrong letter or word",
  other: "Something else",
};

export interface FeedbackReport {
  id: number;
  createdAt: string;
  verseKey: string;
  wordPosition: number;
  word: string;
  mistakeType: string;
  remark: string;
  reason: FeedbackReason;
  comment: string | null;
  status: ReportStatus;
}

const api = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error ?? fallback;
}

let enabledPromise: Promise<boolean> | null = null;
export function feedbackEnabled(): Promise<boolean> {
  enabledPromise ??= fetch(api("ai-feedback/enabled"))
    .then((r) => (r.ok ? r.json() : { enabled: false }))
    .then((d: { enabled?: boolean }) => Boolean(d.enabled))
    .catch(() => false);
  return enabledPromise;
}

export async function reportAiFeedback(input: {
  verseKey: string;
  wordPosition: number;
  word: string;
  mistakeType: string;
  remark: string;
  reason: FeedbackReason;
  comment: string;
}): Promise<void> {
  const res = await fetch(api("ai-feedback"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not send your report."));
}

export async function listReports(adminKey: string, status?: ReportStatus): Promise<FeedbackReport[]> {
  const res = await fetch(api(`ai-feedback${status ? `?status=${status}` : ""}`), {
    headers: { "x-admin-key": adminKey },
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load reports."));
  return ((await res.json()) as { reports: FeedbackReport[] }).reports;
}

export async function setReportStatus(adminKey: string, id: number, status: ReportStatus): Promise<void> {
  const res = await fetch(api(`ai-feedback/${id}/status`), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-key": adminKey },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not update the report."));
}
