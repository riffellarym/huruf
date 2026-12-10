import { useId } from "react";
import { cn } from "@/lib/utils";
import { ANALYSIS_MODELS, useAnalysisModel, type AnalysisModel } from "@/lib/analysis-model";

/** Accurate / Fast choice for recitation feedback. */
export function AnalysisModelSetting({ className }: { className?: string }) {
  const [model, setModel] = useAnalysisModel();
  const name = useId();
  return (
    <fieldset className={cn("space-y-1.5", className)} data-testid="analysis-model-setting">
      <legend className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground font-medium mb-1.5">
        Feedback
      </legend>
      <div className="grid grid-cols-2 gap-1 rounded-xl border bg-background/70 p-1">
        {(Object.keys(ANALYSIS_MODELS) as AnalysisModel[]).map((m) => (
          <label
            key={m}
            className={cn(
              "cursor-pointer rounded-lg px-2 py-1.5 text-center text-xs font-medium transition-colors",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
              model === m ? "bg-primary text-primary-foreground" : "text-foreground/80 hover:bg-secondary",
            )}
          >
            <input
              type="radio"
              name={name}
              value={m}
              checked={model === m}
              onChange={() => setModel(m)}
              className="sr-only"
              data-testid={`radio-analysis-${m}`}
            />
            {ANALYSIS_MODELS[m].label}
          </label>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-muted-foreground" aria-live="polite">
        {ANALYSIS_MODELS[model].note}
      </p>
    </fieldset>
  );
}
