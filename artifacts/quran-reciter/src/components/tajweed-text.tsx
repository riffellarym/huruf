import { Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  TAJWEED_LABEL,
  TAJWEED_LEGEND,
  tajweedCategory,
  useTajweedColors,
  type TajweedCategory,
  type TajweedPartLike,
} from "@/lib/tajweed";

/** Class that gives a letter its tajweed colour, or "" for plain text. */
export function tajweedClass(rule: string | null | undefined): string {
  const c = tajweedCategory(rule);
  return c ? `tj tj-${c}` : "";
}

/**
 * Renders one Quran word, colouring each letter group by its tajweed rule.
 * Falls back to the plain word when colours are off or no parts are known.
 */
export function TajweedText({
  parts,
  text,
  enabled = true,
  className,
}: {
  parts?: TajweedPartLike[] | null;
  text: string;
  enabled?: boolean;
  className?: string;
}) {
  const [on] = useTajweedColors();
  if (!on || !enabled || !parts || parts.length === 0) {
    return <span className={className}>{text}</span>;
  }
  return (
    <span className={className}>
      {parts.map((p, i) => {
        const c = tajweedCategory(p.rule);
        return c ? (
          <span key={i} className={`tj tj-${c}`} title={TAJWEED_LABEL[c]}>
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        );
      })}
    </span>
  );
}

/**
 * Toggle + colour key. Shows only the colours used in the text on screen,
 * so the key stays short.
 */
export function TajweedLegend({
  present,
  className,
}: {
  present: Set<TajweedCategory>;
  className?: string;
}) {
  const [on, setOn] = useTajweedColors();
  const items = TAJWEED_LEGEND.filter((i) => present.has(i.category));
  if (present.size === 0) return null;
  return (
    <div className={cn("space-y-2", className)} data-testid="tajweed-legend">
      <button
        type="button"
        onClick={() => setOn(!on)}
        aria-pressed={on}
        data-testid="button-toggle-tajweed-colors"
        className="min-h-[36px] inline-flex items-center gap-2 rounded-full border border-current/25 px-3 text-xs font-medium opacity-90 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Palette className="h-3.5 w-3.5" aria-hidden />
        Tajweed colours: {on ? "on" : "off"}
      </button>
      {on && (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" dir="ltr">
            {items.map((i) => (
              <li key={i.category} className="inline-flex items-center gap-1.5">
                <span className={`tj tj-${i.category} tj-swatch`} aria-hidden />
                <span>{i.label}</span>
                <span className="font-quran text-sm opacity-80" dir="rtl" lang="ar">
                  {i.arabic}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] opacity-70">
            Colours follow the colour-coded tajweed mushaf. The rules come from Quran
            Foundation's tajweed text.
          </p>
        </>
      )}
    </div>
  );
}
