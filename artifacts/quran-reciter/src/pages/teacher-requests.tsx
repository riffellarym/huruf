import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ClipboardList, Globe2, Loader2, MessageCircle, Mic, UserRound } from "lucide-react";
import { apiJson, useAuth } from "@/lib/auth";
import { timeAgo, type RequestRow } from "@/lib/inbox";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const BTN = cn("min-h-[40px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5", FOCUS_RING);

function RequestCard({ r, answered, meId }: { r: RequestRow; answered: boolean; meId: number }) {
  return (
    <li className="rounded-2xl border bg-card/90 p-4 space-y-2.5" data-testid={`request-${r.id}`}>
      <div className="flex flex-wrap items-start gap-3">
        <span className="h-10 w-10 shrink-0 rounded-xl bg-primary/10 text-primary grid place-items-center">
          <Mic className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {r.learnerName ?? "A learner"} · Ayah {r.verseKey}
          </p>
          <p className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-2">
            <span>Sent {timeAgo(r.createdAt)}</span>
            {r.openToAll && r.teacherId !== meId ? (
              <span className="inline-flex items-center gap-1"><Globe2 className="h-3 w-3" /> Open to all teachers</span>
            ) : (
              <span className="inline-flex items-center gap-1"><UserRound className="h-3 w-3" /> Sent to you</span>
            )}
            {answered && r.answeredAt && (
              <span className="inline-flex items-center gap-1 text-emerald-800"><CheckCircle2 className="h-3 w-3" /> Answered {timeAgo(r.answeredAt)}{r.seen ? " · seen" : ""}</span>
            )}
          </p>
        </div>
      </div>
      {r.note && (
        <p className="rounded-xl bg-secondary/70 px-3 py-2 text-sm" dir="auto" data-testid="request-note">
          “{r.note}”
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link
          href={`/review/${r.id}?k=${encodeURIComponent(r.key ?? "")}`}
          className={cn(BTN, answered ? "border border-border bg-background" : "bg-primary text-primary-foreground")}
          data-testid="button-correct"
        >
          {answered ? "Edit corrections" : "Listen and correct"}
        </Link>
        {r.learnerId && (
          <Link href={`/messages/${r.learnerId}`} className={cn(BTN, "border border-border bg-background")} data-testid="button-message-learner">
            <MessageCircle className="h-3.5 w-3.5" /> Message {r.learnerName?.split(" ")[0] ?? "learner"}
          </Link>
        )}
      </div>
    </li>
  );
}

export default function TeacherRequestsPage() {
  const { user, loading } = useAuth();
  const isTeacher = user?.role === "teacher" || user?.role === "admin";
  const [tab, setTab] = useState<"waiting" | "answered">("waiting");
  const q = useQuery({
    queryKey: ["teacher-inbox"],
    queryFn: () => apiJson<{ waiting: RequestRow[]; answered: RequestRow[] }>("corrections/inbox"),
    enabled: isTeacher,
    refetchInterval: 30_000,
  });
  const list = q.data?.[tab] ?? [];

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-primary" /> Correction requests
        </h1>
        <p className="text-sm text-muted-foreground">
          Recordings learners sent you, and ones open to any HURUF teacher. Listen, mark the words, and they'll find your corrections in My progress → Corrections.
        </p>
      </header>
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : !isTeacher ? (
        <p className="rounded-2xl border bg-card p-4 text-sm">
          This page is for teachers. <Link href="/account" className="text-primary underline">Sign in with a teacher account</Link>.
        </p>
      ) : (
        <>
          <div role="tablist" className="inline-flex rounded-xl border bg-card/80 p-1">
            {(
              [
                ["waiting", "Waiting", q.data?.waiting.length],
                ["answered", "Answered", q.data?.answered.length],
              ] as const
            ).map(([t, label, n]) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
                className={cn("min-h-9 px-4 rounded-lg text-sm", tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground", FOCUS_RING)}
              >
                {label}
                {n ? ` (${n})` : ""}
              </button>
            ))}
          </div>
          {q.isLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : list.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="no-requests">
              {tab === "waiting" ? "No requests waiting. Learners in your classes can send you recordings from Ayah Practice." : "You haven't answered any requests yet."}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {list.map((r) => (
                <RequestCard key={r.id} r={r} answered={tab === "answered"} meId={user!.id} />
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
