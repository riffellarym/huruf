import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Check, ChevronDown, Clock, Loader2, Pencil, Plus, Radio, Users, Video, X } from "lucide-react";
import { apiJson, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const BTN = cn("min-h-[42px] px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50", FOCUS_RING);
const INPUT = cn("w-full h-11 rounded-xl border border-border bg-background px-3 text-sm", FOCUS_RING);
const api = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;

export interface LiveEvent {
  id: number;
  classId: number;
  className: string;
  teacherName: string;
  title: string;
  description: string | null;
  startsAt: string;
  durationMin: number;
  link: string | null;
  hasLink: boolean;
  capacity: number | null;
  cancelled: boolean;
  going: number;
  myAnswer: "going" | "not_going" | null;
  canManage: boolean;
  isNew: boolean;
  updated: boolean;
  attendees?: Array<{ id: number; name: string; going: boolean }>;
}

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const endOf = (e: LiveEvent) => new Date(e.startsAt).getTime() + e.durationMin * 60_000;
const timeRange = (e: LiveEvent) => {
  const s = new Date(e.startsAt);
  const t = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `${t(s)} – ${t(new Date(endOf(e)))}`;
};
const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function startsIn(e: LiveEvent, now: number): string {
  const ms = new Date(e.startsAt).getTime() - now;
  if (ms <= 0) return now < endOf(e) ? "Happening now" : "Ended";
  const m = Math.round(ms / 60_000);
  if (m < 60) return `Starts in ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `Starts in ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "Tomorrow" : `In ${d} days`;
}

// ---------- the schedule / edit form ----------

interface Draft {
  classId: string;
  title: string;
  date: string;
  time: string;
  durationMin: string;
  link: string;
  capacity: string;
  description: string;
}

function EventForm({
  classes,
  initial,
  onDone,
  onCancel,
}: {
  classes: Array<{ id: number; name: string }>;
  initial?: LiveEvent;
  onDone: () => void;
  onCancel: () => void;
}) {
  const search = useSearch();
  const preset = new URLSearchParams(search).get("class");
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setMinutes(0, 0, 0);
  const start = initial ? new Date(initial.startsAt) : tomorrow;
  const [d, setD] = useState<Draft>({
    classId: String(initial?.classId ?? (preset && classes.some((c) => String(c.id) === preset) ? preset : classes[0]?.id ?? "")),
    title: initial?.title ?? "Group recitation",
    date: localDate(start),
    time: localTime(start),
    durationMin: String(initial?.durationMin ?? 60),
    link: initial?.link ?? "",
    capacity: initial?.capacity ? String(initial.capacity) : "",
    description: initial?.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setD((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const startsAt = new Date(`${d.date}T${d.time}`);
    const body = {
      title: d.title,
      description: d.description,
      startsAt: Number.isNaN(startsAt.getTime()) ? "" : startsAt.toISOString(),
      durationMin: Number(d.durationMin),
      link: d.link,
      capacity: d.capacity ? Number(d.capacity) : null,
    };
    try {
      if (initial) await apiJson(`events/${initial.id}`, { method: "PUT", json: body });
      else await apiJson(`classes/${d.classId}/events`, { method: "POST", json: body });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the session.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid={initial ? "form-edit-event" : "form-new-event"}>
      <h2 className="text-sm font-semibold">{initial ? "Edit session" : "Schedule a live session"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {!initial && (
          <label className="space-y-1">
            <span className="text-xs font-medium">Class</span>
            <select value={d.classId} onChange={set("classId")} className={INPUT} data-testid="input-event-class">
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className={cn("space-y-1", initial && "sm:col-span-2")}>
          <span className="text-xs font-medium">Title</span>
          <input value={d.title} onChange={set("title")} maxLength={120} required className={INPUT} data-testid="input-event-title" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium">Date</span>
          <input type="date" value={d.date} onChange={set("date")} required className={INPUT} data-testid="input-event-date" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium">Start time</span>
          <input type="time" value={d.time} onChange={set("time")} required className={INPUT} data-testid="input-event-time" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium">Length</span>
          <select value={d.durationMin} onChange={set("durationMin")} className={INPUT} data-testid="input-event-duration">
            {[30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>{m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m === 90 ? "1 hour 30" : "2 hours"}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium">Seats (optional)</span>
          <input type="number" min={1} max={500} value={d.capacity} onChange={set("capacity")} placeholder="No limit" className={INPUT} data-testid="input-event-capacity" />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs font-medium">Meeting link (Zoom, Google Meet, Teams…)</span>
          <input
            type="url"
            value={d.link}
            onChange={set("link")}
            placeholder="https://meet.google.com/…"
            className={INPUT}
            data-testid="input-event-link"
          />
          <span className="block text-[11px] text-muted-foreground">Only people who sign up see it. You can add it later.</span>
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs font-medium">What you'll recite (optional)</span>
          <textarea
            value={d.description}
            onChange={set("description")}
            rows={2}
            maxLength={1500}
            dir="auto"
            placeholder="e.g. Surah Al-Mulk, each person reads 3 ayat. Focus: qalqala."
            className={cn("w-full rounded-xl border border-border bg-background px-3 py-2 text-sm", FOCUS_RING)}
            data-testid="input-event-description"
          />
        </label>
      </div>
      <p className="text-[11px] text-muted-foreground">Times are in your time zone ({TZ}). Each learner sees them in theirs.</p>
      {error && <p role="alert" className="text-sm text-destructive" data-testid="event-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !d.classId} className={cn(BTN, "bg-primary text-primary-foreground")} data-testid="button-save-event">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {initial ? "Save changes" : "Schedule and notify the class"}
        </button>
        <button type="button" onClick={onCancel} className={cn(BTN, "border border-border bg-background")}>Cancel</button>
      </div>
    </form>
  );
}

// ---------- one session ----------

function EventCard({
  e,
  now,
  classes,
  onChanged,
}: {
  e: LiveEvent;
  now: number;
  classes: Array<{ id: number; name: string }>;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = new Date(e.startsAt);
  const ended = now > endOf(e);
  const live = !e.cancelled && now >= start.getTime() && !ended;
  const soon = !e.cancelled && !ended && start.getTime() - now < 15 * 60_000;
  const full = e.capacity !== null && e.going >= e.capacity && e.myAnswer !== "going";

  const answer = async (going: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await apiJson(`events/${e.id}/rsvp`, { method: "PUT", json: { going } });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your answer.");
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await apiJson(`events/${e.id}/cancel`, { method: "POST" });
      onChanged();
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  };

  if (editing)
    return (
      <EventForm
        classes={classes}
        initial={e}
        onCancel={() => setEditing(false)}
        onDone={() => {
          setEditing(false);
          onChanged();
        }}
      />
    );

  const going = e.attendees?.filter((a) => a.going) ?? [];
  const notGoing = e.attendees?.filter((a) => !a.going) ?? [];

  return (
    <li
      className={cn("rounded-3xl border bg-card/90 p-4 sm:p-5", live && "border-emerald-600/50 ring-1 ring-emerald-600/30", e.cancelled && "opacity-70")}
      data-testid={`event-${e.id}`}
    >
      <div className="flex gap-4">
        <div className={cn("w-16 shrink-0 self-start rounded-2xl text-center py-2", e.cancelled ? "bg-muted" : "bg-primary text-primary-foreground")} aria-hidden>
          <p className="text-[10px] uppercase tracking-wider opacity-80">{start.toLocaleDateString([], { weekday: "short" })}</p>
          <p className="font-serif text-2xl leading-none my-0.5">{start.getDate()}</p>
          <p className="text-[10px] uppercase tracking-wider opacity-80">{start.toLocaleDateString([], { month: "short" })}</p>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {e.isNew && <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground" data-testid="badge-event-new">New</span>}
            {e.updated && !e.cancelled && <span className="rounded-full bg-accent/30 px-2 py-0.5 text-[10px] font-semibold" data-testid="badge-event-updated">Changed</span>}
            {e.cancelled && <span className="rounded-full bg-destructive/15 text-destructive px-2 py-0.5 text-[10px] font-semibold" data-testid="badge-event-cancelled">Cancelled</span>}
            {live && (
              <span className="rounded-full bg-emerald-700 text-white px-2 py-0.5 text-[10px] font-semibold inline-flex items-center gap-1" data-testid="badge-event-live">
                <Radio className="h-3 w-3" /> Live now
              </span>
            )}
          </div>
          <h3 className="font-medium text-base leading-snug" data-testid="event-title">{e.title}</h3>
          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2">
            <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {timeRange(e)}</span>
            {!e.cancelled && !ended && <span>· {startsIn(e, now)}</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {e.className} · {e.teacherName}
          </p>
          {e.description && <p className="text-sm pt-1 whitespace-pre-wrap" dir="auto">{e.description}</p>}
          <p className="text-xs text-muted-foreground inline-flex items-center gap-1 pt-1" data-testid="event-going">
            <Users className="h-3 w-3" /> {e.going} going
            {e.capacity !== null && ` · ${Math.max(0, e.capacity - e.going)} of ${e.capacity} seats left`}
          </p>
        </div>
      </div>

      {!e.cancelled && !ended && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!e.canManage && (
            <div role="group" aria-label="Will you join?" className="inline-flex rounded-xl border p-1 bg-background">
              <button
                type="button"
                aria-pressed={e.myAnswer === "going"}
                disabled={busy || full}
                onClick={() => void answer(true)}
                className={cn("min-h-9 px-3 rounded-lg text-sm inline-flex items-center gap-1.5", e.myAnswer === "going" ? "bg-primary text-primary-foreground" : "", FOCUS_RING)}
                data-testid="button-going"
              >
                <Check className="h-3.5 w-3.5" /> {full ? "Full" : "I'll join"}
              </button>
              <button
                type="button"
                aria-pressed={e.myAnswer === "not_going"}
                disabled={busy}
                onClick={() => void answer(false)}
                className={cn("min-h-9 px-3 rounded-lg text-sm inline-flex items-center gap-1.5", e.myAnswer === "not_going" ? "bg-secondary font-medium" : "", FOCUS_RING)}
                data-testid="button-not-going"
              >
                <X className="h-3.5 w-3.5" /> Can't make it
              </button>
            </div>
          )}
          {e.link ? (
            <a
              href={e.link}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(BTN, soon || live ? "bg-emerald-700 text-white" : "border border-border bg-background")}
              data-testid="link-join"
            >
              <Video className="h-4 w-4" /> {live ? "Join now" : soon ? "Join (starting soon)" : "Meeting link"}
            </a>
          ) : (e.myAnswer === "going" || e.canManage) && !e.hasLink ? (
            <span className="text-xs text-muted-foreground" data-testid="no-link-yet">The meeting link will appear here once the teacher adds it.</span>
          ) : null}
          {(e.myAnswer === "going" || e.canManage) && (
            <a href={api(`events/${e.id}/calendar.ics`)} download className={cn(BTN, "border border-border bg-background")} data-testid="link-calendar">
              <CalendarPlus className="h-4 w-4" /> Add to calendar
            </a>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-destructive" data-testid="rsvp-error">{error}</p>}

      {e.canManage && (
        <div className="mt-3 border-t pt-3 space-y-2">
          <button
            type="button"
            onClick={() => setShowPeople((s) => !s)}
            aria-expanded={showPeople}
            className={cn("text-xs font-medium inline-flex items-center gap-1", FOCUS_RING)}
            data-testid="button-attendees"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showPeople && "rotate-180")} />
            {going.length} going · {notGoing.length} can't make it
          </button>
          {showPeople && (
            <div className="grid gap-2 sm:grid-cols-2 text-sm" data-testid="attendees">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Going</p>
                {going.length ? going.map((a) => <p key={a.id}>{a.name}</p>) : <p className="text-muted-foreground text-xs">No one yet</p>}
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Can't make it</p>
                {notGoing.length ? notGoing.map((a) => <p key={a.id}>{a.name}</p>) : <p className="text-muted-foreground text-xs">No one</p>}
              </div>
            </div>
          )}
          {!e.cancelled && !ended && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditing(true)} className={cn(BTN, "min-h-9 border border-border bg-background")} data-testid="button-edit-event">
                <Pencil className="h-3.5 w-3.5" /> Edit
              </button>
              {confirmCancel ? (
                <span className="flex flex-wrap items-center gap-2 text-xs">
                  Cancel this session? The class will see it's cancelled.
                  <button type="button" disabled={busy} onClick={() => void cancel()} className={cn(BTN, "min-h-9 bg-destructive text-destructive-foreground")} data-testid="button-confirm-cancel">
                    Cancel session
                  </button>
                  <button type="button" onClick={() => setConfirmCancel(false)} className={cn(BTN, "min-h-9 border")}>Keep it</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmCancel(true)} className={cn(BTN, "min-h-9 text-muted-foreground")} data-testid="button-cancel-event">
                  Cancel session
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// ---------- page ----------

export default function LivePage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const search = useSearch();
  const isTeacher = user?.role === "teacher" || user?.role === "admin";
  const [scheduling, setScheduling] = useState(() => new URLSearchParams(search).has("class"));
  const [showPast, setShowPast] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const q = useQuery({
    queryKey: ["events", user?.id],
    queryFn: () => apiJson<{ events: LiveEvent[] }>("events"),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });
  const classesQ = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiJson<{ teaching: Array<{ id: number; name: string }> }>("classes"),
    enabled: isTeacher,
  });
  const teaching = classesQ.data?.teaching ?? [];

  // the "New" labels stay for this visit; the menu badge clears
  const marked = useRef(false);
  useEffect(() => {
    if (q.data && !marked.current) {
      marked.current = true;
      void apiJson("events/seen", { method: "POST" }).then(() => qc.invalidateQueries({ queryKey: ["inbox-counts"] }));
    }
  }, [q.data, qc]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["events"] });
    void qc.invalidateQueries({ queryKey: ["inbox-counts"] });
  };

  const { upcoming, past } = useMemo(() => {
    const all = q.data?.events ?? [];
    return {
      upcoming: all.filter((e) => endOf(e) >= now),
      past: all.filter((e) => endOf(e) < now).reverse(),
    };
  }, [q.data, now]);

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Radio className="h-5 w-5 text-primary" /> Live sessions
        </h1>
        <p className="text-sm text-muted-foreground">
          Group recitation sessions with your class. Sign up to get the meeting link and a reminder.
        </p>
      </header>

      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : !user ? (
        <p className="rounded-2xl border bg-card p-4 text-sm">
          <Link href="/account" className="text-primary underline">Sign in</Link> and join your teacher's class to see its live sessions.
        </p>
      ) : (
        <>
          {isTeacher &&
            (scheduling ? (
              teaching.length ? (
                <EventForm
                  classes={teaching}
                  onCancel={() => setScheduling(false)}
                  onDone={() => {
                    setScheduling(false);
                    refresh();
                  }}
                />
              ) : (
                <p className="rounded-2xl border bg-card p-4 text-sm">
                  Create a class first on <Link href="/teacher" className="text-primary underline">My classes</Link>.
                </p>
              )
            ) : (
              <button type="button" onClick={() => setScheduling(true)} className={cn(BTN, "bg-primary text-primary-foreground")} data-testid="button-schedule">
                <Plus className="h-4 w-4" /> Schedule a live session
              </button>
            ))}

          {q.isLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : upcoming.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="no-events">
              {isTeacher ? "No sessions scheduled yet." : "No upcoming sessions. When your teacher schedules one, you'll see a badge in the menu."}
            </p>
          ) : (
            <ul className="space-y-3">
              {upcoming.map((e) => (
                <EventCard key={e.id} e={e} now={now} classes={teaching} onChanged={refresh} />
              ))}
            </ul>
          )}

          {past.length > 0 && (
            <section className="space-y-2">
              <button
                type="button"
                onClick={() => setShowPast((s) => !s)}
                aria-expanded={showPast}
                className={cn("text-sm font-medium inline-flex items-center gap-1", FOCUS_RING)}
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", showPast && "rotate-180")} /> Past week ({past.length})
              </button>
              {showPast && (
                <ul className="space-y-3">
                  {past.map((e) => (
                    <EventCard key={e.id} e={e} now={now} classes={teaching} onChanged={refresh} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
