import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { ChevronDown, HeartHandshake } from "lucide-react";
import { sectionOf } from "@/components/section-tabs";
import { cn } from "@/lib/utils";

// The hadith about the one who struggles with the Quran, shown where people recite, so that finding it
// hard reads as something rewarded rather than something to be ashamed of.
// Arabic: Sahih Muslim 798 (also al-Bukhari 4937 with close wording). English: our own plain rendering.
const ARABIC = "الْمَاهِرُ بِالْقُرْآنِ مَعَ السَّفَرَةِ الْكِرَامِ الْبَرَرَةِ، وَالَّذِي يَقْرَأُ الْقُرْآنَ وَيَتَتَعْتَعُ فِيهِ، وَهُوَ عَلَيْهِ شَاقٌّ، لَهُ أَجْرَانِ";
const ENGLISH =
  "The one who is skilled in the Quran will be with the noble, righteous scribes (the angels). And the one who recites the Quran, stumbling over it, finding it hard, will have two rewards.";
const SOURCE_URL = "https://sunnah.com/muslim:798a";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

// a plain Arabic text face: the Quran font draws the Arabic comma as a verse marker
const ARABIC_FONT = { fontFamily: "'Scheherazade New', 'Amiri', 'Noto Naskh Arabic', 'Geeza Pro', serif" };

function Body({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <p
        dir="rtl"
        lang="ar"
        style={ARABIC_FONT}
        className={cn("text-primary text-right", compact ? "text-[15px] leading-[1.75]" : "text-[17px] leading-[1.9]")}
        data-testid="reward-arabic"
      >
        {ARABIC}
      </p>
      <p className={cn("leading-relaxed text-foreground/85", compact ? "text-[11.5px]" : "text-[12.5px]")}>“{ENGLISH}”</p>
      <p className="text-[11px] text-muted-foreground">
        The Prophet ﷺ ·{" "}
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          Sahih Muslim 798
        </a>
      </p>
      {!compact && (
        <p className="text-[11.5px] leading-snug text-muted-foreground border-t pt-2">
          One reward for reciting, one for the effort. Every hesitation here is part of the work, so keep going.
        </p>
      )}
    </>
  );
}

// One layout for every Recitation practice tab, so the tabs never move when switching:
// from 1280px wide, the hadith, the tabs and the page form one centred block.
const inSection = (loc: string) => sectionOf(loc)?.id === "recitation";

/**
 * Wraps the tab bar and the page. On the Recitation practice tabs, wide screens get the hadith in a
 * column on the left, its top level with the tabs.
 */
export function RewardReminderFrame({ top, children }: { top: ReactNode; children: ReactNode }) {
  const [location] = useLocation();
  if (!inSection(location))
    return (
      <>
        {top}
        {children}
      </>
    );
  return (
    <div className="flex-1 w-full flex flex-col xl:grid xl:grid-cols-[256px_minmax(0,1fr)] xl:gap-4 xl:max-w-[1240px] xl:mx-auto xl:px-4">
      <aside aria-label="If reciting is hard for you" className="hidden xl:block pt-4" data-testid="reward-reminder-side">
        <div className="sticky top-4 mt-[26px] rounded-2xl border border-accent/40 bg-accent/10 p-4 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground/70 flex items-center gap-1.5">
            <HeartHandshake className="h-3.5 w-3.5 text-accent" aria-hidden /> If it's hard for you
          </p>
          <Body />
        </div>
      </aside>
      <div className="min-w-0 flex flex-col flex-1">
        {top}
        {children}
      </div>
    </div>
  );
}

/** Where there's no room for the column: a short note at the top of the page that opens. */
export function RewardReminderInline() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  if (!inSection(location)) return null;
  return (
    <div className="xl:hidden w-full max-w-3xl mx-auto px-4 pt-3" data-testid="reward-reminder-inline">
      <div className="rounded-2xl border border-accent/40 bg-accent/10">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn("w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2 text-left text-sm rounded-2xl", FOCUS_RING)}
          data-testid="button-reward-reminder"
        >
          <HeartHandshake className="h-4 w-4 text-accent shrink-0" aria-hidden />
          <span className="flex-1">
            <strong className="font-medium">Finding it hard?</strong> <span className="text-muted-foreground">You get two rewards.</span>
          </span>
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open && (
          <div className="px-3.5 pb-3.5 space-y-2">
            <Body />
          </div>
        )}
      </div>
    </div>
  );
}
