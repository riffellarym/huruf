import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, CloudOff, GraduationCap, Loader2, LogOut, School, ShieldCheck, UserCircle2, Users } from "lucide-react";
import { ROLE_LABEL, apiJson, useAuth, useAuthActions, type AuthUser, type Role } from "@/lib/auth";
import { SYNC_STATUS_EVENT, syncStatus, type SyncStatus } from "@/lib/progress-sync";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const INPUT = cn("w-full h-11 rounded-xl border border-border bg-background px-3 text-sm", FOCUS_RING);
const BTN = cn("min-h-[44px] px-5 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50", FOCUS_RING);

function GoogleButton() {
  return (
    <a
      href={`${import.meta.env.BASE_URL}api/auth/google`}
      data-testid="button-google"
      className={cn(BTN, "w-full border border-border bg-card hover:bg-secondary")}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
        <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
      </svg>
      Continue with Google
    </a>
  );
}

// Quran Foundation's official button: their brand rules say to use the supplied artwork and this exact label
const QURAN_ID_BUTTON = "https://brand.quran.foundation/quran-id/partner-kit/assets/svg/quran-id-button-green.svg";
function QuranIdButton({ link = false }: { link?: boolean }) {
  return (
    <a
      href={`${import.meta.env.BASE_URL}api/auth/quran-id${link ? "?link=1" : ""}`}
      aria-label="Sign in with Quran ID"
      data-testid={link ? "button-quran-id-link" : "button-quran-id"}
      className={cn("inline-flex justify-center rounded-full", FOCUS_RING)}
    >
      <img src={QURAN_ID_BUTTON} alt="Sign in with Quran ID" width={237} height={48} className="h-12 w-auto" />
    </a>
  );
}

function SignedOut({ googleEnabled, quranIdEnabled }: { googleEnabled: boolean; quranIdEnabled: boolean }) {
  const search = useSearch();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"learner" | "teacher">("learner");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() => new URLSearchParams(search).get("error"));
  const { signIn, signUp } = useAuthActions();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") await signIn(email, password);
      else await signUp(name, email, password, role);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-3xl border bg-card/90 p-5 space-y-4 max-w-md" data-testid="auth-form">
      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
        {(
          [
            ["signin", "Sign in"],
            ["signup", "Create an account"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            data-testid={`tab-${m}`}
            className={cn("min-h-[44px] rounded-xl text-sm font-medium", mode === m ? "bg-card shadow-sm" : "text-muted-foreground", FOCUS_RING)}
          >
            {label}
          </button>
        ))}
      </div>

      {quranIdEnabled && (
        <div className="flex flex-col items-center gap-1.5">
          <QuranIdButton />
          <p className="text-center text-[11px] text-muted-foreground">A free account from Quran Foundation, the non-profit behind Quran.com.</p>
        </div>
      )}
      {googleEnabled && <GoogleButton />}
      {(googleEnabled || quranIdEnabled) && <p className="text-center text-xs text-muted-foreground">or with your email</p>}

      <form onSubmit={submit} className="space-y-3">
        {mode === "signup" && (
          <label className="block space-y-1">
            <span className="text-xs font-medium">Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required className={INPUT} data-testid="input-name" />
          </label>
        )}
        <label className="block space-y-1">
          <span className="text-xs font-medium">Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required className={INPUT} data-testid="input-email" />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium">Password{mode === "signup" ? " (at least 8 characters)" : ""}</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={mode === "signup" ? 8 : undefined}
            required
            className={INPUT}
            data-testid="input-password"
          />
        </label>
        {mode === "signup" && (
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-medium">I am</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["learner", "A learner", GraduationCap],
                  ["teacher", "A teacher", School],
                ] as const
              ).map(([r, label, Icon]) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={role === r}
                  onClick={() => setRole(r)}
                  data-testid={`role-${r}`}
                  className={cn(
                    "min-h-[48px] rounded-xl border text-sm inline-flex items-center justify-center gap-2",
                    role === r ? "border-accent bg-accent/15 font-medium" : "border-border bg-background",
                    FOCUS_RING,
                  )}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
            {role === "teacher" && <p className="text-xs text-muted-foreground">Teachers create classes and see their students' progress.</p>}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive flex gap-2" data-testid="auth-error">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" /> {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={cn(BTN, "w-full bg-primary text-primary-foreground")} data-testid="button-auth-submit">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {mode === "signin" ? "Sign in" : "Create my account"}
        </button>
      </form>
      <p className="text-xs text-muted-foreground">
        {mode === "signup"
          ? "What you've already done on this device (tracks, weak spots, Ramadan plan) is saved into your new account."
          : "Signing in brings your saved progress to this device."}
      </p>
    </div>
  );
}

function useSyncStatus() {
  const [s, setS] = useState<SyncStatus>(syncStatus);
  useEffect(() => {
    const on = (e: Event) => setS((e as CustomEvent<SyncStatus>).detail);
    window.addEventListener(SYNC_STATUS_EVENT, on);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, on);
  }, []);
  return s;
}

