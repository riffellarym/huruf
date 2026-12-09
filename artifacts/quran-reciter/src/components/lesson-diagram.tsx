import { ArrowDown, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Diagram, Tone } from "@/lib/lessons";

/** Colour for a rule, matching the tajweed colours used on the Quran text. */
const toneColor = (tone: Tone): string =>
  tone === "plain" ? "hsl(var(--primary))" : `var(--tj-${tone})`;

function Tree({ d }: { d: Extract<Diagram, { type: "tree" }> }) {
  return (
    <div className="space-y-2" data-testid="diagram-tree">
      <div className="mx-auto w-fit max-w-full rounded-xl border-2 border-primary/40 bg-primary/5 px-4 py-2 flex items-baseline gap-2.5">
        {d.rootLabel && <span className="text-sm text-muted-foreground order-2">{d.rootLabel}</span>}
        <span dir="rtl" lang="ar" className="font-quran text-xl text-primary order-1">
          {d.root}
        </span>
      </div>
      <div className="flex justify-center text-muted-foreground" aria-hidden>
        <ArrowDown className="h-4 w-4" />
      </div>
      <div className={cn("grid gap-2.5 grid-cols-1", d.branches.length > 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-3")}>
        {d.branches.map((b) => (
          <div
            key={b.label}
            className="rounded-xl border bg-background p-3 space-y-1.5 border-t-4"
            style={{ borderTopColor: toneColor(b.tone) }}
          >
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-semibold" style={{ color: toneColor(b.tone) }}>
                {b.label}
              </p>
              <span dir="rtl" lang="ar" className="font-quran text-base text-muted-foreground shrink-0">
                {b.arabic}
              </span>
            </div>
            <p dir="rtl" lang="ar" className="font-quran text-xl leading-relaxed text-foreground text-right">
              {b.letters}
            </p>
            <p className="text-xs text-muted-foreground">{b.how}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Table({ d }: { d: Extract<Diagram, { type: "table" }> }) {
  const hasArabic = (t: string) => /[؀-ۿ]/.test(t);
  return (
    <div className="overflow-x-auto rounded-xl border" data-testid="diagram-table">
      <table className="w-full text-sm">
        <thead className="bg-primary/5">
          <tr>
            {d.columns.map((c, i) => (
              <th key={i} className="text-left font-semibold text-primary px-3 py-2 whitespace-nowrap">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {d.rows.map((row, r) => (
            <tr key={r} className="border-t">
              {row.map((cell, c) => (
                <td key={c} className={cn("px-3 py-2 align-top", c === 0 && "font-medium")}>
                  {hasArabic(cell) && !/[a-zA-Z]/.test(cell) ? (
                    <span dir="rtl" lang="ar" className="font-quran text-lg">
                      {cell}
                    </span>
                  ) : (
                    cell
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ d }: { d: Extract<Diagram, { type: "bars" }> }) {
  const max = Math.max(...d.items.flatMap((i) => (Array.isArray(i.value) ? i.value : [i.value])));
  return (
    <div className="space-y-3" data-testid="diagram-bars">
      {d.items.map((item) => {
        const values = Array.isArray(item.value) ? item.value : [item.value];
        const top = Math.max(...values);
        const low = Math.min(...values);
        const color = toneColor(item.tone);
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{item.label}</span>
              <span className="text-xs font-semibold tabular-nums shrink-0" style={{ color }}>
                {values.join(" / ")} {d.unit}
              </span>
            </div>
            <div className="flex gap-1" aria-hidden>
              {Array.from({ length: max }, (_, k) => {
                const n = k + 1;
                const solid = n <= low;
                const option = !solid && n <= top;
                return (
                  <span
                    key={k}
                    className="h-3 flex-1 rounded-sm border"
                    style={{
                      background: solid ? color : option ? `color-mix(in srgb, ${color} 35%, transparent)` : "transparent",
                      borderColor: solid || option ? color : "hsl(var(--border))",
                    }}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
      {d.unit === "counts" && (
        <p className="text-[11px] text-muted-foreground">
          One count (حركة) is about the time to open or close a finger. Lighter boxes are the allowed longer lengths.
        </p>
      )}
    </div>
  );
}

function Areas({ d }: { d: Extract<Diagram, { type: "areas" }> }) {
  return (
    <div className="grid gap-2.5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" data-testid="diagram-areas">
      {d.items.map((a, i) => (
        <div key={a.name} className="rounded-xl border bg-background p-3 space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-primary">
              {i + 1}. {a.name}
            </p>
            <span dir="rtl" lang="ar" className="font-quran text-lg text-primary">
              {a.arabic}
            </span>
          </div>
          <p dir="rtl" lang="ar" className="font-quran text-xl leading-relaxed text-right">
            {a.letters}
          </p>
          <p className="text-xs text-muted-foreground">{a.note}</p>
        </div>
      ))}
    </div>
  );
}

function Paths({ d }: { d: Extract<Diagram, { type: "paths" }> }) {
  return (
    <div className="space-y-2.5" data-testid="diagram-paths">
      <p className="text-xs text-muted-foreground">
        {d.title} · <span aria-hidden>■</span> stop, <span aria-hidden>→</span> join
      </p>
      {d.items.map((p) => (
        <div
          key={p.label}
          className={cn(
            "rounded-xl border p-3 space-y-2",
            p.ok ? "border-emerald-600/35 bg-emerald-600/5" : "border-rose-600/40 bg-rose-600/5",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium inline-flex items-center gap-1.5">
              {p.ok ? (
                <Check className="h-4 w-4 text-emerald-700" aria-label="Allowed" />
              ) : (
                <X className="h-4 w-4 text-rose-700" aria-label="Not allowed" />
              )}
              {p.label}
            </p>
            <span dir="rtl" lang="ar" className="font-quran text-base text-muted-foreground">
              {p.arabic}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {p.steps.map((s, k) =>
              s === "■" || s === "→" ? (
                <span key={k} className={cn("font-bold", s === "■" ? "text-rose-700" : "text-emerald-700")}>
                  {s}
                </span>
              ) : (
                <span key={k} className="rounded-md bg-card border px-2 py-1">
                  {s}
                </span>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Signs({ d }: { d: Extract<Diagram, { type: "signs" }> }) {
  return (
    <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-3" data-testid="diagram-signs">
      {d.items.map((s) => (
        <div key={s.sign} className="rounded-xl border bg-background p-3 flex items-center gap-3">
          <span
            dir="rtl"
            lang="ar"
            className="font-quran text-2xl h-11 min-w-11 px-1 grid place-items-center rounded-lg border-2"
            style={{ color: toneColor(s.tone), borderColor: toneColor(s.tone) }}
          >
            {s.sign}
          </span>
          <span className="text-sm font-medium">{s.label}</span>
        </div>
      ))}
    </div>
  );
}

export function LessonDiagram({ diagram }: { diagram: Diagram }) {
  switch (diagram.type) {
    case "tree":
      return <Tree d={diagram} />;
    case "table":
      return <Table d={diagram} />;
    case "bars":
      return <Bars d={diagram} />;
    case "areas":
      return <Areas d={diagram} />;
    case "paths":
      return <Paths d={diagram} />;
    case "signs":
      return <Signs d={diagram} />;
  }
}
