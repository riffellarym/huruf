import { useQuery } from "@tanstack/react-query";
import { apiJson, useAuth } from "@/lib/auth";

export interface SoonEvent {
  id: number;
  title: string;
  className: string;
  startsAt: string;
  durationMin: number;
  link: string | null;
}

export interface InboxCounts {
  messages: number;
  newAnswers: number;
  waitingRequests: number;
  newEvents: number;
  soonEvent: SoonEvent | null;
}

/** Unread messages, new corrections and waiting requests, for the menu badges. */
export function useInboxCounts(): InboxCounts {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["inbox-counts", user?.id],
    queryFn: () => apiJson<InboxCounts>("inbox/counts"),
    enabled: Boolean(user),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  return q.data ?? { messages: 0, newAnswers: 0, waitingRequests: 0, newEvents: 0, soonEvent: null };
}

export interface RequestRow {
  id: string;
  verseKey: string;
  note: string | null;
  createdAt: string;
  answeredAt: string | null;
  reviewerName: string | null;
  learnerId: number | null;
  learnerName: string | null;
  teacherId: number | null;
  teacherName: string | null;
  openToAll: boolean;
  seen: boolean;
  key?: string;
}

export interface Contact {
  id: number;
  name: string;
  role: string;
  why: string;
}

export interface Thread {
  userId: number;
  name: string;
  role: string;
  last: string;
  lastAt: string;
  lastFromMe: boolean;
  unread: number;
}

export interface Message {
  id: number;
  fromMe: boolean;
  body: string;
  at: string;
  read: boolean;
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 2 * 86400) return "yesterday";
  return new Date(iso).toLocaleDateString();
}
