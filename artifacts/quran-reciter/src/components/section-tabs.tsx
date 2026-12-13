import { useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { BookMarked, BookOpen, FileText, GraduationCap, Languages, Mountain, Sparkles, Target, Trophy, type LucideIcon } from "lucide-react";
import { useInboxCounts } from "@/lib/inbox";
import { cn } from "@/lib/utils";

// Pages grouped as tabs of one page. Each tab keeps its own address, so links and bookmarks still work.
interface Tab {
  href: string;
  label: string;
  icon: LucideIcon;
  match: (loc: string) => boolean;
  tag?: string;
  count?: "newAnswers";
}
export interface Section {
  id: string;
  title: string;
  tabs: Tab[];
}

export const SECTIONS: Section[] = [
  {
    id: "recitation",
    title: "Recitation practice",
    tabs: [
      { href: "/", label: "Ayah practice", icon: BookOpen, match: (l) => l === "/" },
      { href: "/page", label: "Page practice", icon: FileText, match: (l) => l === "/page", tag: "Exp" },
      { href: "/drills", label: "Practice a rule", icon: Sparkles, match: (l) => l === "/drills" || l.startsWith("/drills/") },
      { href: "/challenges", label: "Challenges", icon: Mountain, match: (l) => l === "/challenges" },
    ],
  },
  {
    id: "learn",
    title: "Learn",
    tabs: [
      { href: "/alphabet", label: "Arabic letters", icon: Languages, match: (l) => l === "/alphabet" || l.startsWith("/alphabet/") },
      { href: "/lessons", label: "Tajweed lessons", icon: BookMarked, match: (l) => l === "/lessons" || l.startsWith("/lessons/") || l === "/letters" },
    ],
  },
  {
    id: "progress",
    title: "My progress",
    tabs: [
      { href: "/insights", label: "Weak spots", icon: Target, match: (l) => l === "/insights" || l.startsWith("/insights/") },
      {
        href: "/reviews",
        label: "Corrections",
        icon: GraduationCap,
        // a teacher correcting (?k=) isn't in the learner's progress
        match: (l) => l === "/reviews" || (l.startsWith("/review/") && !window.location.search.includes("k=")),
        count: "newAnswers",
      },
      { href: "/achievements", label: "Achievements", icon: Trophy, match: (l) => l === "/achievements" },
    ],
  },
];

export const sectionOf = (loc: string) => SECTIONS.find((s) => s.tabs.some((t) => t.match(loc)));

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function SectionTabs() {
  const [location] = useLocation();
  const counts = useInboxCounts();
  const section = sectionOf(location);
  const bar = useRef<HTMLDivElement>(null);
  // on narrow screens, bring the current tab into view
  useEffect(() => {
    const el = bar.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (el && bar.current) bar.current.scrollTo({ left: el.offsetLeft - 8, behavior: "auto" });
  }, [location]);
  if (!section) return null;
  return (
    <nav aria-label={section.title} className="w-full max-w-3xl mx-auto px-4 pt-4" data-testid={`section-${section.id}`}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground mb-2">{section.title}</p>
      <div ref={bar} className="relative flex gap-1 overflow-x-auto rounded-2xl border bg-card/80 p-1 [scrollbar-width:none]">
        {section.tabs.map((t) => {
          const active = t.match(location);
          const n = t.count ? counts[t.count] : 0;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              data-testid={`tab-${t.href.replace(/\//g, "") || "ayah"}`}
              className={cn(
                "shrink-0 min-h-[40px] px-3.5 rounded-xl text-sm inline-flex items-center gap-2 whitespace-nowrap transition-colors",
                active ? "bg-primary text-primary-foreground font-medium shadow-sm" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                FOCUS_RING,
              )}
            >
              <t.icon className={cn("h-4 w-4", active ? "text-accent" : "")} aria-hidden />
              {t.label}
              {t.tag && (
                <span className={cn("rounded-full px-1.5 text-[9px] font-semibold uppercase tracking-wider", active ? "bg-accent/30" : "bg-accent/20 text-foreground")}>
                  {t.tag}
                </span>
              )}
              {n > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-accent text-accent-foreground text-[11px] font-semibold grid place-items-center" aria-label={`${n} new`} data-testid="tab-count">
                  {n}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
