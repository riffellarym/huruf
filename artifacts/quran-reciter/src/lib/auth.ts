import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { startSync, stopSync } from "@/lib/progress-sync";

export type Role = "learner" | "teacher" | "admin";

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  hasPassword: boolean;
  hasGoogle: boolean;
  hasQuranId: boolean;
  createdAt: string;
}

interface Me {
  user: AuthUser | null;
  googleEnabled: boolean;
  quranIdEnabled: boolean;
  accountsEnabled: boolean;
}

const api = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;
export const AUTH_KEY = ["auth-me"];

export async function apiJson<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(api(path), {
    ...init,
    headers: { ...(init?.json !== undefined ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status}).`);
  return data;
}

export function useAuth() {
  const q = useQuery({
    queryKey: AUTH_KEY,
    queryFn: () => apiJson<Me>("auth/me"),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  return {
    user: q.data?.user ?? null,
    googleEnabled: q.data?.googleEnabled ?? false,
    quranIdEnabled: q.data?.quranIdEnabled ?? false,
    accountsEnabled: q.data?.accountsEnabled ?? false,
    loading: q.isLoading,
  };
}

export function useAuthActions() {
  const qc = useQueryClient();
  const done = async (user: AuthUser) => {
    qc.setQueryData<Me>(AUTH_KEY, (m) => ({ googleEnabled: false, quranIdEnabled: false, accountsEnabled: true, ...(m ?? {}), user }));
    await startSync();
  };
  return {
    signIn: async (email: string, password: string) => done((await apiJson<{ user: AuthUser }>("auth/login", { method: "POST", json: { email, password } })).user),
    signUp: async (name: string, email: string, password: string, role: "learner" | "teacher") =>
      done((await apiJson<{ user: AuthUser }>("auth/signup", { method: "POST", json: { name, email, password, role } })).user),
    signOut: async () => {
      await stopSync({ clearDevice: true });
      await apiJson("auth/logout", { method: "POST" });
      qc.setQueryData<Me>(AUTH_KEY, (m) => (m ? { ...m, user: null } : m));
      window.location.assign(`${import.meta.env.BASE_URL}account`);
    },
  };
}

/** Starts progress sync once a signed-in user is known (also after a page load). */
export function SyncRunner() {
  const { user } = useAuth();
  useEffect(() => {
    if (user) void startSync();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export const ROLE_LABEL: Record<Role, string> = { learner: "Learner", teacher: "Teacher", admin: "Admin" };
