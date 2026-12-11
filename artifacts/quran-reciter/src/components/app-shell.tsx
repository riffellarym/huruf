import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  BookOpen,
  Sparkles,
  Mountain,
  BookMarked,
  Languages,
  FileText,
  Moon,
  Menu,
  X,
  Award,
  Target,
  FlaskConical,
  GraduationCap,
  School,
  UserCircle2,
  MessageCircle,
  ClipboardList,
} from "lucide-react";
import { ROLE_LABEL, useAuth } from "@/lib/auth";
import { useInboxCounts } from "@/lib/inbox";
import { cn } from "@/lib/utils";
import { AnalysisModelSetting } from "@/components/analysis-model-setting";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: typeof BookOpen;
  badge?: string;
  match: (location: string) => boolean;
}

function CountBadge({ n, active }: { n: number; active?: boolean }) {
  if (!n) return null;
  return (
    <span
      className={cn(
        "ml-auto min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold grid place-items-center shrink-0",
        active ? "bg-accent text-accent-foreground" : "bg-accent text-accent-foreground",
      )}
      aria-label={`${n} new`}
      data-testid="nav-count"
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Ayah Practice",
    description: "Listen, recite & get feedback",
    icon: BookOpen,
    match: (loc) => loc === "/",
  },
  {
    href: "/alphabet",
    label: "Arabic letters",
    description: "Shapes, sounds, makharij, harakat",
    icon: Languages,
    match: (loc) => loc === "/alphabet" || loc.startsWith("/alphabet/"),
  },
  {
    href: "/lessons",
    label: "Tajweed lessons",
    description: "Rules, diagrams, letters & makharij",
    icon: BookMarked,
    match: (loc) => loc === "/lessons" || loc.startsWith("/lessons/"),
  },
  {
    href: "/drills",
    label: "Practice a Rule",
    description: "Curated tajweed drills",
    icon: Sparkles,
    match: (loc) => loc === "/drills" || loc.startsWith("/drills/"),
  },
  {
    href: "/challenges",
    label: "Challenges",
    description: "Hard words & verses to master",
    icon: Mountain,
    match: (loc) => loc === "/challenges",
  },
  {
    href: "/page",
    label: "Page Mode",
    description: "Full Mushaf waqf & ibtida",
    icon: FileText,
    badge: "Exp",
    match: (loc) => loc === "/page",
  },
  {
    href: "/khatm",
    label: "Ramadan Plan",
    description: "60 hizb · 604-page khatm",
    icon: Moon,
    match: (loc) => loc === "/khatm",
  },
  {
    href: "/track",
    label: "Learning track",
    description: "Ayat, letters, harakat, similar letters",
    icon: Award,
    match: (loc) => loc === "/track" || loc.startsWith("/track/"),
  },
  {
    href: "/insights",
    label: "My weak spots",
    description: "Your error patterns and exercises",
    icon: Target,
    match: (loc) => loc === "/insights" || loc.startsWith("/insights/"),
  },
  {
    href: "/reviews",
    label: "My corrections",
    description: "Answers from your teachers",
    icon: GraduationCap,
    match: (loc) => loc === "/reviews" || (loc.startsWith("/review/") && !window.location.search.includes("k=")),
  },
];

