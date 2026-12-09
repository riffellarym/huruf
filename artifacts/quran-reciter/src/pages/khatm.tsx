import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Moon,
  CheckCircle2,
  BookOpen,
  Bell,
  BellOff,
  Calendar,
  Plus,
  Trash2,
  Settings,
  AlertTriangle,
  Smartphone,
  Sparkles,
  Check,
} from "lucide-react";
import {
  computeKhatmSchedule,
  getLocalTodayIso,
  loadKhatmState,
  saveKhatmState,
  type KhatmPlanConfig,
  type KhatmState,
  type MushafBoundariesResult,
  type PageRef,
} from "@/lib/khatm-store";
import {
  disablePushReminders,
  enablePushReminders,
  isIosDevice,
  isStandalonePwa,
  syncPushTodayCompleted,
} from "@/lib/push-client";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

async function fetchBoundaries(): Promise<MushafBoundariesResult> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/mushaf/boundaries`);
  if (!res.ok) throw new Error("Failed to load Mushaf boundaries");
  return (await res.json()) as MushafBoundariesResult;
}

export default function KhatmPage() {
  const boundariesQ = useQuery({
    queryKey: ["mushaf-boundaries"],
    queryFn: fetchBoundaries,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 1,
  });

  const [state, setState] = useState<KhatmState>({ plan: null, readPages: {} });
  const [loaded, setLoaded] = useState(false);
  const [editingSetup, setEditingSetup] = useState(false);
  const [selectedDayNum, setSelectedDayNum] = useState<number | null>(null);

  // Setup form state
  const [startDate, setStartDate] = useState(getLocalTodayIso());
  const [days, setDays] = useState<29 | 30>(30);
  const [khatms, setKhatms] = useState<1 | 2>(1);
  const [splitByPrayers, setSplitByPrayers] = useState(false);
  const [reminderTimes, setReminderTimes] = useState<string[]>(["07:00"]);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [eveningNudge, setEveningNudge] = useState(true);
  const [reminderStatus, setReminderStatus] = useState<string | null>(null);
  const [savingReminders, setSavingReminders] = useState(false);

  const showIosInstallHint = useMemo(() => isIosDevice() && !isStandalonePwa(), []);

  useEffect(() => {
    loadKhatmState().then((s) => {
      setState(s);
      if (s.plan) {
        setStartDate(s.plan.startDate);
        setDays(s.plan.days);
        setKhatms(s.plan.khatms);
        setSplitByPrayers(s.plan.splitByPrayers);
        setReminderTimes(s.plan.reminderTimes.length > 0 ? s.plan.reminderTimes : ["07:00"]);
        setRemindersEnabled(s.plan.remindersEnabled);
        setEveningNudge(s.plan.eveningNudge);
      }
      setLoaded(true);
    });
  }, []);

  const persistState = useCallback(async (next: KhatmState) => {
    setState(next);
    await saveKhatmState(next);
  }, []);

  const summary = useMemo(() => {
    if (!state.plan) return null;
    return computeKhatmSchedule(
      state.plan,
      state.readPages,
      boundariesQ.data?.hizbs ?? [],
    );
  }, [state.plan, state.readPages, boundariesQ.data]);

  const activeDay = useMemo(() => {
    if (!summary) return null;
    if (selectedDayNum !== null) {
      return summary.days.find((d) => d.dayNumber === selectedDayNum) ?? summary.todaySchedule;
    }
    return summary.todaySchedule;
  }, [summary, selectedDayNum]);

  const handleTogglePage = async (pageRef: PageRef) => {
    const nextRead = { ...state.readPages };
    if (nextRead[pageRef.key]) {
      delete nextRead[pageRef.key];
    } else {
      nextRead[pageRef.key] = Date.now();
    }
    const nextState: KhatmState = { ...state, readPages: nextRead };
    await persistState(nextState);

    // Sync today's completion status to push server (only endpoint + date, zero PII)
    if (state.plan?.remindersEnabled && state.plan.pushEndpoint && summary) {
      const todayAllDone = summary.todaySchedule.pages.every((p) => Boolean(nextRead[p.key]));
      void syncPushTodayCompleted(
        state.plan.pushEndpoint,
        todayAllDone ? getLocalTodayIso() : null,
      );
    }
  };

  const handleMarkDayRead = async (pages: PageRef[]) => {
    const nextRead = { ...state.readPages };
    const now = Date.now();
    for (const p of pages) {
      nextRead[p.key] = now;
    }
    const nextState: KhatmState = { ...state, readPages: nextRead };
    await persistState(nextState);

    if (state.plan?.remindersEnabled && state.plan.pushEndpoint && summary) {
      const todayAllDone = summary.todaySchedule.pages.every((p) => Boolean(nextRead[p.key]));
      void syncPushTodayCompleted(
        state.plan.pushEndpoint,
        todayAllDone ? getLocalTodayIso() : null,
      );
    }
  };

  const handleApplyCatchUp = async () => {
    if (!state.plan || !summary?.catchUpOffer) return;
    const nextPlan: KhatmPlanConfig = {
      ...state.plan,
      customDayQuotas: summary.catchUpOffer.proposedQuotas,
    };
    await persistState({ ...state, plan: nextPlan });
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setReminderStatus(null);
    setSavingReminders(true);

    const cleanTimes = reminderTimes.filter((t) => /^\d{2}:\d{2}$/.test(t));
    const finalTimes = cleanTimes.length > 0 ? cleanTimes : ["07:00"];
    let pushEndpoint = state.plan?.pushEndpoint ?? null;
    let finalRemindersEnabled = remindersEnabled;

    if (remindersEnabled) {
      const res = await enablePushReminders({
        reminderTimes: finalTimes,
        eveningNudge,
        todayCompletedDate: null,
      });
      if (res.ok) {
        pushEndpoint = res.endpoint;
        setReminderStatus("Reminders enabled on this device.");
      } else {
        finalRemindersEnabled = false;
        setRemindersEnabled(false);
        setReminderStatus(res.error);
      }
    } else if (state.plan?.pushEndpoint) {
      await disablePushReminders(state.plan.pushEndpoint);
      pushEndpoint = null;
    }

    const nextPlan: KhatmPlanConfig = {
      startDate,
      days,
      khatms,
      splitByPrayers,
      reminderTimes: finalTimes,
      remindersEnabled: finalRemindersEnabled,
      eveningNudge,
      pushEndpoint,
      // Reset custom quotas if core duration/goal changed
      customDayQuotas:
        state.plan && state.plan.days === days && state.plan.khatms === khatms
          ? state.plan.customDayQuotas
          : undefined,
    };

    await persistState({ ...state, plan: nextPlan });
    setSavingReminders(false);
    setEditingSetup(false);
  };

  const handleToggleRemindersInline = async () => {
    if (!state.plan) return;
    setReminderStatus(null);
    setSavingReminders(true);

    if (state.plan.remindersEnabled) {
      await disablePushReminders(state.plan.pushEndpoint);
      const nextPlan: KhatmPlanConfig = {
        ...state.plan,
        remindersEnabled: false,
        pushEndpoint: null,
      };
      setRemindersEnabled(false);
      await persistState({ ...state, plan: nextPlan });
      setReminderStatus("Reminders turned off and subscription deleted from server.");
    } else {
      const todayDone = summary
        ? summary.todaySchedule.pages.every((p) => Boolean(state.readPages[p.key]))
        : false;
      const res = await enablePushReminders({
        reminderTimes: state.plan.reminderTimes,
        eveningNudge: state.plan.eveningNudge,
        todayCompletedDate: todayDone ? getLocalTodayIso() : null,
      });
      if (res.ok) {
        const nextPlan: KhatmPlanConfig = {
          ...state.plan,
          remindersEnabled: true,
          pushEndpoint: res.endpoint,
        };
        setRemindersEnabled(true);
        await persistState({ ...state, plan: nextPlan });
        setReminderStatus("Reminders enabled on this device.");
      } else {
        setReminderStatus(res.error);
      }
    }
    setSavingReminders(false);
  };

  if (!loaded) {
    return (
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 pt-6 pb-16">
        <div className="h-48 rounded-3xl bg-card/80 border animate-pulse" />
      </main>
    );
  }

  const showSetup = !state.plan || editingSetup;

  return (
    <main className="flex-1 w-full max-w-4xl mx-auto px-4 pt-6 pb-16 space-y-5">
      {/* Page heading */}
      <div className="rise flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-primary">
            <Moon className="h-5 w-5 text-accent" aria-hidden />
            <h1 className="font-serif text-2xl tracking-wide" data-testid="heading-khatm">
              Ramadan Khatm Plan
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Complete all 604 pages (60 hizb, Madani Mushaf) at your own pace. Stored privately on this device.
          </p>
        </div>

        {state.plan && !editingSetup && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleRemindersInline()}
              disabled={savingReminders}
              data-testid="button-toggle-reminders"
              className={cn(
                "min-h-[44px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors",
                state.plan.remindersEnabled
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-foreground border-border hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              {state.plan.remindersEnabled ? (
                <Bell className="h-4 w-4 text-accent" aria-hidden />
              ) : (
                <BellOff className="h-4 w-4" aria-hidden />
              )}
              {state.plan.remindersEnabled ? "Reminders on" : "Turn on reminders"}
            </button>
            <button
              type="button"
              onClick={() => setEditingSetup(true)}
              data-testid="button-edit-plan"
              className={cn(
                "min-h-[44px] px-3.5 rounded-xl border border-border bg-card text-xs font-medium text-foreground inline-flex items-center gap-1.5 hover:bg-secondary",
                FOCUS_RING,
              )}
            >
              <Settings className="h-4 w-4" aria-hidden />
              Edit plan
            </button>
          </div>
        )}
      </div>

      {reminderStatus && (
        <div
          role="status"
          className="rounded-xl border border-accent/40 bg-card px-4 py-3 text-xs text-foreground"
          data-testid="status-reminder-message"
        >
          {reminderStatus}
        </div>
      )}

      {/* iPhone PWA notice */}
      {showIosInstallHint && (
        <div
          className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-950"
          data-testid="notice-ios-pwa"
        >
          <Smartphone className="h-4 w-4 shrink-0 mt-0.5 text-amber-800" aria-hidden />
          <p className="leading-relaxed">
            <strong>On iPhone:</strong> Push reminders require HURUF to be added to your Home Screen
            first. Tap Safari&rsquo;s <strong>Share</strong> button, choose{" "}
            <strong>Add to Home Screen</strong>, and open HURUF from your Home Screen.
          </p>
        </div>
      )}

      {/* SETUP SCREEN */}
      {showSetup ? (
        <form
          onSubmit={(e) => void handleSavePlan(e)}
          className="rise rounded-3xl border bg-card/90 p-5 sm:p-6 space-y-5 shadow-xs"
          data-testid="form-khatm-setup"
        >
          <div>
            <h2 className="font-serif text-xl text-primary">
              {state.plan ? "Update your Ramadan Khatm plan" : "Set up your Ramadan Khatm"}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              No account needed. Your plan and reading progress stay in this browser.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Start date */}
            <div className="space-y-1.5">
              <label htmlFor="khatm-start-date" className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-primary" aria-hidden />
                Ramadan start date
              </label>
              <input
                id="khatm-start-date"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                data-testid="input-khatm-start-date"
                className={cn(
                  "w-full h-11 rounded-xl border border-border bg-background px-3 text-sm",
                  FOCUS_RING,
                )}
              />
              <p className="text-[11px] text-muted-foreground">
                Choose the date based on your local moon sighting.
              </p>
            </div>

            {/* Length: 29 or 30 days */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-foreground block">Ramadan length</span>
              <div className="grid grid-cols-2 gap-2">
                {([29, 30] as const).map((len) => (
                  <button
                    key={len}
                    type="button"
                    onClick={() => setDays(len)}
                    aria-pressed={days === len}
                    data-testid={`button-days-${len}`}
                    className={cn(
                      "min-h-[44px] rounded-xl border text-sm font-medium transition-colors",
                      days === len
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-foreground border-border hover:bg-secondary",
                      FOCUS_RING,
                    )}
                  >
                    {len} days
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Goal: 1 or 2 khatms */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-foreground block">Goal</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {([
                { val: 1 as const, label: "1 Khatm (default)", sub: "604 pages · ~20 pages / day" },
                { val: 2 as const, label: "2 Khatms", sub: "1,208 pages · ~40 pages / day" },
              ]).map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setKhatms(opt.val)}
                  aria-pressed={khatms === opt.val}
                  data-testid={`button-khatms-${opt.val}`}
                  className={cn(
                    "min-h-[52px] px-4 py-2.5 rounded-xl border text-left transition-colors",
                    khatms === opt.val
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-border hover:bg-secondary",
                    FOCUS_RING,
                  )}
                >
                  <p className="text-sm font-medium">{opt.label}</p>
                  <p
                    className={cn(
                      "text-[11px]",
                      khatms === opt.val ? "text-primary-foreground/75" : "text-muted-foreground",
                    )}
                  >
                    {opt.sub}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Optional: split across 5 prayers */}
          <label className="flex items-start gap-3 rounded-xl border border-border bg-background/70 p-3.5 cursor-pointer">
            <input
              type="checkbox"
              checked={splitByPrayers}
              onChange={(e) => setSplitByPrayers(e.target.checked)}
              data-testid="checkbox-split-prayers"
              className="mt-1 h-4 w-4 accent-primary"
            />
            <div>
              <p className="text-sm font-medium text-foreground">
                Split each day&rsquo;s pages across the 5 prayers
              </p>
              <p className="text-xs text-muted-foreground">
                Breaks your daily target into Fajr, Dhuhr, Asr, Maghrib, and Isha portions (~4 pages per prayer for 1 khatm).
              </p>
            </div>
          </label>

          {/* Reminders */}
          <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={remindersEnabled}
                onChange={(e) => setRemindersEnabled(e.target.checked)}
                data-testid="checkbox-reminders"
                className="mt-1 h-4 w-4 accent-primary"
              />
              <div>
                <p className="text-sm font-medium text-foreground">Daily push reminders</p>
                <p className="text-xs text-muted-foreground">
                  We only ask for notification permission when you turn this on. Only your anonymous push subscription is saved on the server—no name or email.
                </p>
              </div>
            </label>

            <div className="space-y-2 pl-7">
              <p className="text-xs font-medium text-foreground">Reminder time(s)</p>
              <div className="space-y-2">
                {reminderTimes.map((time, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="time"
                      value={time}
                      onChange={(e) => {
                        const next = [...reminderTimes];
                        next[idx] = e.target.value;
                        setReminderTimes(next);
                      }}
                      data-testid={`input-reminder-time-${idx}`}
                      className={cn(
                        "h-11 rounded-xl border border-border bg-card px-3 text-sm",
                        FOCUS_RING,
                      )}
                    />
                    {reminderTimes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setReminderTimes(reminderTimes.filter((_, i) => i !== idx))}
                        aria-label="Remove reminder time"
                        className={cn(
                          "h-11 w-11 grid place-items-center rounded-xl border border-border text-muted-foreground hover:text-destructive",
                          FOCUS_RING,
                        )}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
                {reminderTimes.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setReminderTimes([...reminderTimes, "17:00"])}
                    className={cn(
                      "min-h-[40px] px-3 rounded-xl border border-border bg-card text-xs font-medium inline-flex items-center gap-1.5 text-foreground hover:bg-secondary",
                      FOCUS_RING,
                    )}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    Add another time
                  </button>
                )}
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={eveningNudge}
                  onChange={(e) => setEveningNudge(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Send a gentle evening nudge (20:30) if today&rsquo;s pages aren&rsquo;t finished yet
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="submit"
              disabled={savingReminders}
              data-testid="button-save-khatm-plan"
              className={cn(
                "min-h-[44px] px-6 rounded-xl bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2",
                FOCUS_RING,
              )}
            >
              <Sparkles className="h-4 w-4 text-accent" aria-hidden />
              {state.plan ? "Save changes" : "Start Ramadan plan"}
            </button>
            {state.plan && (
              <button
                type="button"
                onClick={() => setEditingSetup(false)}
                className={cn(
                  "min-h-[44px] px-4 rounded-xl border border-border bg-background text-sm text-muted-foreground",
                  FOCUS_RING,
                )}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : summary && activeDay ? (
        <>
          {/* TRACKER SUMMARY & STATUS */}
          <section className="rise grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="khatm-totals">
            <div className="rounded-2xl border bg-card/90 p-4">
              <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Status</p>
              <p
                className={cn(
                  "font-serif text-lg mt-1 leading-tight",
                  summary.deltaPages < 0 ? "text-amber-800" : "text-primary",
                )}
                data-testid="text-khatm-status"
              >
                {summary.statusLine}
              </p>
            </div>
            <div className="rounded-2xl border bg-card/90 p-4">
              <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Pages read</p>
              <p className="font-serif text-lg text-primary mt-1 tabular-nums" data-testid="text-pages-read">
                {summary.pagesRead} <span className="text-xs font-sans text-muted-foreground">/ {summary.totalPages}</span>
              </p>
            </div>
            <div className="rounded-2xl border bg-card/90 p-4">
              <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Hizb done</p>
              <p className="font-serif text-lg text-primary mt-1 tabular-nums" data-testid="text-hizb-done">
                {summary.hizbCompleted} <span className="text-xs font-sans text-muted-foreground">/ {summary.totalHizbs}</span>
              </p>
            </div>
            <div className="rounded-2xl border bg-card/90 p-4">
              <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Days left</p>
              <p className="font-serif text-lg text-primary mt-1 tabular-nums" data-testid="text-days-left">
                {summary.daysLeft}
              </p>
            </div>
          </section>

          {/* CATCH-UP OFFER (asks before changing the plan) */}
          {summary.catchUpOffer && (
            <section
              className="rise rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              data-testid="panel-catch-up-offer"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 text-amber-800 shrink-0 mt-0.5" aria-hidden />
                <div className="space-y-0.5 text-sm text-amber-950">
                  <p className="font-medium">
                    Spread {summary.catchUpOffer.missedPagesCount} missed page
                    {summary.catchUpOffer.missedPagesCount === 1 ? "" : "s"} over the remaining{" "}
                    {summary.catchUpOffer.remainingDays} day
                    {summary.catchUpOffer.remainingDays === 1 ? "" : "s"}?
                  </p>
                  <p className="text-xs text-amber-900">
                    New daily quota:{" "}
                    <strong>
                      {summary.catchUpOffer.newDailyQuotaMin === summary.catchUpOffer.newDailyQuotaMax
                        ? `${summary.catchUpOffer.newDailyQuotaMin} pages / day`
                        : `${summary.catchUpOffer.newDailyQuotaMin}–${summary.catchUpOffer.newDailyQuotaMax} pages / day`}
                    </strong>
                    . Your plan will not change unless you confirm.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleApplyCatchUp()}
                data-testid="button-accept-catch-up"
                className={cn(
                  "min-h-[44px] shrink-0 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-medium",
                  FOCUS_RING,
                )}
              >
                Update plan
              </button>
            </section>
          )}

          {/* TODAY SCREEN (or inspected day) */}
          <section
            aria-labelledby="today-heading"
            className="rise rounded-3xl border bg-card/90 p-5 space-y-4 shadow-xs"
            data-testid="section-khatm-today"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="today-heading" className="font-serif text-xl text-primary">
                    {activeDay.dayNumber === summary.todaySchedule.dayNumber
                      ? `Today · Day ${activeDay.dayNumber}`
                      : `Day ${activeDay.dayNumber}`}
                  </h2>
                  <span className="text-xs text-muted-foreground">{activeDay.dateIso}</span>
                  {selectedDayNum !== null &&
                    selectedDayNum !== summary.todaySchedule.dayNumber && (
                      <button
                        type="button"
                        onClick={() => setSelectedDayNum(null)}
                        className="text-xs text-primary underline underline-offset-2"
                      >
                        Back to today
                      </button>
                    )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {activeDay.pageRangeLabel}
                  {activeDay.juzRange ? ` · ${activeDay.juzRange}` : ""}
                  {activeDay.hizbRange ? ` · ${activeDay.hizbRange}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {activeDay.pages[0] && (
                  <Link
                    href={`/page?page=${
                      activeDay.pages.find((p) => !state.readPages[p.key])?.page ??
                      activeDay.pages[0].page
                    }`}
                    data-testid="link-open-page-mode"
                    className={cn(
                      "min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-2",
                      FOCUS_RING,
                    )}
                  >
                    <BookOpen className="h-4 w-4 text-accent" aria-hidden />
                    Open in page mode
                  </Link>
                )}
                {activeDay.readCount < activeDay.pages.length && (
                  <button
                    type="button"
                    onClick={() => void handleMarkDayRead(activeDay.pages)}
                    data-testid="button-mark-day-read"
                    className={cn(
                      "min-h-[44px] px-3.5 rounded-xl border border-border bg-secondary text-secondary-foreground text-xs font-medium inline-flex items-center gap-1.5",
                      FOCUS_RING,
                    )}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                    Mark day read
                  </button>
                )}
              </div>
            </div>

            {/* Today's progress bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>
                  {activeDay.readCount} of {activeDay.pages.length} pages read
                </span>
                <span className="tabular-nums font-medium text-foreground">
                  {activeDay.pages.length > 0
                    ? Math.round((activeDay.readCount / activeDay.pages.length) * 100)
                    : 0}
                  %
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-muted overflow-hidden" data-testid="bar-today-progress">
                <div
                  className="h-full bg-primary transition-[width] duration-300"
                  style={{
                    width: `${
                      activeDay.pages.length > 0
                        ? Math.round((activeDay.readCount / activeDay.pages.length) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            {/* Pages list (grouped by 5 prayers if enabled, otherwise clean grid) */}
            {state.plan?.splitByPrayers ? (
              <div className="space-y-3">
                {activeDay.prayerSplits.map((split) => (
                  <div
                    key={split.prayer}
                    className="rounded-xl border border-border/70 bg-background/70 p-3 space-y-2"
                  >
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      {split.prayer} ({split.pages.filter((p) => Boolean(state.readPages[p.key])).length}/
                      {split.pages.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {split.pages.map((p) => {
                        const isRead = Boolean(state.readPages[p.key]);
                        return (
                          <div key={p.key} className="inline-flex items-center rounded-xl border border-border bg-card overflow-hidden">
                            <Link
                              href={`/page?page=${p.page}`}
                              className={cn(
                                "min-h-[40px] px-3 text-xs font-medium inline-flex items-center hover:bg-secondary",
                                FOCUS_RING,
                              )}
                            >
                              p. {p.page}
                            </Link>
                            <button
                              type="button"
                              onClick={() => void handleTogglePage(p)}
                              aria-label={`Mark page ${p.page} as ${isRead ? "unread" : "read"}`}
                              className={cn(
                                "min-h-[40px] px-2.5 border-l border-border inline-flex items-center justify-center transition-colors",
                                isRead
                                  ? "bg-emerald-600 text-white"
                                  : "text-muted-foreground hover:bg-secondary",
                                FOCUS_RING,
                              )}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" data-testid="grid-today-pages">
                {activeDay.pages.map((p) => {
                  const isRead = Boolean(state.readPages[p.key]);
                  return (
                    <div
                      key={p.key}
                      className={cn(
                        "rounded-xl border p-2 flex items-center justify-between gap-1.5 transition-colors",
                        isRead
                          ? "border-emerald-600/40 bg-emerald-600/10"
                          : "border-border bg-background/75",
                      )}
                    >
                      <Link
                        href={`/page?page=${p.page}`}
                        className={cn(
                          "min-h-[40px] px-1.5 flex-1 text-xs font-medium inline-flex items-center text-foreground hover:text-primary",
                          FOCUS_RING,
                        )}
                      >
                        Page {p.page}
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleTogglePage(p)}
                        aria-pressed={isRead}
                        data-testid={`button-mark-page-${p.page}`}
                        className={cn(
                          "min-h-[40px] px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors",
                          isRead
                            ? "bg-emerald-700 text-white"
                            : "bg-secondary text-secondary-foreground hover:bg-primary hover:text-primary-foreground",
                          FOCUS_RING,
                        )}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden />
                        {isRead ? "Read" : "Mark"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 29/30-DAY TRACKER GRID */}
          <section
            aria-labelledby="tracker-grid-heading"
            className="rise rounded-3xl border bg-card/90 p-5 space-y-4"
            data-testid="section-khatm-grid"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="tracker-grid-heading" className="font-serif text-lg text-primary">
                {state.plan?.days}-Day Tracker
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Done
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Partly done
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Missed
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-border" /> Upcoming
                </span>
              </div>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
              {summary.days.map((d) => {
                const isToday = d.dayNumber === summary.todaySchedule.dayNumber;
                const isSelected = d.dayNumber === activeDay.dayNumber;
                return (
                  <button
                    key={d.dayNumber}
                    type="button"
                    onClick={() => setSelectedDayNum(d.dayNumber)}
                    data-testid={`button-day-${d.dayNumber}`}
                    className={cn(
                      "min-h-[64px] rounded-xl border p-2 text-left flex flex-col justify-between transition-all",
                      d.status === "done"
                        ? "bg-emerald-600/15 border-emerald-600/45 text-emerald-950"
                        : d.status === "partly_done"
                          ? "bg-amber-500/15 border-amber-500/45 text-amber-950"
                          : d.status === "missed"
                            ? "bg-rose-500/15 border-rose-500/45 text-rose-950"
                            : "bg-background/70 border-border text-foreground",
                      isSelected && "ring-2 ring-accent",
                      FOCUS_RING,
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold tabular-nums">Day {d.dayNumber}</span>
                      {isToday && (
                        <span className="text-[9px] font-bold uppercase text-primary">Today</span>
                      )}
                    </div>
                    <div className="text-[10px] opacity-80 leading-tight">
                      <p className="tabular-nums">
                        {d.readCount}/{d.pages.length} p
                      </p>
                      {d.juzRange && <p className="truncate">{d.juzRange}</p>}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      ) : null}

      <footer className="pt-2 pb-2 text-center text-xs text-muted-foreground">
        Quran text and audio: Quran Foundation
      </footer>
    </main>
  );
}
