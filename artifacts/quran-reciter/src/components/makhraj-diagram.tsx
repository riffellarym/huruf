import { MAKHARIJ, type MakhrajPoint } from "@/lib/makharij";
import { cn } from "@/lib/utils";

// Coordinates on the 320x240 side-profile vocal tract SVG (facing left)
const HOTSPOTS: Record<number, { x: number; y: number }> = {
  1: { x: 150, y: 122 }, // Al-Jawf (oral & throat cavity)
  2: { x: 205, y: 204 }, // Deepest throat (ء ه)
  3: { x: 202, y: 174 }, // Middle of throat (ع ح)
  4: { x: 196, y: 145 }, // Top of throat (غ خ)
  5: { x: 178, y: 124 }, // Back of tongue + soft palate (ق)
  6: { x: 162, y: 112 }, // Back of tongue, a little forward (ك)
  7: { x: 138, y: 103 }, // Middle of tongue + hard palate (ج ش ي)
  8: { x: 136, y: 126 }, // Side of tongue + upper molars (ض)
  9: { x: 108, y: 107 }, // Front sides of tongue + gums (ل)
  10: { x: 96, y: 114 }, // Tip of tongue, below ل (ن)
  11: { x: 102, y: 122 }, // Tip, slightly toward its back (ر)
  12: { x: 86, y: 121 }, // Tip + roots of upper front teeth (ط د ت)
  13: { x: 83, y: 139 }, // Tip near lower front teeth (ص ز س)
  14: { x: 74, y: 131 }, // Tip + edges of upper front teeth (ظ ذ ث)
  15: { x: 64, y: 141 }, // Inner lower lip + upper front teeth (ف)
  16: { x: 52, y: 134 }, // Both lips (ب م و)
  17: { x: 124, y: 66 }, // Nasal passage (ghunnah of ن م)
};

export interface MakhrajDiagramProps {
  activeId: number;
  accent?: "expected" | "heard";
  compact?: boolean;
  onSelectPoint?: (point: MakhrajPoint) => void;
  className?: string;
}