function AccountLinks({ location }: { location: string }) {
  const { user, accountsEnabled } = useAuth();
  const counts = useInboxCounts();
  if (!accountsEnabled) return null;
  const isTeacher = user?.role === "teacher" || user?.role === "admin";
  const row = (href: string, label: string, hint: string, Icon: typeof BookOpen, testid: string, count = 0) => {
    const active = location === href || (href === "/messages" && location.startsWith("/messages/"));
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        data-testid={testid}
        className={cn(
          "min-h-[48px] px-3.5 py-2 rounded-2xl flex items-center gap-3 transition-colors",
          active ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-secondary/80",
          FOCUS_RING,
        )}
      >
        <Icon className={cn("h-5 w-5 shrink-0", active ? "text-accent" : "text-primary/80")} aria-hidden />
        <span className="min-w-0">
          <span className="block text-sm font-medium leading-tight truncate">{label}</span>
          <span className={cn("block text-[11px] truncate", active ? "text-primary-foreground/75" : "text-muted-foreground")}>{hint}</span>
        </span>
        <CountBadge n={count} active={active} />
      </Link>
    );
  };
  return (
    <div className="px-3 pt-3 pb-1 border-t border-border/70 space-y-1">
      {user
        ? row("/account", user.name, `${ROLE_LABEL[user.role]} · progress saved`, UserCircle2, "nav-account")
        : row("/account", "Sign in", "Save your progress to an account", UserCircle2, "nav-account")}
      {user && row("/messages", "Messages", "Your teacher and classmates", MessageCircle, "nav-messages", counts.messages)}
      {isTeacher && row("/teacher/requests", "Correction requests", "Recordings to check", ClipboardList, "nav-requests", counts.waitingRequests)}
      {isTeacher && row("/teacher", "My classes", "Your students' progress", School, "nav-teacher")}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const counts = useInboxCounts();

  // Close mobile drawer whenever route changes
  useEffect(() => {
    setDrawerOpen(false);
  }, [location]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const activeNav = NAV_ITEMS.find((item) => item.match(location));

  const sidebarContent = (
    <div className="flex flex-col h-full bg-card/95 border-r border-border">
      {/* Brand */}
      <div className="px-5 pt-6 pb-5 border-b border-border/70 flex items-center justify-between gap-2">
        <Link href="/" className={cn("rounded-lg block", FOCUS_RING)}>
          <div className="flex items-baseline gap-2.5">
            <span
              className="font-serif text-[26px] leading-none tracking-[0.18em] text-primary"
              data-testid="text-app-name"
            >
              HURUF
            </span>
            <span className="font-quran text-2xl text-accent leading-none" aria-hidden>
              حروف
            </span>
          </div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground mt-1.5">
            Recitation practice studio
          </p>
        </Link>

        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation menu"
          data-testid="button-close-sidebar"
          className={cn(
            "lg:hidden h-11 w-11 shrink-0 grid place-items-center rounded-xl border border-border bg-background/70 text-foreground",
            FOCUS_RING,
          )}
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {/* Navigation modules */}
      <nav aria-label="HURUF features" className="flex-1 p-3 space-y-1.5 overflow-y-auto">
        <p className="px-3 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Modules
        </p>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.match(location);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              data-testid={`nav-${item.href === "/" ? "ayah" : item.href.slice(1)}`}
              className={cn(
                "min-h-[52px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 transition-colors",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-foreground hover:bg-secondary/80",
                FOCUS_RING,
              )}
            >
              <Icon
                className={cn(
                  "h-5 w-5 shrink-0",
                  active ? "text-accent" : "text-primary/80",
                )}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium leading-tight truncate">
                    {item.label}
                  </span>
                  {item.badge && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full leading-none",
                        active
                          ? "bg-accent text-accent-foreground"
                          : "bg-accent/20 text-foreground",
                      )}
                    >
                      <FlaskConical className="h-2.5 w-2.5" aria-hidden />
                      {item.badge}
                    </span>
                  )}
                </div>
                <p
                  className={cn(
                    "text-[11px] leading-snug truncate mt-0.5",
                    active ? "text-primary-foreground/75" : "text-muted-foreground",
                  )}
                >
                  {item.description}
                </p>
              </div>
              {item.href === "/reviews" && <CountBadge n={counts.newAnswers} active={active} />}
            </Link>
          );
        })}
      </nav>

      <AccountLinks location={location} />

      <div className="px-5 pt-4 border-t border-border/70">
        <AnalysisModelSetting />
      </div>

      {/* Footer attribution */}
      <div className="px-5 py-4 text-[11px] text-muted-foreground">
        Quran text and audio: Quran Foundation
      </div>
    </div>
  );

  return (
    <div className="paper-grain min-h-[100dvh] flex flex-col lg:flex-row">
      {/* Desktop persistent sidebar */}
      <aside
        className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-[100dvh]"
        data-testid="sidebar-desktop"
      >
        {sidebarContent}
      </aside>

      {/* Mobile top bar with sidebar toggle */}
      <header className="lg:hidden sticky top-0 z-30 bg-background/90 backdrop-blur border-b border-border/70 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            data-testid="button-open-sidebar"
            className={cn(
              "h-11 w-11 shrink-0 grid place-items-center rounded-xl border border-border bg-card text-foreground active:scale-95 transition-transform",
              FOCUS_RING,
            )}
          >
            <Menu className="h-5 w-5" aria-hidden />
          </button>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="font-serif text-[20px] leading-none tracking-[0.16em] text-primary">
                HURUF
              </span>
              {activeNav && (
                <span className="text-xs text-muted-foreground truncate">
                  · {activeNav.label}
                </span>
              )}
            </div>
          </div>
        </div>
        <span className="font-quran text-2xl text-accent leading-none shrink-0" aria-hidden>
          حروف
        </span>
      </header>

      {/* Mobile slide-over sidebar drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className="lg:hidden fixed inset-0 z-50 flex"
          data-testid="sidebar-mobile-drawer"
        >
          <div
            className="fixed inset-0 bg-foreground/45 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
            aria-hidden
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main page content */}
      <div className="flex-1 min-w-0 flex flex-col">{children}</div>
    </div>
  );
}
