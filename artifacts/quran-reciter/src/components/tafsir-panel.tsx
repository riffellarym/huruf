import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpenText, ChevronDown, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface Tafsir {
  verseKey: string;
  lang: "en" | "ar";
  name: string;
  blocks: Array<{ heading: boolean; text: string }>;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** The explanation of an ayah, loaded when the learner opens it. */
export function TafsirPanel({ verseKey }: { verseKey: string }) {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<"en" | "ar">("en");
  const [all, setAll] = useState(false);
  const q = useQuery({
    queryKey: ["tafsir", verseKey, lang],
    queryFn: async () => {
      const r = await fetch(`${import.meta.env.BASE_URL}api/tafsir/${encodeURIComponent(verseKey)}?lang=${lang}`);
      const body = (await r.json().catch(() => ({}))) as Tafsir & { error?: string };
      if (!r.ok) throw new Error(body.error ?? "Tafsir isn't available right now.");
      return body;
    },
    enabled: open,
    staleTime: Infinity,
    retry: 1,
  });
  const blocks = q.data?.blocks ?? [];
  const shown = all ? blocks : blocks.slice(0, 3);

  return (
    <div className="rounded-2xl border bg-card/80" data-testid="tafsir-panel">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn("w-full min-h-[48px] px-4 py-2 flex items-center gap-2 text-left text-sm rounded-2xl", FOCUS_RING)}
        data-testid="button-tafsir"
      >
        <BookOpenText className="h-4 w-4 text-primary shrink-0" aria-hidden />
        <span className="flex-1">
          <strong className="font-medium">Tafsir</strong> <span className="text-muted-foreground">· what this ayah explains</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          <div role="tablist" aria-label="Tafsir language" className="inline-flex rounded-xl bg-muted p-1">
            {(
              [
                ["en", "English"],
                ["ar", "العربية"],
              ] as const
            ).map(([l, label]) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={lang === l}
                onClick={() => {
                  setLang(l);
                  setAll(false);
                }}
                className={cn("min-h-9 px-3 rounded-lg text-xs", lang === l ? "bg-card shadow-sm font-medium" : "text-muted-foreground", FOCUS_RING)}
                data-testid={`tafsir-lang-${l}`}
              >
                {label}
              </button>
            ))}
          </div>
          {q.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading the tafsir…</p>
          ) : q.isError ? (
            <p className="text-sm text-destructive" data-testid="tafsir-error">{(q.error as Error).message}</p>
          ) : blocks.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="tafsir-empty">
              This tafsir explains this ayah together with the ayah before it. Open the previous ayah to read it.
            </p>
          ) : (
            <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="space-y-2" data-testid="tafsir-text">
              {shown.map((b, i) =>
                b.heading ? (
                  <p key={i} className="font-medium text-sm text-primary">{b.text}</p>
                ) : (
                  <p key={i} className={cn("leading-relaxed text-foreground/90", lang === "ar" ? "text-[17px] leading-loose" : "text-sm")} style={lang === "ar" ? { fontFamily: "'Scheherazade New', 'Amiri', 'Noto Naskh Arabic', serif" } : undefined}>
                    {b.text}
                  </p>
                ),
              )}
              {blocks.length > 3 && (
                <button type="button" onClick={() => setAll((a) => !a)} className={cn("text-xs text-primary underline underline-offset-2", FOCUS_RING)} data-testid="tafsir-more">
                  {all ? "Show less" : `Read the rest (${blocks.length - 3} more paragraphs)`}
                </button>
              )}
              <p className="text-[11px] text-muted-foreground pt-1" dir="ltr">Source: {q.data?.name}, via Quran Foundation</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
