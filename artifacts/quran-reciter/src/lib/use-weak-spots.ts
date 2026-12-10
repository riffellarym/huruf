import { useEffect, useMemo, useState } from "react";
import { LOG_CHANGED_EVENT, loadLog, type LogEntry } from "@/lib/mistake-log";
import { findPatterns } from "@/lib/patterns";
import { PLANS_CHANGED_EVENT, loadPlans, type PlanProgress } from "@/lib/practice-plans";

/** The mistake log, the patterns found in it, and the practice plans' progress, kept up to date. */
export function useWeakSpots() {
  const [log, setLog] = useState<LogEntry[]>(loadLog);
  const [plans, setPlans] = useState<Record<string, PlanProgress>>(loadPlans);
  useEffect(() => {
    const onLog = () => setLog(loadLog());
    const onPlans = () => setPlans(loadPlans());
    const onStorage = () => {
      onLog();
      onPlans();
    };
    window.addEventListener(LOG_CHANGED_EVENT, onLog);
    window.addEventListener(PLANS_CHANGED_EVENT, onPlans);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(LOG_CHANGED_EVENT, onLog);
      window.removeEventListener(PLANS_CHANGED_EVENT, onPlans);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const patterns = useMemo(() => findPatterns(log), [log]);
  return { log, plans, patterns };
}
