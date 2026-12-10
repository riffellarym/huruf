// Practice plans for the weak spots: each recommendation becomes an ordered checklist
// (learn → drill → practise → recite again), with its progress kept on this device.
import type { LogEntry } from "@/lib/mistake-log";
import type { Recommendation } from "@/lib/patterns";

export type PlanStepKind = "lesson" | "drill" | "do" | "recite";

export interface PlanStep {
  id: string;
  kind: PlanStepKind;
  label: string;
  href?: string;
  verseKey?: string;
}

export interface PlanProgress {
  startedAt: string;
  done: string[];
  completedAt?: string;
}

export type PlanState = "not_started" | "in_progress" | "completed";

export interface PlanStatus {
  state: PlanState;
  done: Set<string>;
  doneCount: number;
  total: number;
  completedAt?: string;
}

const KEY = "huruf.practicePlans";
export const PLANS_CHANGED_EVENT = "huruf:plans-changed";

// Text steps that only point at a link step already in the plan
const COVERED_BY_LINKS = /^(Open both letters|Re-recite|Do the qalqalah drills)/i;

export function planSteps(r: Recommendation): PlanStep[] {
  const lessons: PlanStep[] = [];
  const drills: PlanStep[] = [];
  const recite: PlanStep[] = [];
  for (const l of r.links) {
    const verse = /^\/\?verse=([\d:]+)/.exec(l.href)?.[1];
    if (verse) recite.push({ id: `recite-${verse}`, kind: "recite", label: `Recite ${verse} again`, href: l.href, verseKey: verse });
    else if (l.href.startsWith("/drills/")) drills.push({ id: `drill-${l.href}`, kind: "drill", label: l.label.replace(/^Drill: /, ""), href: l.href });
    else lessons.push({ id: `lesson-${l.href}`, kind: "lesson", label: l.label.replace(/^Lesson: /, ""), href: l.href });
  }
  const hasLinks = r.links.length > 0;
  const practise = r.steps
    .filter((t) => !(hasLinks && COVERED_BY_LINKS.test(t)))
    .map((t, i): PlanStep => ({ id: `do-${i}`, kind: "do", label: t }));
  return [...lessons, ...drills, ...practise, ...recite];
}

export function loadPlans(): Record<string, PlanProgress> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Record<string, PlanProgress>) : {};
  } catch {
    return {};
  }
}

function savePlans(plans: Record<string, PlanProgress>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(plans));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(PLANS_CHANGED_EVENT));
}

/** Done steps: ticked ones, plus recite steps for an ayah recorded since the plan started. */
export function planStatus(r: Recommendation, progress: PlanProgress | undefined, log: LogEntry[]): PlanStatus {
  const steps = planSteps(r);
  const done = new Set(progress?.done ?? []);
  if (progress) {
    for (const s of steps) {
      if (s.kind === "recite" && log.some((e) => e.verseKey === s.verseKey && e.at > progress.startedAt)) done.add(s.id);
    }
  }
  const doneCount = steps.filter((s) => done.has(s.id)).length;
  const total = steps.length;
  const state: PlanState = !progress ? "not_started" : doneCount >= total && total > 0 ? "completed" : "in_progress";
  return { state, done, doneCount, total, completedAt: progress?.completedAt };
}

export function startPlan(id: string) {
  const plans = loadPlans();
  if (!plans[id]) {
    plans[id] = { startedAt: new Date().toISOString(), done: [] };
    savePlans(plans);
  }
}

export function setStepDone(id: string, stepId: string, on: boolean) {
  const plans = loadPlans();
  const p = plans[id] ?? { startedAt: new Date().toISOString(), done: [] };
  const done = new Set(p.done);
  if (on) done.add(stepId);
  else done.delete(stepId);
  plans[id] = { ...p, done: [...done] };
  savePlans(plans);
}

export function markCompleted(id: string, on: boolean) {
  const plans = loadPlans();
  const p = plans[id];
  if (!p) return;
  if (on === Boolean(p.completedAt)) return;
  plans[id] = { ...p, completedAt: on ? new Date().toISOString() : undefined };
  savePlans(plans);
}

export function restartPlan(id: string) {
  const plans = loadPlans();
  plans[id] = { startedAt: new Date().toISOString(), done: [] };
  savePlans(plans);
}

export const PLAN_STATE_LABEL: Record<PlanState, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
};
