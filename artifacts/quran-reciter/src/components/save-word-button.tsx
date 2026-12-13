import { useEffect, useState } from "react";
import { BookmarkCheck, BookmarkPlus } from "lucide-react";
import type { VerseWord } from "@workspace/api-client-react";
import { VOCAB_CHANGED, addWord, hasWord, loadVocab, vocabId } from "@/lib/vocab";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Saves a tapped word (with its meaning and audio) to the learner's word basket. */
export function SaveWordButton({ verseKey, word }: { verseKey: string; word: VerseWord }) {
  const id = vocabId(verseKey, word.position);
  const check = () => hasWord(id) || loadVocab().some((w) => w.word === word.textUthmani);
  const [saved, setSaved] = useState(check);
  useEffect(() => {
    setSaved(check());
    const on = () => setSaved(check());
    window.addEventListener(VOCAB_CHANGED, on);
    return () => window.removeEventListener(VOCAB_CHANGED, on);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!word.translation) return null;
  return (
    <button
      type="button"
      disabled={saved}
      onClick={() => {
        addWord({ verseKey, position: word.position, word: word.textUthmani, mushaf: word.textMushaf, meaning: word.translation, translit: word.transliteration, audioUrl: word.audioUrl });
        setSaved(true);
      }}
      aria-label={saved ? "Saved to My words" : "Save word to My words"}
      title={saved ? "In My words" : "Save to My words"}
      data-testid="button-save-word"
      className={cn(
        "h-11 shrink-0 px-3 rounded-full border text-xs inline-flex items-center gap-1.5",
        saved ? "border-emerald-300/50 text-emerald-200" : "border-accent/50 text-accent hover:bg-accent/10",
        FOCUS_RING,
      )}
    >
      {saved ? <BookmarkCheck className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />}
      <span className="hidden sm:inline">{saved ? "Saved" : "Save word"}</span>
    </button>
  );
}
