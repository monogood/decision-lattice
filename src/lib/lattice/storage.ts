import type { Session } from "@/lib/lattice/types";

const KEY = "decision-lattice/v1";

type Store = { sessions: Session[] };

function empty(): Store {
  return { sessions: [] };
}

function isSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const session = value as Session;
  return typeof session.id === "string" && !!session.model && !!session.surface && Array.isArray(session.snapshots);
}

export function loadStore(): Store {
  if (typeof localStorage === "undefined") return empty();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as { sessions?: unknown };
    if (!Array.isArray(parsed.sessions)) return empty();
    return { sessions: parsed.sessions.filter(isSession).slice(0, 12) };
  } catch {
    return empty();
  }
}

export function saveSession(session: Session): Store {
  const store = loadStore();
  const sessions = [session, ...store.sessions.filter((item) => item.id !== session.id)].slice(0, 12);
  const next = { sessions };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