function Classes({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["classes"], queryFn: () => apiJson<{ joined: Array<{ id: number; name: string; teacher: string }> }>("classes") });
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await apiJson<{ class: { name: string; teacher: string } }>("classes/join", { method: "POST", json: { code } });
      setMsg({ ok: true, text: `You joined ${r.class.name} (${r.class.teacher}).` });
      setCode("");
      void qc.invalidateQueries({ queryKey: ["classes"] });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't join." });
    }
  };
  const leave = async (id: number) => {
    await apiJson(`classes/${id}/membership`, { method: "DELETE" });
    void qc.invalidateQueries({ queryKey: ["classes"] });
  };
  return (
    <section className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid="section-classes">
      <h2 className="text-sm font-semibold flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> My classes</h2>
      {q.data?.joined.length ? (
        <ul className="space-y-2">
          {q.data.joined.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl border bg-background px-3 py-2 text-sm">
              <span>
                <strong>{c.name}</strong> <span className="text-muted-foreground">· {c.teacher}</span>
              </span>
              <button type="button" onClick={() => void leave(c.id)} className={cn("text-xs text-muted-foreground underline", FOCUS_RING)}>
                Leave
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">You're not in a class. If your teacher gave you a code, enter it here: they'll see your progress.</p>
      )}
      <form onSubmit={join} className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="Class code"
          aria-label="Class code"
          maxLength={8}
          className={cn(INPUT, "font-mono tracking-widest uppercase")}
          data-testid="input-class-code"
        />
        <button type="submit" disabled={!code.trim()} className={cn(BTN, "bg-primary text-primary-foreground shrink-0")} data-testid="button-join">
          Join
        </button>
      </form>
      {msg && <p className={cn("text-sm", msg.ok ? "text-emerald-800" : "text-destructive")} data-testid="class-msg">{msg.text}</p>}
      {(user.role === "teacher" || user.role === "admin") && (
        <Link href="/teacher" className={cn(BTN, "border border-border bg-background")} data-testid="link-teacher">
          <School className="h-4 w-4" /> Open my teacher dashboard
        </Link>
      )}
    </section>
  );
}

