import crypto from "node:crypto";
import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import {
  AccountError,
  ROLES,
  SESSION_COOKIE,
  SESSION_DAYS,
  classStudents,
  createClass,
  createSession,
  createUser,
  deleteClass,
  deleteSession,
  findUserRowByEmail,
  getPool,
  getProgress,
  joinClass,
  learnerClasses,
  leaveClass,
  linkQuranId,
  listUsers,
  loginWithGoogle,
  loginWithPassword,
  loginWithQuranId,
  normalizeEmail,
  putProgress,
  setRole,
  teacherClasses,
  userForSession,
  type Role,
  type User,
} from "../lib/accounts";
import { logger } from "../lib/logger";
import { finishSignIn, quranIdEnabled, startSignIn, takePending } from "../lib/quran-id";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User | null;
    }
  }
}

const router: IRouter = Router();

/** Reads the session cookie into req.user (null when signed out). */
export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  try {
    req.user = await userForSession(req.cookies?.[SESSION_COOKIE]);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "session lookup failed");
    req.user = null;
  }
  next();
}

const need =
  (...roles: Role[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return void res.status(401).json({ error: "Sign in first." });
    if (roles.length && !roles.includes(req.user.role)) return void res.status(403).json({ error: "Not allowed for your role." });
    next();
  };

const setSessionCookie = (req: Request, res: Response, token: string) =>
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.secure,
    maxAge: SESSION_DAYS * 24 * 3600 * 1000,
    path: "/",
  });

// A small brake on password guessing: 8 tries per email + address per 10 minutes.
const tries = new Map<string, { n: number; at: number }>();
function tooMany(key: string) {
  const now = Date.now();
  const t = tries.get(key);
  if (!t || now - t.at > 10 * 60 * 1000) {
    tries.set(key, { n: 1, at: now });
    return false;
  }
  t.n += 1;
  return t.n > 8;
}

const googleEnabled = () => Boolean(process.env["GOOGLE_CLIENT_ID"] && process.env["GOOGLE_CLIENT_SECRET"]);
const accountsEnabled = () => Boolean(process.env["DATABASE_URL"]);

router.get("/auth/me", (req, res) => {
  res.json({ user: req.user ?? null, googleEnabled: googleEnabled(), quranIdEnabled: quranIdEnabled(), accountsEnabled: accountsEnabled() });
});

router.post("/auth/signup", async (req, res) => {
  if (!accountsEnabled() || !(await getPool())) return void res.status(503).json({ error: "Accounts are not available right now." });
  const email = normalizeEmail(String(req.body?.email ?? ""));
  const name = String(req.body?.name ?? "").trim().slice(0, 80);
  const password = String(req.body?.password ?? "");
  const role: Role = req.body?.role === "teacher" ? "teacher" : "learner";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void res.status(400).json({ error: "Enter a valid email address." });
  if (!name) return void res.status(400).json({ error: "Enter your name." });
  if (password.length < 8) return void res.status(400).json({ error: "Use at least 8 characters for your password." });
  if (await findUserRowByEmail(email)) return void res.status(409).json({ error: "An account with this email already exists. Sign in instead." });
  const user = await createUser(email, name, password, role);
  setSessionCookie(req, res, await createSession(user.id));
  res.status(201).json({ user });
});

router.post("/auth/login", async (req, res) => {
  if (!accountsEnabled() || !(await getPool())) return void res.status(503).json({ error: "Accounts are not available right now." });
  const email = normalizeEmail(String(req.body?.email ?? ""));
  const password = String(req.body?.password ?? "");
  if (tooMany(`${email}|${req.ip}`)) return void res.status(429).json({ error: "Too many tries. Wait a few minutes and try again." });
  const user = await loginWithPassword(email, password);
  if (!user) return void res.status(401).json({ error: "Wrong email or password." });
  tries.delete(`${email}|${req.ip}`);
  setSessionCookie(req, res, await createSession(user.id));
  res.json({ user });
});

router.post("/auth/logout", async (req, res) => {
  await deleteSession(req.cookies?.[SESSION_COOKIE]);
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.json({ ok: true });
});

// ---------- Google ----------

const origin = (req: Request) => process.env["PUBLIC_URL"]?.replace(/\/+$/, "") || `${req.protocol}://${req.get("host")}`;
const googleRedirect = (req: Request) => `${origin(req)}/api/auth/google/callback`;

