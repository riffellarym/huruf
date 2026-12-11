// Sign in with Quran ID (Quran Foundation's account service), an OpenID Connect provider.
// Authorization code flow with PKCE (S256); the client secret goes in HTTP Basic auth at the token endpoint;
// the ID token is checked against the provider's published keys (issuer, audience, expiry, nonce).
// Settings: QURAN_ID_CLIENT_ID, QURAN_ID_CLIENT_SECRET, QURAN_ID_ENV ("production" by default, or "prelive"),
// QURAN_ID_SCOPES ("openid" by default). QURAN_ID_AUTH_URL overrides the host (used by tests).
import crypto from "node:crypto";
import { logger } from "./logger";

const HOSTS = {
  production: "https://oauth2.quran.foundation",
  prelive: "https://prelive-oauth2.quran.foundation",
} as const;

export const quranIdEnabled = () => Boolean(process.env["QURAN_ID_CLIENT_ID"] && process.env["QURAN_ID_CLIENT_SECRET"]);

const base = () =>
  (process.env["QURAN_ID_AUTH_URL"] || (process.env["QURAN_ID_ENV"] === "prelive" ? HOSTS.prelive : HOSTS.production)).replace(/\/+$/, "");

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}
let discovery: { at: number; base: string; doc: Discovery } | null = null;

async function config(): Promise<Discovery> {
  const b = base();
  if (discovery && discovery.base === b && Date.now() - discovery.at < 6 * 3600_000) return discovery.doc;
  let doc: Discovery;
  try {
    const r = await fetch(`${b}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    doc = (await r.json()) as Discovery;
    if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri || !doc.issuer) throw new Error("incomplete");
  } catch (err) {
    // the documented endpoints, if discovery can't be read
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Quran ID discovery failed; using documented endpoints");
    doc = { issuer: `${b}/`, authorization_endpoint: `${b}/oauth2/auth`, token_endpoint: `${b}/oauth2/token`, jwks_uri: `${b}/.well-known/jwks.json` };
  }
  discovery = { at: Date.now(), base: b, doc };
  return doc;
}

// ---------- one sign-in attempt, kept on the server for 10 minutes ----------

interface Pending {
  verifier: string;
  nonce: string;
  linkUserId: number | null;
  at: number;
}
const pending = new Map<string, Pending>();
const b64url = (buf: Buffer) => buf.toString("base64url");

export async function startSignIn(redirectUri: string, linkUserId: number | null): Promise<{ url: string; state: string }> {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > 10 * 60_000) pending.delete(k);
  const cfg = await config();
  const state = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(48));
  const nonce = b64url(crypto.randomBytes(24));
  pending.set(state, { verifier, nonce, linkUserId, at: now });
  const q = new URLSearchParams({
    response_type: "code",
    client_id: process.env["QURAN_ID_CLIENT_ID"]!,
    redirect_uri: redirectUri,
    scope: process.env["QURAN_ID_SCOPES"]?.trim() || "openid",
    state,
    nonce,
    code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
  });
  return { url: `${cfg.authorization_endpoint}?${q}`, state };
}

export function takePending(state: string): Pending | null {
  const p = pending.get(state);
  pending.delete(state);
  return p && Date.now() - p.at <= 10 * 60_000 ? p : null;
}

// ---------- ID token ----------

type Jwk = Record<string, unknown> & { kid?: string; alg?: string; use?: string };
let jwks: { at: number; uri: string; keys: Jwk[] } | null = null;

async function keys(uri: string, force = false): Promise<Jwk[]> {
  if (!force && jwks && jwks.uri === uri && Date.now() - jwks.at < 3600_000) return jwks.keys;
  const r = await fetch(uri, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`jwks ${r.status}`);
  const body = (await r.json()) as { keys?: Jwk[] };
  jwks = { at: Date.now(), uri, keys: body.keys ?? [] };
  return jwks.keys;
}

const ALGS: Record<string, { hash: string; ec?: boolean }> = {
  RS256: { hash: "sha256" },
  RS384: { hash: "sha384" },
  RS512: { hash: "sha512" },
  ES256: { hash: "sha256", ec: true },
  ES384: { hash: "sha384", ec: true },
};

export interface QuranIdClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  first_name?: string;
  last_name?: string;
  name?: string;
  nonce?: string;
}

async function verifyIdToken(idToken: string, cfg: Discovery, nonce: string): Promise<QuranIdClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("malformed id_token");
  const [h, p, s] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(h, "base64url").toString()) as { alg?: string; kid?: string };
  const alg = ALGS[header.alg ?? ""];
  if (!alg) throw new Error(`unsupported alg ${header.alg}`);
  const pick = (ks: Jwk[]) => ks.find((k) => (header.kid ? k.kid === header.kid : true) && (!k.use || k.use === "sig"));
  let jwk = pick(await keys(cfg.jwks_uri));
  if (!jwk) jwk = pick(await keys(cfg.jwks_uri, true)); // keys may have rotated
  if (!jwk) throw new Error("no matching key");
  const ok = crypto.verify(
    alg.hash,
    Buffer.from(`${h}.${p}`),
    alg.ec ? { key: crypto.createPublicKey({ key: jwk as crypto.JsonWebKeyInput["key"], format: "jwk" }), dsaEncoding: "ieee-p1363" } : crypto.createPublicKey({ key: jwk as crypto.JsonWebKeyInput["key"], format: "jwk" }),
    Buffer.from(s, "base64url"),
  );
  if (!ok) throw new Error("bad signature");
  const c = JSON.parse(Buffer.from(p, "base64url").toString()) as QuranIdClaims & { iss?: string; aud?: string | string[]; exp?: number; iat?: number };
  const strip = (u?: string) => (u ?? "").replace(/\/+$/, "");
  if (strip(c.iss) !== strip(cfg.issuer)) throw new Error("wrong issuer");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(process.env["QURAN_ID_CLIENT_ID"])) throw new Error("wrong audience");
  const now = Math.floor(Date.now() / 1000);
  if (!c.exp || c.exp < now - 60) throw new Error("expired");
  if (c.iat && c.iat > now + 300) throw new Error("issued in the future");
  if (c.nonce !== undefined && c.nonce !== nonce) throw new Error("nonce mismatch");
  if (!c.sub) throw new Error("no sub");
  return c;
}

export async function finishSignIn(code: string, redirectUri: string, p: Pending): Promise<QuranIdClaims> {
  const cfg = await config();
  const basic = Buffer.from(
    `${encodeURIComponent(process.env["QURAN_ID_CLIENT_ID"]!)}:${encodeURIComponent(process.env["QURAN_ID_CLIENT_SECRET"]!)}`,
  ).toString("base64");
  const r = await fetch(cfg.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${basic}` },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: p.verifier }),
    signal: AbortSignal.timeout(10_000),
  });
  const token = (await r.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!r.ok || !token.id_token) throw new Error(`token ${r.status} ${token.error ?? ""}`.trim());
  return verifyIdToken(token.id_token, cfg, p.nonce);
}
