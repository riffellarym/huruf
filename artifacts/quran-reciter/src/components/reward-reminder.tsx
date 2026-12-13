import { useLocation } from "wouter";
import { HeartHandshake } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
        className={cn("text-primary text-right", compact ? "text-[15px] leading-[1.75]" : "text-[21px] leading-[1.9]")}
        data-testid="reward-arabic"
      >
        {ARABIC}
      </p>
      <p className={cn("leading-relaxed text-foreground/85", compact ? "text-[11.5px]" : "text-sm")}>“{ENGLISH}”</p>
      <p className="text-[11px] text-muted-foreground">
        The Prophet ﷺ ·{" "}
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          Sahih Muslim 798
        </a>
      </p>
      {!compact && (
        <p className="text-[13px] leading-snug text-muted-foreground border-t pt-2.5">
          What it means: you get one reward for reciting and another for the effort it takes you. Every hesitation is part of the work, so keep going.
        </p>
      )}
    </>
  );
}

/** "If it's difficult for you": a button that opens the hadith in a modal. */
export function HadithButton({ className }: { className?: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            "min-h-[40px] px-3.5 rounded-full border border-accent/50 bg-accent/10 text-sm inline-flex items-center gap-2 hover:bg-accent/20 transition-colors",
            FOCUS_RING,
            className,
          )}
          data-testid="button-reward-reminder"
        >
          <HeartHandshake className="h-4 w-4 text-accent" aria-hidden />
          If it's difficult for you
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md" data-testid="reward-modal">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HeartHandshake className="h-5 w-5 text-accent" aria-hidden /> If it's difficult for you
          </DialogTitle>
          <DialogDescription>The Prophet ﷺ said about the one who finds the Quran hard:</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Body />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Ayah practice shows the button in its own top row (beside Surah order); the other tabs get it above the page,
// lined up with the page's content.
const WIDTH: Record<string, string> = {
  "/page": "max-w-6xl",
  "/drills": "max-w-2xl",
  "/challenges": "max-w-2xl",
};

export function RewardReminderButton() {
  const [location] = useLocation();
  if (sectionOf(location)?.id !== "recitation" || location === "/") return null;
  return (
    <div className={cn("w-full mx-auto px-4 pt-3", WIDTH[location] ?? (location.startsWith("/drills/") ? "max-w-2xl" : "max-w-3xl"))} data-testid="reward-reminder">
      <HadithButton />
    </div>
  );
}