router.get("/auth/google", (req, res) => {
  if (!googleEnabled()) return void res.status(404).send("Google sign-in is not set up.");
  const state = crypto.randomBytes(16).toString("base64url");
  res.cookie("huruf_oauth_state", state, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: 10 * 60 * 1000, path: "/" });
  const q = new URLSearchParams({
    client_id: process.env["GOOGLE_CLIENT_ID"]!,
    redirect_uri: googleRedirect(req),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
});

router.get("/auth/google/callback", async (req, res) => {
  const fail = (why: string) => res.redirect(`/account?error=${encodeURIComponent(why)}`);
  if (!googleEnabled()) return void fail("Google sign-in is not set up.");
  const code = String(req.query["code"] ?? "");
  const state = String(req.query["state"] ?? "");
  if (!code || !state || state !== req.cookies?.["huruf_oauth_state"]) return void fail("Google sign-in didn't complete. Try again.");
  res.clearCookie("huruf_oauth_state", { path: "/" });
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env["GOOGLE_CLIENT_ID"]!,
        client_secret: process.env["GOOGLE_CLIENT_SECRET"]!,
        redirect_uri: googleRedirect(req),
        grant_type: "authorization_code",
      }),
    });
    const token = (await tokenRes.json()) as { access_token?: string };
    if (!token.access_token) throw new Error(`token ${tokenRes.status}`);
    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${token.access_token}` } });
    const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean; name?: string };
    if (!info.sub || !info.email || !info.email_verified) throw new Error("no verified email");
    const user = await loginWithGoogle(info.sub, normalizeEmail(info.email), info.name ?? "");
    setSessionCookie(req, res, await createSession(user.id));
    res.redirect("/account?signedIn=1");
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "google sign-in failed");
    fail("Google sign-in failed. Try again.");
  }
});

// ---------- Quran ID ----------

const QID_COOKIE = "huruf_qid_state";
const quranIdRedirect = (req: Request) => `${origin(req)}/api/auth/quran-id/callback`;

// ?link=1 from a signed-in account connects Quran ID to it instead of signing in
router.get("/auth/quran-id", async (req, res) => {
  if (!quranIdEnabled() || !accountsEnabled()) return void res.redirect(`/account?error=${encodeURIComponent("Sign in with Quran ID is not set up.")}`);
  try {
    const link = req.query["link"] === "1" && req.user ? req.user.id : null;
    const { url, state } = await startSignIn(quranIdRedirect(req), link);
    res.cookie(QID_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: 10 * 60 * 1000, path: "/" });
    res.redirect(url);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "quran id start failed");
    res.redirect(`/account?error=${encodeURIComponent("Quran ID can't be reached right now. Try again in a moment.")}`);
  }
});

router.get("/auth/quran-id/callback", async (req, res) => {
  const fail = (why: string) => res.redirect(`/account?error=${encodeURIComponent(why)}`);
  const state = String(req.query["state"] ?? "");
  const cookieState = req.cookies?.[QID_COOKIE];
  res.clearCookie(QID_COOKIE, { path: "/" });
  const p = state && state === cookieState ? takePending(state) : null;
  if (!p) return void fail("Quran ID sign-in didn't complete. Try again.");
  if (req.query["error"]) return void fail(req.query["error"] === "access_denied" ? "Quran ID sign-in was cancelled." : "Quran ID sign-in failed. Try again.");
  const code = String(req.query["code"] ?? "");
  if (!code) return void fail("Quran ID sign-in didn't complete. Try again.");
  try {
    const c = await finishSignIn(code, quranIdRedirect(req), p);
    const name = [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || (c.name ?? "");
    const email = c.email ? normalizeEmail(c.email) : null;
    if (p.linkUserId) {
      if (!req.user || req.user.id !== p.linkUserId) return void fail("Sign in again, then connect Quran ID.");
      await linkQuranId(req.user.id, c.sub);
      return void res.redirect("/account?linked=quran-id");
    }
    const user = await loginWithQuranId(c.sub, email, c.email_verified === true, name);
    setSessionCookie(req, res, await createSession(user.id));
    res.redirect("/account?signedIn=1");
  } catch (err) {
    if (err instanceof AccountError) return void fail(err.message);
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "quran id sign-in failed");
    fail("Quran ID sign-in failed. Try again.");
  }
});

// ---------- progress ----------

const KEY_RE = /^(huruf\.[A-Za-z]+|khatm)$/;

router.get("/progress", need(), async (req, res) => {
  res.json({ progress: await getProgress(req.user!.id) });
});

router.put("/progress/:key", need(), async (req, res) => {
  const key = String(req.params["key"]);
  const updatedAt = Number(req.body?.updatedAt);
  if (!KEY_RE.test(key) || !Number.isFinite(updatedAt) || req.body?.value === undefined) return void res.status(400).json({ error: "Bad progress item." });
  if (JSON.stringify(req.body.value).length > 2_000_000) return void res.status(413).json({ error: "Too large." });
  await putProgress(req.user!.id, key, req.body.value, updatedAt);
  res.json({ ok: true });
});

// ---------- classes ----------

router.get("/classes", need(), async (req, res) => {
  const u = req.user!;
  res.json({
    teaching: u.role === "teacher" || u.role === "admin" ? await teacherClasses(u.id) : [],
    joined: await learnerClasses(u.id),
  });
});

router.post("/classes", need("teacher", "admin"), async (req, res) => {
  const name = String(req.body?.name ?? "").trim().slice(0, 80);
  if (!name) return void res.status(400).json({ error: "Give the class a name." });
  res.status(201).json({ class: await createClass(req.user!.id, name) });
});

router.delete("/classes/:id", need("teacher", "admin"), async (req, res) => {
  await deleteClass(req.user!.id, Number(req.params["id"]));
  res.json({ ok: true });
});

router.post("/classes/join", need(), async (req, res) => {
  const joined = await joinClass(req.user!.id, String(req.body?.code ?? ""));
  if (!joined) return void res.status(404).json({ error: "No class has this code. Check it with your teacher." });
  res.json({ class: joined });
});

router.delete("/classes/:id/membership", need(), async (req, res) => {
  await leaveClass(req.user!.id, Number(req.params["id"]));
  res.json({ ok: true });
});

router.get("/classes/:id/students", need("teacher", "admin"), async (req, res) => {
  const c = await classStudents(Number(req.params["id"]), req.user!);
  if (!c) return void res.status(404).json({ error: "Class not found." });
  res.json({ class: c });
});

// ---------- admin ----------

router.get("/admin/users", need("admin"), async (_req, res) => {
  res.json({ users: await listUsers() });
});

router.put("/admin/users/:id/role", need("admin"), async (req, res) => {
  const role = String(req.body?.role ?? "") as Role;
  if (!ROLES.includes(role)) return void res.status(400).json({ error: "Unknown role." });
  if (Number(req.params["id"]) === req.user!.id && role !== "admin") return void res.status(400).json({ error: "You can't remove your own admin role." });
  const user = await setRole(Number(req.params["id"]), role);
  if (!user) return void res.status(404).json({ error: "User not found." });
  res.json({ user });
});

export default router;
