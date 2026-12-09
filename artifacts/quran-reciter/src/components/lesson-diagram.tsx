import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, CornerDownRight, Flag, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Diagram, FlowNode, MindBranch, Tone } from "@/lib/lessons";

/** Colour for a rule, matching the tajweed colours used on the Quran text. */
const toneColor = (tone: Tone): string => (tone === "plain" ? "hsl(var(--primary))" : `var(--tj-${tone})`);

// Arabic runs inside English text get the Quran font and right-to-left direction.
const ARABIC_RUN =
  /([؀-ۿࢠ-ࣿﹰ-﻿](?:[؀-ۿࢠ-ࣿﹰ-﻿\s·]*[؀-ۿࢠ-ࣿﹰ-﻿])?)/g;
export function Mixed({ text, arabicClass = "text-[1.15em]" }: { text: string; arabicClass?: string }) {
  const parts = text.split(ARABIC_RUN);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <bdi key={i} dir="rtl" lang="ar" className={cn("font-quran leading-none", arabicClass)}>
            {p}
          </bdi>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Flowchart: a ladder of yes/no questions. "Yes" leads right (or below, on a
// phone) to an outcome or a further question; "No" continues down the spine.
// ---------------------------------------------------------------------------

function Outcome({ node }: { node: Extract<FlowNode, { out: string }> }) {
  const color = toneColor(node.tone);
  return (
    <div className="rounded-xl border-2 bg-background px-3 py-2 space-y-0.5 min-w-0" style={{ borderColor: color }} data-testid="flow-outcome">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold inline-flex items-center gap-1.5" style={{ color }}>
          <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {node.out}
        </p>
        {node.arabic && (
          <span dir="rtl" lang="ar" className="font-quran text-base shrink-0" style={{ color }}>
            {node.arabic}
          </span>
        )}
      </div>
      {node.detail && (
        <p className="text-[13px] text-muted-foreground leading-relaxed">
          <Mixed text={node.detail} arabicClass="text-[1.45em] text-foreground" />
        </p>
      )}
    </div>
  );
}

function Decision({ q, qa }: { q: string; qa?: string }) {
  return (
    <div className="flow-decision bg-primary/10 text-primary px-7 py-2.5 text-sm font-medium text-center" data-testid="flow-decision">
      <span className="block">
        <Mixed text={q} />
      </span>
      {qa && (
        <span dir="rtl" lang="ar" className="block font-quran text-xl leading-snug mt-0.5">
          {qa}
        </span>
      )}
    </div>
  );
}

const YesTag = () => <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 shrink-0">Yes</span>;
const NoTag = () => <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">No</span>;

function FlowStep({ node, nested = false }: { node: FlowNode; nested?: boolean }): ReactNode {
  if ("out" in node) return <Outcome node={node} />;
  // Top-level questions put "Yes" to the right on wide screens; questions inside a
  // "Yes" branch (and everything on phones) put it below, so nothing gets squeezed.
  const side = !nested;
  return (
    <div>
      <div
        className={cn(
          "grid grid-cols-1 gap-x-2 gap-y-1.5",
          side && "sm:grid-cols-[minmax(0,15rem)_auto_minmax(0,1fr)] sm:items-center",
        )}
      >
        <Decision q={node.q} qa={node.qa} />
        {side && (
          <div className="hidden sm:flex items-center gap-1 text-emerald-700" aria-hidden>
            <YesTag />
            <ArrowRight className="h-4 w-4" />
          </div>
        )}
        <div className={cn("flex items-start gap-1.5 pl-4 min-w-0", side && "sm:pl-0")}>
          <span className={cn("flex items-center gap-1 text-emerald-700 pt-2", side && "sm:hidden")} aria-hidden>
            <CornerDownRight className="h-4 w-4" />
            <YesTag />
          </span>
          <span className="sr-only">If yes:</span>
          <div className="flex-1 min-w-0">
            <FlowStep node={node.yes} nested />
          </div>
        </div>
      </div>
      {/* No: continue down the spine */}
      <div className={cn("flex flex-col items-center py-1", side && "sm:w-[15rem]")} aria-hidden>
        <span className="h-3 w-0.5 bg-rose-300" />
        <span className="flex items-center gap-1">
          <NoTag />
          <ArrowDown className="h-4 w-4 text-rose-600" />
        </span>
      </div>
      <span className="sr-only">If no:</span>
      <FlowStep node={node.no} nested={nested} />
    </div>
  );
}

function Flow({ d }: { d: Extract<Diagram, { type: "flow" }> }) {
  return (
    <div className="space-y-1" data-testid="diagram-flow">
      <div className="sm:w-[15rem] flex flex-col items-center">
        <div className="rounded-full bg-primary text-primary-foreground px-4 py-2 text-sm font-medium text-center inline-flex items-center gap-2 max-w-full">
          <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden />
          <span>
            <span className="block">
              <Mixed text={d.start} />
            </span>
            {d.startArabic && (
              <span dir="rtl" lang="ar" className="block font-quran text-xl leading-snug">
                {d.startArabic}
              </span>
            )}
          </span>
        </div>
        <span className="h-3 w-0.5 bg-primary/40" aria-hidden />
        <ArrowDown className="h-4 w-4 text-primary/60 -mt-1" aria-hidden />
      </div>
      <FlowStep node={d.node} />
      {d.notes && d.notes.length > 0 && (
        <ul className="pt-2 space-y-1">
          {d.notes.map((n, i) => (
            <li key={i} className="text-[13px] text-muted-foreground leading-relaxed">
              <Mixed text={n} arabicClass="text-[1.4em] text-foreground" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mind map: the topic in the middle, coloured branches around it (left and
// right on wide screens, stacked under it on phones), joined by curves.
// ---------------------------------------------------------------------------

function BranchCard({ b, innerRef }: { b: MindBranch; innerRef: (el: HTMLDivElement | null) => void }) {
  const color = toneColor(b.tone);
  return (
    <div ref={innerRef} className="relative z-[1] rounded-xl border-2 bg-background p-3 space-y-1.5" style={{ borderColor: color }} data-testid="mindmap-branch">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold" style={{ color }}>
          {b.label}
        </p>
        {b.arabic && (
          <span dir="rtl" lang="ar" className="font-quran text-base shrink-0" style={{ color }}>
            {b.arabic}
          </span>
        )}
      </div>
      <ul className="space-y-1">
        {b.leaves.map((l, i) => (
          <li key={i} className="flex items-baseline gap-2 text-xs leading-relaxed">
            <span className="h-1.5 w-1.5 rounded-full shrink-0 -translate-y-0.5" style={{ background: color }} aria-hidden />
            <span className="flex-1 min-w-0">
              <Mixed text={l.t} />
            </span>
            {l.a && (
              <span dir="rtl" lang="ar" className="font-quran text-lg leading-tight text-foreground shrink-0">
                {l.a}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MindMap({ d }: { d: Extract<Diagram, { type: "mindmap" }> }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [wide, setWide] = useState(false);
  const [paths, setPaths] = useState<Array<{ d: string; color: string }>>([]);

  const half = Math.ceil(d.branches.length / 2);
  const right = d.branches.slice(0, half).map((b, i) => ({ b, i }));
  const left = d.branches.slice(half).map((b, i) => ({ b, i: i + half }));

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const isWide = box.clientWidth >= 640;
      if (isWide !== wide) {
        setWide(isWide); // re-render with the other layout, then measure again
        return;
      }
      const c = centerRef.current;
      if (!c) return;
      const B = box.getBoundingClientRect();
      const C = c.getBoundingClientRect();
      const next: Array<{ d: string; color: string }> = [];
      d.branches.forEach((b, i) => {
        const el = cardRefs.current[i];
        if (!el) return;
        const R = el.getBoundingClientRect();
        const ey = R.top + R.height / 2 - B.top;
        if (isWide) {
          const onRight = R.left > C.right - 1;
          const sx = (onRight ? C.right : C.left) - B.left;
          const sy = C.top + C.height / 2 - B.top;
          const ex = (onRight ? R.left : R.right) - B.left;
          const k = (ex - sx) * 0.5;
          next.push({ d: `M ${sx} ${sy} C ${sx + k} ${sy}, ${ex - k} ${ey}, ${ex} ${ey}`, color: toneColor(b.tone) });
        } else {
          const sx = 14;
          const sy = C.bottom - B.top;
          const ex = R.left - B.left;
          next.push({ d: `M ${sx} ${sy} L ${sx} ${ey - 10} Q ${sx} ${ey} ${sx + 10} ${ey} L ${ex} ${ey}`, color: toneColor(b.tone) });
        }
      });
      setPaths(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [d, wide]);

  const center = (
    <div ref={centerRef} className="relative z-[1] rounded-2xl bg-primary text-primary-foreground px-4 py-3 text-center shadow-sm" data-testid="mindmap-center">
      <p className="font-serif text-lg leading-tight">{d.center}</p>
      {d.centerArabic && (
        <p dir="rtl" lang="ar" className="font-quran text-xl text-accent leading-snug">
          {d.centerArabic}
        </p>
      )}
    </div>
  );
  const card = (b: MindBranch, i: number) => <BranchCard key={i} b={b} innerRef={(el) => (cardRefs.current[i] = el)} />;

  return (
    <div ref={boxRef} className="relative" data-testid="diagram-mindmap">
      <svg className="absolute inset-0 h-full w-full pointer-events-none overflow-visible" aria-hidden>
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill="none" stroke={p.color} strokeWidth={2.5} strokeLinecap="round" opacity={0.75} />
        ))}
      </svg>
      {wide ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(8rem,11rem)_minmax(0,1fr)] gap-x-10 items-center">
          <div className="space-y-3">{left.map(({ b, i }) => card(b, i))}</div>
          {center}
          <div className="space-y-3">{right.map(({ b, i }) => card(b, i))}</div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="w-fit max-w-full">{center}</div>
          <div className="space-y-3 pl-8">{d.branches.map((b, i) => card(b, i))}</div>
        </div>
      )}
    </div>
  );
}

export function LessonDiagram({ diagram }: { diagram: Diagram }) {
  return diagram.type === "flow" ? <Flow d={diagram} /> : <MindMap d={diagram} />;
}
