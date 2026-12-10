import { useCallback, useEffect, useState } from "react";

/** Which model gives recitation feedback, chosen by the learner and kept on this device. */
export type AnalysisModel = "accurate" | "fast";

export const ANALYSIS_MODELS: Record<AnalysisModel, { label: string; note: string; engine: "muaalem" | "hisn" }> = {
  accurate: {
    label: "Accurate",
    note: "Fewer wrong flags; takes a few seconds longer.",
    engine: "muaalem",
  },
  fast: {
    label: "Fast",
    note: "Feedback almost at once; flags correct words more often.",
    engine: "hisn",
  },
};

const KEY = "huruf.analysisModel";
const EVENT = "huruf:analysis-model";

export function getAnalysisModel(): AnalysisModel {
  try {
    const v = localStorage.getItem(KEY);
    return v === "fast" || v === "accurate" ? v : "accurate";
  } catch {
    return "accurate";
  }
}

/** The model name to send with POST /api/analyze. */
export function analysisEngine(): "muaalem" | "hisn" {
  return ANALYSIS_MODELS[getAnalysisModel()].engine;
}

// Saved by the AI reports page when an admin signs in. It keeps it in sessionStorage (this
// tab only), so sign in there and keep practising in the same tab.
const ADMIN_KEY = "huruf.adminKey";

function adminKey(): string {
  try {
    return sessionStorage.getItem(ADMIN_KEY) || localStorage.getItem(ADMIN_KEY) || "";
  } catch {
    return "";
  }
}

/** True when this tab has the admin key (signed in on the AI reports page). */
export function hasAdminKey(): boolean {
  return adminKey() !== "";
}

/** Extra fields for POST /api/analyze: the chosen model, and on an admin's device the
 * "what the model heard" view (the server checks the key). */
export function analysisOptions(): { engine: "muaalem" | "hisn"; inspect?: true } {
  return adminKey() ? { engine: analysisEngine(), inspect: true } : { engine: analysisEngine() };
}

export function analysisHeaders(): Record<string, string> {
  const key = adminKey();
  return key ? { "Content-Type": "application/json", "x-admin-key": key } : { "Content-Type": "application/json" };
}

export function useAnalysisModel(): [AnalysisModel, (m: AnalysisModel) => void] {
  const [model, setModel] = useState<AnalysisModel>(getAnalysisModel);
  useEffect(() => {
    const sync = () => setModel(getAnalysisModel());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const set = useCallback((m: AnalysisModel) => {
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* private mode: keep it for this page only */
    }
    setModel(m);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [model, set];
}
