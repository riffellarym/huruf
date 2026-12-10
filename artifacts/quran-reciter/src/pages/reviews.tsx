import { useEffect, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronRight, GraduationCap } from "lucide-react";
import { fetchReview, loadMyReviews, type MyReview } from "@/lib/reviews";

export default function ReviewsPage() {
  const [mine, setMine] = useState<MyReview[]>([]);
  useEffect(() => {
    setMine(loadMyReviews());
  }, []);

  const results = useQueries({
    queries: mine.map((r) => ({
      queryKey: ["review", r.id],
      queryFn: () => fetchReview(r.id),
      retry: false,
    })),
  });

  return (
    <div className="flex-1 flex flex-col">
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-5 pb-24 space-y-4">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" aria-hidden /> Teacher reviews
          </h1>
          <p className="text-sm text-muted-foreground">
            Recordings you've sent to a teacher from this device. Record an ayah in Ayah Practice, then tap
            "Ask a teacher to review".
          </p>
        </header>

        {mine.length === 0 ? (
          <div className="rounded-2xl border bg-card/80 p-4 text-sm text-muted-foreground" data-testid="text-no-reviews">
            No reviews yet.{" "}
            <Link href="/" className="font-medium text-primary underline underline-offset-2">Go to Ayah Practice</Link>
          </div>
        ) : (
          <ul className="space-y-2">
            {mine.map((r, i) => {
              const q = results[i];
              const status = q?.isLoading
                ? "Checking…"
                : q?.isError
                  ? "Expired or unavailable"
                  : q?.data?.review
                    ? "Corrections received"
                    : "Waiting for teacher";
              return (
                <li key={r.id}>
                  <Link
                    href={`/review/${r.id}`}
                    className="rounded-2xl border bg-card/80 p-4 flex items-center gap-3"
                    data-testid={`link-review-${r.id}`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">Ayah {r.verseKey}</p>
                      <p className="text-xs text-muted-foreground">
                        Sent {new Date(r.createdAt).toLocaleDateString()} · {status}
                      </p>
                    </div>
                    {q?.data?.review && <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden />}
                    <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
