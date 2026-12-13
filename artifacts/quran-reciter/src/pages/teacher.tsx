import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Copy, Loader2, Plus, Radio, School, Trash2, Users } from "lucide-react";
import { apiJson, useAuth } from "@/lib/auth";
import { FOUNDATION_TRACKS, levelCleared, type LevelProgress } from "@/lib/foundation-tracks";
import { findPatterns } from "@/lib/patterns";
import type { LogEntry } from "@/lib/mistake-log";
import { Mixed } from "@/components/lesson-diagram";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const BTN = cn("min-h-[44px] px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50", FOCUS_RING);

interface ClassRow {
  id: number;
  name: string;
  code: string;
  students: number;
}
interface Student {
  id: number;
  name: string;
  email: string;
  joinedAt: string;
  lastSeenAt: string;
  progress: Record<string, unknown>;
}

type FoundationStore = Record<string, Record<string, LevelProgress>>;
type TrackStore = { passed?: Record<string, Record<string, string>> };
type KhatmStore = { plan?: { khatms?: number } | null; readPages?: Record<string, number> };

function summarise(s: Student) {
  const foundation = (s.progress["huruf.foundationTracks"] ?? {}) as FoundationStore;
  const tracks = FOUNDATION_TRACKS.map((t) => ({
    title: t.title,
    cleared: t.levels.filter((l) => levelCleared(foundation[t.id]?.[l.id] ?? {})).length,
    total: t.levels.length,
  }));
  const log = (Array.isArray(s.progress["huruf.mistakeLog"]) ? s.progress["huruf.mistakeLog"] : []) as LogEntry[];
  const patterns = findPatterns(log);
  const track = (s.progress["huruf.track"] ?? {}) as TrackStore;
  const ayat = Object.values(track.passed ?? {}).reduce((n, m) => n + Object.keys(m ?? {}).length, 0);
  const khatm = (s.progress["khatm"] ?? {}) as KhatmStore;
  const ramadan = khatm.plan
    ? { read: Object.keys(khatm.readPages ?? {}).length, total: (khatm.plan.khatms ?? 1) * 604 }
    : null;
  return { tracks, patterns, ayat, ramadan };
}

const ago = (iso: string) => {
  const d = (Date.now() - new Date(iso).getTime()) / 86_400_000;
  return d < 1 ? "today" : d < 2 ? "yesterday" : `${Math.floor(d)} days ago`;
};