function AdminUsers({ me }: { me: AuthUser }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-users"], queryFn: () => apiJson<{ users: Array<AuthUser & { lastSeenAt: string }> }>("admin/users") });
  const [error, setError] = useState<string | null>(null);
  const change = async (id: number, role: Role) => {
    setError(null);
    try {
      await apiJson(`admin/users/${id}/role`, { method: "PUT", json: { role } });
      void qc.invalidateQueries({ queryKey: ["admin-users"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the role.");
    }
  };
  return (
    <section className="rounded-3xl border bg-card/90 p-5 space-y-3" data-testid="section-admin-users">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Users and roles</h2>
        <Link href="/ai-reports" className="text-xs text-primary underline">AI feedback reports</Link>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-1.5 pr-2 font-medium">Name</th>
              <th className="py-1.5 pr-2 font-medium">Email</th>
              <th className="py-1.5 pr-2 font-medium">Last seen</th>
              <th className="py-1.5 font-medium">Role</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.users.map((u) => (
              <tr key={u.id} className="border-t border-border">
                <td className="py-2 pr-2">{u.name}</td>
                <td className="py-2 pr-2 text-muted-foreground">{u.email}</td>
                <td className="py-2 pr-2 text-xs text-muted-foreground whitespace-nowrap">{new Date(u.lastSeenAt).toLocaleDateString()}</td>
                <td className="py-2">
                  <select
                    value={u.role}
                    disabled={u.id === me.id}
                    onChange={(e) => void change(u.id, e.target.value as Role)}
                    aria-label={`Role of ${u.name}`}
                    data-testid={`role-select-${u.id}`}
                    className={cn("h-9 rounded-lg border border-border bg-background px-2 text-sm", FOCUS_RING)}
                  >
                    {(["learner", "teacher", "admin"] as const).map((r) => (
                      <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function AccountPage() {
  const { user, loading, accountsEnabled, googleEnabled, quranIdEnabled } = useAuth();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const { signOut } = useAuthActions();
  const sync = useSyncStatus();

  return (
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <UserCircle2 className="h-5 w-5 text-primary" /> Account
        </h1>
        <p className="text-sm text-muted-foreground">
          An account keeps your progress (tracks, weak spots, practice plans, Ramadan plan) safe and on all your devices. The app works without one too.
        </p>
      </header>

      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : !accountsEnabled ? (
        <p className="rounded-2xl border bg-card p-4 text-sm flex gap-2"><CloudOff className="h-4 w-4 mt-0.5" /> Accounts aren't available on this server.</p>
      ) : !user ? (
        <SignedOut googleEnabled={googleEnabled} quranIdEnabled={quranIdEnabled} />
      ) : (
        <>
          <section className="rounded-3xl border bg-card/90 p-5 flex flex-wrap items-center gap-4" data-testid="section-profile">
            <span className="h-14 w-14 rounded-2xl bg-primary text-primary-foreground grid place-items-center font-serif text-2xl">{user.name.charAt(0).toUpperCase()}</span>
            <div className="flex-1 min-w-[180px]">
              <p className="font-serif text-xl text-primary" data-testid="profile-name">{user.name}</p>
              {user.email && <p className="text-sm text-muted-foreground">{user.email}</p>}
              <span className="inline-block mt-1 text-[11px] font-medium rounded-full border border-accent/50 bg-accent/15 px-2 py-0.5" data-testid="profile-role">
                {ROLE_LABEL[user.role]}
              </span>
            </div>
            <p className="text-xs flex items-center gap-1.5 text-muted-foreground" data-testid="sync-status" aria-live="polite">
              {sync === "syncing" ? (
                <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving your progress…</>
              ) : sync === "error" ? (
                <><CloudOff className="h-3.5 w-3.5 text-destructive" /> Couldn't save; trying again</>
              ) : (
                <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" /> Progress saved to your account</>
              )}
            </p>
          </section>

          {params.get("error") && (
            <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive flex gap-2" data-testid="account-error">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" /> {params.get("error")}
            </p>
          )}
          {quranIdEnabled && (
            <section className="rounded-3xl border bg-card/90 p-5 space-y-2" data-testid="section-quran-id">
              <h2 className="text-sm font-semibold">Quran ID</h2>
              {user.hasQuranId ? (
                <p className="text-sm flex items-center gap-2" data-testid="quran-id-connected">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  {params.get("linked") === "quran-id" ? "Your Quran ID is now connected. " : "Connected. "}
                  You can sign in to HURUF with it.
                </p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">Connect your Quran ID to this account so you can sign in with it.</p>
                  <QuranIdButton link />
                </>
              )}
            </section>
          )}
          <Classes user={user} />
          {user.role === "admin" && <AdminUsers me={user} />}

          <section className="space-y-1.5">
            <button type="button" onClick={() => void signOut()} className={cn(BTN, "border border-border bg-card")} data-testid="button-signout">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
            <p className="text-xs text-muted-foreground">Signing out removes your progress from this device. It stays in your account.</p>
          </section>
        </>
      )}
    </main>
  );
}
