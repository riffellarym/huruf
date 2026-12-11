import { useEffect, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronRight, GraduationCap, MessageCircle } from "lucide-react";
import { fetchReview, loadMyReviews, type MyReview } from "@/lib/reviews";
import { apiJson, useAuth } from "@/lib/auth";
import { timeAgo, type RequestRow } from "@/lib/inbox";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Row({
  id,
  verseKey,
  to,
  status,
  isNew,
  note,
  teacherId,
  teacherName,
}: {
  id: string;
  verseKey: string;
  to: string;
  status: string;
  isNew: boolean;
  note?: string | null;
  teacherId?: number | null;
  teacherName?: string | null;
}) {
  return (
    <li className="rounded-2xl border bg-card/80 flex items-stretch" data-testid={`correction-${id}`}>
      <Link href={`/review/${id}`} className={cn("flex-1 min-w-0 p-4 flex items-center gap-3 rounded-2xl", FOCUS_RING)} data-testid={`link-review-${id}`}>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium flex items-center gap-2">
            Ayah {verseKey}
            {isNew && <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground" data-testid="badge-new">New</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {to} · {status}
          </p>
          {note && <p className="text-xs text-muted-foreground truncate mt-0.5" dir="auto">Your question: {note}</p>}
        </div>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Link>
      {teacherId && (
        <Link
          href={`/messages/${teacherId}`}
          aria-label={`Message ${teacherName ?? "your teacher"}`}
          className={cn("w-12 grid place-items-center border-l text-primary rounded-r-2xl hover:bg-secondary/60", FOCUS_RING)}
          data-testid="button-message-teacher"
        >
          <MessageCircle className="h-4 w-4" />
        </Link>
      )}
    </li>
  );
}

export default function ReviewsPage() {
  const { user } = useAuth();
  const [device, setDevice] = useState<MyReview[]>([]);
  useEffect(() => {
    setDevice(loadMyReviews());
  }, []);

  const server = useQuery({
    queryKey: ["my-corrections", user?.id],
    queryFn: () => apiJson<{ requests: RequestRow[] }>("corrections/mine"),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });
  const mine = server.data?.requests ?? [];
  // links made on this device that aren't in the account (sent before signing in, or as a guest)
  const linkOnly = device.filter((d) => !mine.some((m) => m.id === d.id));
  const results = useQueries({
    queries: linkOnly.map((r) => ({ queryKey: ["review", r.id], queryFn: () => fetchReview(r.id), retry: false })),
  });

  const empty = mine.length === 0 && linkOnly.length === 0;

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" aria-hidden /> My corrections
          </h1>
          <p className="text-sm text-muted-foreground">
            Recordings you've asked a teacher to check, and their answers. Record an ayah in Ayah Practice, then tap "Ask a teacher to review".
          </p>
        </header>

        {!user && (
          <p className="rounded-2xl border bg-card/80 p-3 text-xs text-muted-foreground">
            <Link href="/account" className="text-primary underline">Sign in</Link> to send recordings straight to your teacher and find their answers on any device.
          </p>
        )}

        {empty ? (
          <div className="rounded-2xl border bg-card/80 p-4 text-sm text-muted-foreground" data-testid="text-no-reviews">
            No corrections yet.{" "}
            <Link href="/" className="font-medium text-primary underline underline-offset-2">Go to Ayah Practice</Link>
          </div>
        ) : (
          <ul className="space-y-2">
            {mine.map((r) => (
              <Row
                key={r.id}
                id={r.id}
                verseKey={r.verseKey}
                note={r.note}
                to={r.answeredAt ? `From ${r.reviewerName || r.teacherName || "a teacher"}` : r.teacherName ? `Sent to ${r.teacherName}` : r.openToAll ? "Sent to any HURUF teacher" : "Shared by link"}
                status={r.answeredAt ? `answered ${timeAgo(r.answeredAt)}` : `waiting · sent ${timeAgo(r.createdAt)}`}
                isNew={Boolean(r.answeredAt) && !r.seen}
                teacherId={r.teacherId}
                teacherName={r.teacherName}
              />
            ))}
            {linkOnly.map((r, i) => {
              const q = results[i];
              return (
                <Row
                  key={r.id}
                  id={r.id}
                  verseKey={r.verseKey}
                  to="Shared by link"
                  status={
                    q?.isLoading ? "checking…" : q?.isError ? "expired or unavailable" : q?.data?.review ? "corrections received" : `waiting · sent ${timeAgo(r.createdAt)}`
                  }
                  isNew={false}
                />
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
