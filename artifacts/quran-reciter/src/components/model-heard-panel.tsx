import type { AnalyzeRecitationResult, WordAnalysis } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";
import { hasAdminKey } from "@/lib/analysis-model";

// Default confidence limit for letter remarks (the analysis sends the one it used).
const LIMIT_LETTERS = 0.7;

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** What the model heard for one word: each sound with its confidence, and every remark. */
export function WordHeard({ w, compact = false }: { w: WordAnalysis; compact?: boolean }) {
  const ins = w.inspect;
  if (!ins) return null;
  const sounds = [...ins.heard];
  const limit = ins.letterLimit ?? LIMIT_LETTERS;
  return (
    <div className="space-y-1.5" data-testid={`heard-word-${w.position}`}>
      {!compact && (
        <p dir="rtl" lang="ar" className="font-quran text-xl leading-[1.8] text-primary">
          {w.word}
        </p>
      )}
      <div className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 items-center text-xs">
        <span className="text-muted-foreground">Expected</span>
        <span dir="rtl" lang="ar" className="text-base tracking-wide">
          {ins.expected || "∅"}
        </span>
        <span className="text-muted-foreground">Heard</span>
        <span dir="rtl" lang="ar" className="flex flex-wrap gap-1">
          {sounds.length === 0 && <span className="text-muted-foreground">nothing</span>}
          {sounds.map((c, i) => {
            const p = ins.heardConfidence[i] ?? 1;
            const alt = ins.heardRunnerUp?.[i];
            return (
              <span
                key={i}
                className={cn(
                  "inline-flex flex-col items-center rounded-md border px-1 leading-tight",
                  p < limit ? "border-amber-500/60 bg-amber-400/15" : "bg-background",
                )}
                title={`confidence ${pct(p)}${alt ? `; second guess ${alt.sound} ${pct(alt.confidence)}` : ""}`}
              >
                <span className="text-base">{c}</span>
                <span className="text-[9px] text-muted-foreground" dir="ltr">
                  {pct(p)}
                </span>
                {alt && alt.confidence >= 0.01 && (
                  <span
                    className="mt-0.5 flex w-full flex-col items-center border-t pt-0.5 leading-none text-sky-800"
                    title="the model's second guess"
                  >
                    <span className="text-xs">{alt.sound}</span>
                    <span className="text-[8px] pb-0.5" dir="ltr">
                      {pct(alt.confidence)}
                    </span>
                  </span>
                )}
              </span>
            );
          })}
        </span>
      </div>
      {ins.remarks.length > 0 ? (
        <ul className="space-y-1 text-xs">
          {ins.remarks.map((r, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2">
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                  r.shown
                    ? "bg-rose-500/15 text-rose-700"
                    : r.hiddenBy === "report"
                      ? "bg-sky-500/15 text-sky-800"
                      : "bg-amber-400/20 text-amber-800",
                )}
              >
                {r.shown ? "shown" : r.hiddenBy === "report" ? "hidden: confirmed report" : "hidden: confidence too low"}
              </span>
              <span className="font-medium">{r.type}</span>
              {(r.expectedLetter || r.heardLetter) && (
                <span className="text-muted-foreground">
                  expected{" "}
                  <bdi lang="ar" className="text-sm text-foreground">
                    {r.expectedLetter ?? "∅"}
                  </bdi>
                  , heard{" "}
                  <bdi lang="ar" className="text-sm text-foreground">
                    {r.heardLetter ?? "∅"}
                  </bdi>
                </span>
              )}
              <span className="text-muted-foreground">{pct(r.confidence)} sure</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No remark at any confidence: the model heard this word as written.</p>
      )}
    </div>
  );
}

/** Admin view under the recitation: what the model heard for every word of the last analysis. */
export function ModelHeardPanel({ analysis }: { analysis: AnalyzeRecitationResult | null }) {
  const words = analysis?.words.filter((w) => w.inspect) ?? [];
  if (!hasAdminKey()) return null;
  if (words.length === 0) {
    // Admin view is on but there is nothing to show: say which case it is.
    return (
      <p className="rounded-xl border border-dashed px-3 py-2 text-[11px] text-muted-foreground" data-testid="status-admin-view">
        <span className="font-semibold text-foreground">Admin view on.</span>{" "}
        {analysis
          ? "The last analysis came back without the admin data (the server did not accept the key, or the request was made before signing in)."
          : "Record to see what the model heard for every word."}
      </p>
    );
  }
  return (
    <details className="rounded-2xl border border-dashed bg-card/80 p-4" data-testid="panel-model-heard" open>
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        What the model heard (admin)
      </summary>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Each heard sound with the model&apos;s confidence; in blue underneath, its second guess (Accurate only, when at
        least 1%). Amber sounds are below the limit for letter remarks (
        {pct(words[0]?.inspect?.letterLimit ?? LIMIT_LETTERS)} in this analysis). Hidden remarks are not shown to learners.
      </p>
      <div className="mt-3 divide-y">
        {words.map((w) => (
          <div key={w.position} className="py-3 first:pt-0">
            <WordHeard w={w} />
          </div>
        ))}
      </div>
    </details>
  );
}
