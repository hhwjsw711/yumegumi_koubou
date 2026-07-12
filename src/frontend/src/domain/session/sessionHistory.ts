export type SessionHistoryEntry = {
  sessionId: string;
  title: string;
  lastVisitedAt: string;
  lastVisitedPath: string;
  lastModelVersion?: number;
};

const SESSION_HISTORY_STORAGE_KEY = "yumegumi:session-history";
const MAX_HISTORY_ENTRIES = 20;

function canUseLocalStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function isSessionHistoryEntry(value: unknown): value is SessionHistoryEntry {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.sessionId === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.lastVisitedAt === "string" &&
    typeof candidate.lastVisitedPath === "string" &&
    (typeof candidate.lastModelVersion === "number" ||
      typeof candidate.lastModelVersion === "undefined")
  );
}

export function getSessionHistory(): SessionHistoryEntry[] {
  if (!canUseLocalStorage()) {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(SESSION_HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter(isSessionHistoryEntry)
      .sort((left, right) => right.lastVisitedAt.localeCompare(left.lastVisitedAt));
  } catch {
    return [];
  }
}

export function recordSessionHistory(
  entry: Omit<SessionHistoryEntry, "lastVisitedAt"> & { lastVisitedAt?: string },
) {
  if (!canUseLocalStorage()) {
    return;
  }

  try {
    const nextEntry: SessionHistoryEntry = {
      ...entry,
      lastVisitedAt: entry.lastVisitedAt ?? new Date().toISOString(),
    };

    const current = getSessionHistory().filter(
      (historyEntry) => historyEntry.sessionId !== nextEntry.sessionId,
    );
    const nextHistory = [nextEntry, ...current].slice(0, MAX_HISTORY_ENTRIES);

    window.localStorage.setItem(
      SESSION_HISTORY_STORAGE_KEY,
      JSON.stringify(nextHistory),
    );
  } catch {
    // Ignore storage failures and keep the app usable.
  }
}

export function removeSessionHistory(sessionId: string) {
  if (!canUseLocalStorage()) {
    return;
  }

  try {
    const nextHistory = getSessionHistory().filter((entry) => entry.sessionId !== sessionId);
    window.localStorage.setItem(
      SESSION_HISTORY_STORAGE_KEY,
      JSON.stringify(nextHistory),
    );
  } catch {
    // Ignore storage failures and keep the app usable.
  }
}