function StudentRow({ s }: { s: Student }) {
  const [open, setOpen] = useState(false);
  const sum = useMemo(() => summarise(s), [s]);
  const cleared = sum.tracks.reduce((n, t) => n + t.cleared, 0);
  const total = sum.tracks.reduce((n, t) => n + t.total, 0);
  const p = sum.patterns;
  return (
    <li className="rounded-2xl border bg-background" data-testid={`student-${s.id}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn("w-full text-left px-4 py-3 grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto] sm:items-center", FOCUS_RING, "rounded-2xl")}
      >
        <span className="min-w-0">
          <span className="block font-medium truncate">{s.name}</span>
          <span className="block text-xs text-muted-foreground">Active {ago(s.lastSeenAt)}</span>
        </span>
        <span className="text-xs"><span className="text-muted-foreground sm:hidden">Levels: </span><strong>{cleared}</strong>/{total} levels</span>
        <span className="text-xs">
          <span className="text-muted-foreground sm:hidden">Clear mistakes: </span>
          {p.attempts ? <><strong>{p.clearPer100}</strong> per 100 words</> : <span className="text-muted-foreground">No recordings</span>}
        </span>
        <span className="text-xs">
          <span className="text-muted-foreground sm:hidden">Ramadan: </span>
          {sum.ramadan ? <><strong>{sum.ramadan.read}</strong>/{sum.ramadan.total} pages</> : <span className="text-muted-foreground">No plan</span>}
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform justify-self-end", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t px-4 py-3 grid gap-4 sm:grid-cols-2 text-sm" data-testid={`student-detail-${s.id}`}>
          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Learning tracks</h4>
            {sum.tracks.map((t) => (
              <div key={t.title} className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-xs">{t.title}</span>
                <span className="h-2 flex-1 rounded-full bg-muted overflow-hidden">
                  <span className="block h-full bg-primary" style={{ width: `${(t.cleared / t.total) * 100}%` }} />
                </span>
                <span className="text-xs tabular-nums w-10 text-right">{t.cleared}/{t.total}</span>
              </div>
            ))}
            <p className="text-xs text-muted-foreground pt-1">{sum.ayat} ayat passed in the Ayah track · {p.attempts} recordings analysed</p>
          </div>
          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Weak spots</h4>
            {!p.enoughData ? (
              <p className="text-xs text-muted-foreground">Not enough recordings yet (3 needed).</p>
            ) : (
              <>
                {p.confusions.slice(0, 3).map((c) => (
                  <p key={c.expected + c.heard} className="text-xs">
                    Says <bdi dir="rtl" lang="ar" className="font-letter text-base">{c.heard}</bdi> for{" "}
                    <bdi dir="rtl" lang="ar" className="font-letter text-base">{c.expected}</bdi> · {c.count} times
                  </p>
                ))}
                {p.recommendations.slice(0, 3).map((r) => (
                  <p key={r.id} className="text-xs">• <Mixed text={r.title} arabicClass="font-letter text-base" /></p>
                ))}
                {p.trend && <p className="text-xs text-muted-foreground">Trend: {p.trend.direction}</p>}
              </>
            )}
          </div>
          <p className="sm:col-span-2 text-xs text-muted-foreground">{s.email} · joined {new Date(s.joinedAt).toLocaleDateString()}</p>
        </div>
      )}
    </li>
  );
}

function ClassPanel({ c, onDeleted }: { c: ClassRow; onDeleted: () => void }) {
  const q = useQuery({ queryKey: ["class", c.id], queryFn: () => apiJson<{ class: { students: Student[] } }>(`classes/${c.id}/students`) });
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const students = q.data?.class.students ?? [];
  return (
    <section className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid={`class-${c.id}`}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-serif text-lg text-primary flex-1 min-w-[150px]">{c.name}</h2>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(c.code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
          className={cn("rounded-xl border border-accent/50 bg-accent/15 px-3 py-1.5 font-mono tracking-[0.25em] text-sm inline-flex items-center gap-2", FOCUS_RING)}
          aria-label={`Class code ${c.code}, copy`}
          data-testid="class-code"
        >
          {c.code} <Copy className="h-3.5 w-3.5" />
        </button>
        {copied && <span className="text-xs text-emerald-800">Copied</span>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Learners enter this code in their Account page to join. Their progress then shows here.</p>
        <Link href={`/live?class=${c.id}`} className={cn(BTN, "min-h-9 border border-border bg-background")} data-testid="link-schedule-session">
          <Radio className="h-3.5 w-3.5" /> Schedule a live session
        </Link>
      </div>
      {q.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
      ) : students.length === 0 ? (
        <p className="text-sm text-muted-foreground">No students yet.</p>
      ) : (
        <ul className="space-y-2">{students.map((s) => <StudentRow key={s.id} s={s} />)}</ul>
      )}
      <div className="flex justify-end">
        {confirm ? (
          <span className="flex items-center gap-2 text-xs">
            Delete this class? Students keep their own progress.
            <button
              type="button"
              onClick={async () => {
                await apiJson(`classes/${c.id}`, { method: "DELETE" });
                onDeleted();
              }}
              className={cn(BTN, "min-h-[36px] bg-destructive text-destructive-foreground")}
              data-testid="button-confirm-delete"
            >
              Delete
            </button>
            <button type="button" onClick={() => setConfirm(false)} className={cn(BTN, "min-h-[36px] border")}>Cancel</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className={cn("text-xs text-muted-foreground inline-flex items-center gap-1", FOCUS_RING)}>
            <Trash2 className="h-3.5 w-3.5" /> Delete class
          </button>
        )}
      </div>
    </section>
  );
}

export default function TeacherPage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiJson<{ teaching: ClassRow[] }>("classes"),
    enabled: user?.role === "teacher" || user?.role === "admin",
  });
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiJson("classes", { method: "POST", json: { name } });
      setName("");
      void qc.invalidateQueries({ queryKey: ["classes"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the class.");
    }
  };

  return (
    <main className="max-w-4xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2"><School className="h-5 w-5 text-primary" /> My classes</h1>
        <p className="text-sm text-muted-foreground">Create a class, share its code, and follow each learner's tracks, weak spots and Ramadan reading.</p>
      </header>
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : !user || (user.role !== "teacher" && user.role !== "admin") ? (
        <p className="rounded-2xl border bg-card p-4 text-sm">
          This page is for teachers. <Link href="/account" className="text-primary underline">Sign in with a teacher account</Link>.
        </p>
      ) : (
        <>
          <form onSubmit={create} className="rounded-3xl border bg-card/90 p-5 flex flex-wrap gap-2 items-end">
            <label className="flex-1 min-w-[200px] space-y-1">
              <span className="text-xs font-medium">New class</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Saturday tajweed group"
                className={cn("w-full h-11 rounded-xl border border-border bg-background px-3 text-sm", FOCUS_RING)}
                data-testid="input-class-name"
              />
            </label>
            <button type="submit" disabled={!name.trim()} className={cn(BTN, "bg-primary text-primary-foreground")} data-testid="button-create-class">
              <Plus className="h-4 w-4" /> Create class
            </button>
            {error && <p className="w-full text-sm text-destructive">{error}</p>}
          </form>
          {q.data?.teaching.length === 0 && (
            <p className="text-sm text-muted-foreground flex items-center gap-2"><Users className="h-4 w-4" /> No classes yet.</p>
          )}
          {q.data?.teaching.map((c) => (
            <ClassPanel key={c.id} c={c} onDeleted={() => void qc.invalidateQueries({ queryKey: ["classes"] })} />
          ))}
        </>
      )}
    </main>
  );
}
