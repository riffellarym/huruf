import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, MessageCircle, PenSquare, Send } from "lucide-react";
import { ROLE_LABEL, apiJson, useAuth, type Role } from "@/lib/auth";
import { timeAgo, type Contact, type Message, type Thread } from "@/lib/inbox";
import { cn } from "@/lib/utils";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Right-to-left when most letters are Arabic, so "السلام عليكم, thank you!" reads as English. */
function dirOf(text: string): "rtl" | "ltr" {
  const arabic = (text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z\u00C0-\u024F]/g) ?? []).length;
  return arabic > latin ? "rtl" : "ltr";
}

function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("h-10 w-10 shrink-0 rounded-xl bg-primary/10 text-primary grid place-items-center font-serif text-lg", className)} aria-hidden>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function ThreadList({ activeId }: { activeId: number | null }) {
  const [picking, setPicking] = useState(false);
  const threads = useQuery({ queryKey: ["threads"], queryFn: () => apiJson<{ threads: Thread[] }>("messages"), refetchInterval: 15_000 });
  const contacts = useQuery({ queryKey: ["contacts"], queryFn: () => apiJson<{ contacts: Contact[] }>("messages/contacts"), enabled: picking });
  const list = threads.data?.threads ?? [];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Conversations</h2>
        <button
          type="button"
          onClick={() => setPicking((p) => !p)}
          aria-expanded={picking}
          data-testid="button-new-message"
          className={cn("min-h-[40px] px-3 rounded-xl border border-border bg-card text-xs font-medium inline-flex items-center gap-1.5", FOCUS_RING)}
        >
          <PenSquare className="h-3.5 w-3.5" /> New message
        </button>
      </div>

      {picking && (
        <div className="rounded-2xl border bg-card p-3 space-y-1.5" data-testid="contact-picker">
          <p className="text-xs text-muted-foreground">You can write to people in your classes and teachers you've sent correction requests to.</p>
          {contacts.isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          ) : contacts.data?.contacts.length ? (
            <ul className="max-h-64 overflow-y-auto space-y-1">
              {contacts.data.contacts.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/messages/${c.id}`}
                    onClick={() => setPicking(false)}
                    data-testid={`contact-${c.id}`}
                    className={cn("flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-secondary", FOCUS_RING)}
                  >
                    <Avatar name={c.name} className="h-8 w-8 text-base" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium truncate">{c.name}</span>
                      <span className="block text-[11px] text-muted-foreground truncate">{c.why}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">
              No one yet. Join a class with your teacher's code on the <Link href="/account" className="text-primary underline">Account</Link> page.
            </p>
          )}
        </div>
      )}

      {threads.isLoading ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="no-threads">No messages yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {list.map((t) => (
            <li key={t.userId}>
              <Link
                href={`/messages/${t.userId}`}
                aria-current={activeId === t.userId ? "page" : undefined}
                data-testid={`thread-${t.userId}`}
                className={cn(
                  "flex items-center gap-3 rounded-2xl border px-3 py-2.5",
                  activeId === t.userId ? "border-primary/40 bg-primary/5" : "bg-card/80 hover:bg-secondary/60",
                  FOCUS_RING,
                )}
              >
                <Avatar name={t.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn("text-sm truncate", t.unread ? "font-semibold" : "font-medium")}>{t.name}</span>
                    <span className="text-[10px] text-muted-foreground shrink-0">{timeAgo(t.lastAt)}</span>
                  </span>
                  <span className={cn("block text-xs truncate", t.unread ? "text-foreground" : "text-muted-foreground")}>
                    {t.lastFromMe ? "You: " : ""}
                    <bdi dir={dirOf(t.last)}>{t.last}</bdi>
                  </span>
                </span>
                {t.unread > 0 && (
                  <span className="min-w-5 h-5 px-1.5 rounded-full bg-accent text-accent-foreground text-[11px] font-semibold grid place-items-center" aria-label={`${t.unread} unread`}>
                    {t.unread}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ConversationData {
  with: { id: number; name: string; role: Role };
  canWrite: boolean;
  messages: Message[];
}

function Conversation({ userId }: { userId: number }) {
  const qc = useQueryClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id ?? 0;

  const first = useQuery({
    queryKey: ["conversation", userId],
    queryFn: () => apiJson<ConversationData>(`messages/${userId}`),
    staleTime: 0,
  });
  useEffect(() => {
    if (first.data) {
      setMessages(first.data.messages);
      void qc.invalidateQueries({ queryKey: ["inbox-counts"] });
      void qc.invalidateQueries({ queryKey: ["threads"] });
    }
  }, [first.data, qc]);

  // new messages every 5 seconds while the conversation is open
  useEffect(() => {
    if (!first.data) return;
    const t = window.setInterval(async () => {
      try {
        const d = await apiJson<ConversationData>(`messages/${userId}?after=${lastId}`);
        if (d.messages.length) {
          setMessages((m) => [...m, ...d.messages.filter((x) => !m.some((y) => y.id === x.id))]);
          void qc.invalidateQueries({ queryKey: ["threads"] });
          void qc.invalidateQueries({ queryKey: ["inbox-counts"] });
        }
      } catch {
        /* try again next time */
      }
    }, 5000);
    return () => window.clearInterval(t);
  }, [first.data, userId, lastId, qc]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const sendIt = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    setError(null);
    try {
      const { message } = await apiJson<{ message: Message }>(`messages/${userId}`, { method: "POST", json: { body } });
      setMessages((m) => [...m, message]);
      setDraft("");
      void qc.invalidateQueries({ queryKey: ["threads"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send.");
    } finally {
      setBusy(false);
    }
  };

  if (first.isLoading) return <Loader2 className="h-5 w-5 animate-spin text-primary" />;
  if (first.isError || !first.data) return <p className="text-sm text-destructive">{(first.error as Error)?.message ?? "Couldn't open this conversation."}</p>;
  const other = first.data.with;

  return (
    <section className="rounded-3xl border bg-card/90 flex flex-col h-[calc(100dvh-180px)] lg:h-[calc(100dvh-140px)] min-h-[380px]" data-testid="conversation">
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link href="/messages" className={cn("lg:hidden h-10 w-10 grid place-items-center rounded-xl border", FOCUS_RING)} aria-label="All conversations">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <Avatar name={other.name} />
        <div className="min-w-0">
          <p className="font-medium truncate" data-testid="conversation-name">{other.name}</p>
          <p className="text-[11px] text-muted-foreground">{ROLE_LABEL[other.role]}</p>
        </div>
      </header>
      <ol className="flex-1 overflow-y-auto px-4 py-3 space-y-2" aria-live="polite" data-testid="message-list">
        {messages.length === 0 && <li className="text-sm text-muted-foreground text-center py-6">Say assalamu alaikum to start the conversation.</li>}
        {messages.map((m, i) => {
          const newDay = i === 0 || new Date(m.at).toDateString() !== new Date(messages[i - 1]!.at).toDateString();
          return (
            <li key={m.id} className="space-y-2">
              {newDay && <p className="text-center text-[10px] uppercase tracking-wider text-muted-foreground">{new Date(m.at).toLocaleDateString()}</p>}
              <div className={cn("flex", m.fromMe ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words",
                    m.fromMe ? "bg-primary text-primary-foreground rounded-br-md" : "bg-secondary rounded-bl-md",
                  )}
                  data-testid={m.fromMe ? "message-mine" : "message-theirs"}
                >
                  <span dir={dirOf(m.body)} className="block" style={{ unicodeBidi: "isolate" }}>{m.body}</span>
                  <span dir="ltr" className={cn("block text-[10px] mt-0.5 text-right", m.fromMe ? "text-primary-foreground/70" : "text-muted-foreground")}>
                    {new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {m.fromMe && i === messages.length - 1 && m.read ? " · Seen" : ""}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
        <div ref={endRef} />
      </ol>
      {first.data.canWrite ? (
        <form onSubmit={sendIt} className="border-t p-3 space-y-1.5">
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex gap-2 items-end">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={1}
              maxLength={2000}
              dir={draft ? dirOf(draft) : "auto"}
              placeholder={`Message ${other.name}`}
              aria-label={`Message ${other.name}`}
              data-testid="input-message"
              className={cn("flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm max-h-32", FOCUS_RING)}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              aria-label="Send"
              data-testid="button-send"
              className={cn("h-11 w-11 shrink-0 rounded-xl bg-primary text-primary-foreground grid place-items-center disabled:opacity-40", FOCUS_RING)}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </form>
      ) : (
        <p className="border-t p-3 text-xs text-muted-foreground" data-testid="cannot-write">
          You can only message people in your classes or linked by a correction request.
        </p>
      )}
    </section>
  );
}

export default function MessagesPage() {
  const { user, loading } = useAuth();
  const params = useParams<{ userId?: string }>();
  const [, navigate] = useLocation();
  const activeId = params.userId ? Number(params.userId) : null;
  useEffect(() => {
    if (params.userId && !Number.isInteger(activeId)) navigate("/messages", { replace: true });
  }, [params.userId, activeId, navigate]);

  return (
    <main className="max-w-5xl mx-auto px-4 pt-5 pb-8 space-y-4">
      <header className={cn("space-y-1", activeId && "hidden lg:block")}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-primary" /> Messages
        </h1>
        <p className="text-sm text-muted-foreground">Talk with your teacher and classmates.</p>
      </header>
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : !user ? (
        <p className="rounded-2xl border bg-card p-4 text-sm">
          <Link href="/account" className="text-primary underline">Sign in</Link> to send and receive messages.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className={cn(activeId && "hidden lg:block")}>
            <ThreadList activeId={activeId} />
          </div>
          {activeId ? (
            <Conversation key={activeId} userId={activeId} />
          ) : (
            <div className="hidden lg:grid place-items-center rounded-3xl border border-dashed text-sm text-muted-foreground min-h-[380px]">
              Choose a conversation, or start a new one.
            </div>
          )}
        </div>
      )}
    </main>
  );
}
