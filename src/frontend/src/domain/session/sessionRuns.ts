import type { AgentRun } from "../../types/api";

const SESSION_RUNS_STORAGE_KEY = "yumegumi:session-runs";

function canUseLocalStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function isAgentRun(value: unknown): value is AgentRun {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.label === "string" &&
    typeof candidate.agent === "string" &&
    typeof candidate.status === "string" &&
    typeof candidate.startedAt === "string" &&
    typeof candidate.summary === "string" &&
    typeof candidate.detail === "string" &&
    (typeof candidate.endedAt === "string" || typeof candidate.endedAt === "undefined")
  );
}

function readSessionRunMap() {
  if (!canUseLocalStorage()) {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(SESSION_RUNS_STORAGE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, AgentRun[]] =>
          typeof entry[0] === "string" &&
          Array.isArray(entry[1]) &&
          entry[1].every(isAgentRun),
      ),
    );
  } catch {
    return {};
  }
}

function writeSessionRunMap(sessionRuns: Record<string, AgentRun[]>) {
  if (!canUseLocalStorage()) {
    return;
  }

  try {
    window.localStorage.setItem(SESSION_RUNS_STORAGE_KEY, JSON.stringify(sessionRuns));
  } catch {
    // Ignore storage failures and keep the app usable.
  }
}

export function getPersistedSessionRuns(sessionId: string) {
  return readSessionRunMap()[sessionId] ?? [];
}

export function setPersistedSessionRuns(sessionId: string, runs: AgentRun[]) {
  const sessionRuns = readSessionRunMap();
  sessionRuns[sessionId] = runs;
  writeSessionRunMap(sessionRuns);
}
