import { useCallback, useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  REASON_LABEL,
  listReports,
  setReportStatus,
  type FeedbackReport,
  type ReportStatus,
} from "@/lib/ai-feedback";
import { toMushaf } from "@/lib/mushaf";
import { useAuth } from "@/lib/auth";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const KEY_STORAGE = "huruf.adminKey";

/** Admin page: open with an admin account (Account page), or enter ADMIN_KEY. */
export default function AiReportsPage() {
  const [key, setKey] = useState(() => {
    try {
      return sessionStorage.getItem(KEY_STORAGE) ?? "";
    } catch {
      return "";
    }
  });
  const [draftKey, setDraftKey] = useState("");
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "admin";
  const allowed = Boolean(key) || isAdmin;
  const [filter, setFilter] = useState<ReportStatus | "all">("new");
  const [reports, setReports] = useState<FeedbackReport[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setError(null);
    try {
      setReports(await listReports(key, filter === "all" ? undefined : filter));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load reports.");
      setReports(null);
    } finally {
      setLoading(false);
    }
  }, [key, filter, allowed]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (id: number, status: ReportStatus) => {
    try {
      await setReportStatus(key, id, status);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the report.");
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden /> AI feedback reports
          </h1>
          <p className="text-sm text-muted-foreground">
            Confirm a report to hide that remark on that word for everyone. Reject it to keep the remark.
          </p>
        </header>

        {authLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
        ) : !allowed ? (
          <form
            className="rounded-2xl border bg-card/80 p-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              setKey(draftKey.trim());
              try {
                sessionStorage.setItem(KEY_STORAGE, draftKey.trim());
              } catch {
                /* storage unavailable */
              }
            }}
          >
            <label className="block text-sm font-medium" htmlFor="admin-key">Admin key</label>
            <input
              id="admin-key"
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              className="w-full rounded-xl border border-border bg-background p-2.5 text-sm"
              data-testid="input-admin-key"
            />
            <button type="submit" className={cn("min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm", FOCUS_RING)} data-testid="button-admin-login">
              Open reports
            </button>
          </form>
        ) : (
          <>
            <div role="radiogroup" aria-label="Filter reports" className="inline-flex rounded-xl border bg-card/80 p-1">
              {(["new", "confirmed", "rejected", "all"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn("min-h-9 px-3 rounded-lg text-xs capitalize", filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground", FOCUS_RING)}
                  data-testid={`button-filter-${f}`}
                >
                  {f}
                </button>
              ))}
            </div>

            {loading && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {reports && reports.length === 0 && <p className="text-sm text-muted-foreground">No reports here.</p>}

            <ul className="space-y-2">
              {reports?.map((r) => (
                <li key={r.id} className="rounded-2xl border bg-card/80 p-4 space-y-2 text-sm" data-testid={`item-report-${r.id}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      {r.verseKey} · word {r.wordPosition} · {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                    <span className="text-[11px] rounded-full border px-2 py-0.5 capitalize">{r.status}</span>
                  </div>
                  <p className="font-quran text-2xl" dir="rtl">{toMushaf(r.word)}</p>
                  <p className="text-xs"><span className="font-medium">AI said ({r.mistakeType}):</span> {r.remark}</p>
                  <p className="text-xs"><span className="font-medium">Reported:</span> {REASON_LABEL[r.reason]}</p>
                  {r.comment && <p className="text-xs rounded-lg bg-muted px-2.5 py-2">{r.comment}</p>}
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => void decide(r.id, "confirmed")} disabled={r.status === "confirmed"}
                      className={cn("min-h-[40px] px-3 rounded-lg bg-primary text-primary-foreground text-xs disabled:opacity-40", FOCUS_RING)} data-testid={`button-confirm-${r.id}`}>
                      Confirm: hide this remark
                    </button>
                    <button type="button" onClick={() => void decide(r.id, "rejected")} disabled={r.status === "rejected"}
                      className={cn("min-h-[40px] px-3 rounded-lg border border-border text-xs disabled:opacity-40", FOCUS_RING)} data-testid={`button-reject-${r.id}`}>
                      Reject
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