export function MakhrajDiagram({
  activeId,
  accent = "expected",
  compact = false,
  onSelectPoint,
  className,
}: MakhrajDiagramProps) {
  const activePoint = MAKHARIJ.find((m) => m.id === activeId);
  const activeCoord = HOTSPOTS[activeId];

  const isExpected = accent === "expected";

  return (
    <div className={cn("space-y-2.5", className)} data-testid={`diagram-makhraj-${activeId}`}>
      <div className="relative rounded-2xl border border-border/80 bg-background/80 p-2 overflow-hidden">
        <svg
          viewBox="0 0 320 240"
          role="img"
          aria-label={
            activePoint
              ? `Vocal tract diagram highlighting ${activePoint.name_en} (${activePoint.name_ar})`
              : "Vocal tract articulation diagram"
          }
          className="w-full h-auto block select-none"
        >
          {/* Subtle region guide fills */}
          <path
            d="M 88 58 Q 130 40 176 58 Q 192 68 188 84 Q 152 80 112 86 Q 90 82 88 58 Z"
            fill="hsl(var(--primary) / 0.06)"
          />
          <path
            d="M 188 126 Q 214 134 218 214 L 188 214 Q 186 168 176 142 Z"
            fill="hsl(var(--primary) / 0.05)"
          />

          {/* Outer head & face silhouette (facing left) */}
          <path
            d="M 96 20 C 172 12 246 44 264 114 C 272 148 262 190 248 228"
            fill="none"
            stroke="hsl(var(--foreground) / 0.25)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Forehead, nose, upper lip, lower lip, chin, neck */}
          <path
            d="M 96 20 C 86 38 82 54 76 68 L 54 96 C 48 103 52 109 62 110 L 66 112 C 58 117 50 123 54 129 C 58 132 64 131 68 131"
            fill="none"
            stroke="hsl(var(--foreground) / 0.65)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 66 139 C 56 140 50 145 55 151 C 61 156 64 166 68 178 C 72 190 88 196 112 196 L 146 196 C 154 202 158 214 158 228"
            fill="none"
            stroke="hsl(var(--foreground) / 0.65)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Nasal cavity roof & floor */}
          <path
            d="M 66 98 C 88 70 144 48 186 68 C 204 78 210 98 208 124"
            fill="none"
            stroke="hsl(var(--foreground) / 0.45)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          {/* Hard palate & soft palate (velum + uvula) */}
          <path
            d="M 76 113 C 96 95 138 88 168 98 C 182 103 190 114 190 128 C 188 132 184 132 182 126"
            fill="none"
            stroke="hsl(var(--foreground) / 0.72)"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Upper and lower front teeth */}
          <path
            d="M 75 114 L 72 128 L 79 128 L 81 115"
            fill="hsl(var(--card))"
            stroke="hsl(var(--foreground) / 0.7)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M 74 148 L 73 136 L 80 136 L 81 148"
            fill="hsl(var(--card))"
            stroke="hsl(var(--foreground) / 0.7)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          {/* Subtle upper molar outline */}
          <rect
            x="128"
            y="112"
            width="14"
            height="9"
            rx="3"
            fill="none"
            stroke="hsl(var(--foreground) / 0.25)"
            strokeWidth="1.2"
            strokeDasharray="2 2"
          />

          {/* Tongue contour (tip, blade, middle, back, root) */}
          <path
            d="M 85 134 C 96 122 122 115 148 118 C 170 120 182 134 184 156 C 185 174 182 190 176 208"
            fill="hsl(var(--accent) / 0.12)"
            stroke="hsl(var(--foreground) / 0.75)"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M 85 134 C 92 148 116 164 150 170"
            fill="none"
            stroke="hsl(var(--foreground) / 0.35)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />

          {/* Posterior pharyngeal wall (throat back) */}
          <path
            d="M 208 124 C 214 154 216 186 216 226"
            fill="none"
            stroke="hsl(var(--foreground) / 0.6)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Front of lower throat / larynx */}
          <path
            d="M 186 196 C 186 208 186 218 186 226"
            fill="none"
            stroke="hsl(var(--foreground) / 0.45)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />

          {/* Subtle anatomical labels */}
          {!compact && (
            <g className="fill-muted-foreground text-[8px] font-sans uppercase tracking-wider">
              <text x="112" y="49">Nasal</text>
              <text x="122" y="84">Palate</text>
              <text x="116" y="156">Tongue</text>
              <text x="222" y="176">Throat</text>
              <text x="22" y="138">Lips</text>
            </g>
          )}

          {/* 17 Hotspots */}
          {MAKHARIJ.map((pt) => {
            const coord = HOTSPOTS[pt.id];
            if (!coord) return null;
            const isActive = pt.id === activeId;
            return (
              <g
                key={pt.id}
                onClick={onSelectPoint ? () => onSelectPoint(pt) : undefined}
                className={cn(onSelectPoint && "cursor-pointer")}
              >
                {isActive && (
                  <>
                    <circle
                      cx={coord.x}
                      cy={coord.y}
                      r={compact ? 14 : 16}
                      fill={isExpected ? "hsl(var(--primary) / 0.18)" : "hsl(var(--destructive) / 0.18)"}
                    />
                    <circle
                      cx={coord.x}
                      cy={coord.y}
                      r={compact ? 9 : 10}
                      fill={isExpected ? "hsl(var(--primary) / 0.3)" : "hsl(var(--destructive) / 0.3)"}
                    />
                  </>
                )}
                <circle
                  cx={coord.x}
                  cy={coord.y}
                  r={isActive ? (compact ? 5.5 : 6) : 3}
                  fill={
                    isActive
                      ? isExpected
                        ? "hsl(var(--primary))"
                        : "hsl(var(--destructive))"
                      : "hsl(var(--foreground) / 0.22)"
                  }
                  stroke={isActive ? "hsl(var(--card))" : "none"}
                  strokeWidth={isActive ? 1.8 : 0}
                />
                {!compact && isActive && activeCoord && (
                  <text
                    x={coord.x}
                    y={coord.y + 2.5}
                    textAnchor="middle"
                    className="fill-primary-foreground text-[7px] font-bold font-sans"
                  >
                    {pt.id}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {activePoint && (
        <div
          className={cn(
            "rounded-xl px-3 py-2 flex items-baseline justify-between gap-2 border",
            isExpected
              ? "bg-primary/8 border-primary/25 text-foreground"
              : "bg-destructive/8 border-destructive/25 text-foreground",
          )}
        >
          <span className="text-xs font-medium leading-snug">
            {activePoint.id}. {activePoint.name_en}
          </span>
          <span dir="rtl" className="font-quran text-base text-primary shrink-0">
            {activePoint.name_ar}
          </span>
        </div>
      )}
    </div>
  );
}
