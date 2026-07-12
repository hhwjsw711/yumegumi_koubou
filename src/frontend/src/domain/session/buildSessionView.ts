import { getPersistedSessionTitle } from "./sessionTitles";
import { getReplaySessionTitle } from "../../repositories/replaySessionRepository";
import type { ModelVersion, Session, TaskStatus } from "../../types/api";

type BuildSessionViewOptions = {
  sessionId: string;
  selectedVersion?: ModelVersion;
  taskStatus?: TaskStatus;
  saveState?: string;
  sessionTitle?: string | null;
};

function buildDefaultSessionTitle(sessionId: string) {
  return getReplaySessionTitle(sessionId) ?? `作業セッション ${sessionId.slice(0, 8)}`;
}

function buildSessionTitle(sessionId: string, sessionTitle?: string | null) {
  const explicitTitle = sessionTitle?.trim();
  if (explicitTitle) {
    return explicitTitle;
  }

  return getPersistedSessionTitle(sessionId) ?? buildDefaultSessionTitle(sessionId);
}

export function buildSessionView({
  sessionId,
  selectedVersion,
  taskStatus,
  saveState = "保存済み",
  sessionTitle,
}: BuildSessionViewOptions): Session {
  return {
    sessionId,
    title: buildSessionTitle(sessionId, sessionTitle),
    status:
      taskStatus === "failed"
        ? "Error"
        : taskStatus === "processing"
          ? "Generating"
          : selectedVersion?.hasAssemblySteps
            ? "Confirmed"
            : "Draft",
    safetyStatus: selectedVersion?.hasAssemblySteps ? "safe" : "unknown",
    saveState,
    currentModelId: selectedVersion?.modelId ?? "",
  };
}
