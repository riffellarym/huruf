import { useMemo, useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, ChevronRight, Mountain } from "lucide-react";
import { useListChapters } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";
import {
  CATEGORIES,
  CHALLENGES,
  RA_GROUPS,
  loadChallengeProgress,
  practiceHref,
  type ChallengeCategory,
  type ChallengeItem,
  type ChallengeProgress,
} from "@/lib/challenges";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const readTab = (): ChallengeCategory => {
  const t = new URLSearchParams(window.location.search).get("tab");
  return CATEGORIES.some((c) => c.id === t) ? (t as ChallengeCategory) : "words";
};

function ChallengeCard({
  item,
  progress,
  surahName,
}: {
  item: ChallengeItem;
  progress: ChallengeProgress;
  surahName: (id: number) => string;
}) {
  const p = progress[item.id];
  return (
    <li
      className={cn(
        "rounded-xl border bg-background/80 p-4 space-y-2.5",
        p?.mastered ? "border-emerald-600/40" : "border-border",
      )}
      data-testid={`challenge-${item.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          {item.targets.length > 0 ? (
            <p dir="rtl" lang="ar" className="font-quran text-[28px] leading-[1.7] text-primary text-right">
              {item.targets.join("  /  ")}
            </p>
          ) : (
            <p className="font-serif text-lg text-primary">The whole ayah</p>
          )}
          {item.context && (
            <p dir="rtl" lang="ar" className="font-quran text-lg leading-relaxed text-muted-foreground text-right">
              {item.context}
            </p>
          )}
        </div>
        {p?.mastered ? (
          <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-600/15 text-emerald-900 text-[11px] font-semibold px-2.5 py-1">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Mastered
          </span>
        ) : p?.attempts ? (
          <span className="shrink-0 rounded-full bg-secondary text-secondary-foreground text-[11px] font-medium px-2.5 py-1">
            Tried {p.attempts}×
          </span>
        ) : null}
      </div>

      {item.note && <p className="text-xs text-muted-foreground">{item.note}</p>}

      <div className="flex flex-wrap gap-2">
        {item.refs.map((ref) => {
          const [s] = ref.split(":").map(Number);
          const done = p?.passedRefs.includes(ref);
          return (
            <Link
              key={ref}
              href={practiceHref(item, ref)}
              data-testid={`link-challenge-${item.id}-${ref}`}
              className={cn(
                "min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors",
                done
                  ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-900"
                  : "border-border bg-card hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              {done && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
              {surahName(s!)} {ref}
              <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden />
            </Link>
          );
        })}
      </div>
    </li>
  );
}

export default function ChallengesPage() {
  const [tab, setTab] = useState<ChallengeCategory>(readTab);
  const [progress] = useState<ChallengeProgress>(loadChallengeProgress);
  const chaptersQ = useListChapters();
  const names = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of chaptersQ.data?.chapters ?? []) m.set(c.id, c.nameSimple);
    return m;
  }, [chaptersQ.data]);
  const surahName = (id: number) => names.get(id) ?? "Surah";

  const items = CHALLENGES.items;
  const masteredCount = items.filter((i) => progress[i.id]?.mastered).length;
  const current = CATEGORIES.find((c) => c.id === tab)!;
  const tabItems = items.filter((i) => i.category === tab);

  const selectTab = (id: ChallengeCategory) => {
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", id);
    window.history.replaceState(null, "", url);
  };

  const renderList = (list: ChallengeItem[]) => (
    <ul className="space-y-2.5">
      {list.map((item) => (
        <ChallengeCard key={item.id} item={item} progress={progress} surahName={surahName} />
      ))}
    </ul>
  );

  return (
    <main className="flex-1 w-full max-w-2xl mx-auto px-4 pt-6 pb-16 space-y-5">
      <div className="rise space-y-1">
        <div className="flex items-center gap-2 text-primary">
          <Mountain className="h-5 w-5 text-accent" aria-hidden />
          <h1 className="font-serif text-2xl tracking-wide" data-testid="heading-challenges">
            Challenges
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          The hardest parts of the Quran to recite, for working toward mastery. Open one, listen to Al-Husary,
          then recite: it's marked <span className="font-medium text-emerald-800">mastered</span> once every word
          in focus is correct in each listed ayah.
        </p>
        <p className="text-sm font-medium text-primary" data-testid="text-challenges-progress">
          {masteredCount} of {items.length} mastered
        </p>
      </div>

      <div role="tablist" aria-label="Challenge types" className="flex flex-wrap gap-2">
        {CATEGORIES.map((c) => {
          const list = items.filter((i) => i.category === c.id);
          const done = list.filter((i) => progress[i.id]?.mastered).length;
          const active = c.id === tab;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(c.id)}
              data-testid={`tab-challenge-${c.id}`}
              className={cn(
                "min-h-[44px] rounded-xl border px-3.5 text-sm font-medium inline-flex items-center gap-2 transition-colors",
                active ? "bg-primary text-primary-foreground border-primary" : "bg-card/85 border-border hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              {c.label}
              <span className={cn("text-[11px] tabular-nums", active ? "opacity-85" : "text-muted-foreground")}>
                {done}/{list.length}
              </span>
            </button>
          );
        })}
      </div>

      <section className="rise rounded-2xl border bg-card/85 p-5 space-y-4" role="tabpanel" aria-label={current.label}>
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg text-primary">{current.label}</h2>
            <p className="text-xs text-muted-foreground">{current.blurb}</p>
          </div>
          <span dir="rtl" lang="ar" className="font-quran text-xl text-primary shrink-0">
            {current.arabic}
          </span>
        </div>

        {tab === "ra"
          ? RA_GROUPS.map((g) => {
              const list = tabItems.filter((i) => i.sub === g.id);
              if (list.length === 0) return null;
              return (
                <div key={g.id} className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground flex items-center justify-between">
                    <span>{g.label}</span>
                    <span dir="rtl" lang="ar" className="font-quran normal-case tracking-normal text-base">
                      {g.arabic}
                    </span>
                  </h3>
                  {renderList(list)}
                </div>
              );
            })
          : renderList(tabItems)}
      </section>

      <p className="text-[11px] text-muted-foreground">{CHALLENGES.source}</p>
    </main>
  );
}
