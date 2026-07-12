import type {
  AssemblyData,
  CreateSessionResult,
  Message,
  ModelDetail,
  ModelVersion,
  SendMessageAccepted,
  SendMessageInput,
  TaskStatusResult,
} from "../types/api";
import type { SessionRepository } from "./sessionRepository";
import type {
  ReplayExport,
  ReplayStateSnapshot,
} from "../domain/debug/replayCapture";

type ReplayRuntimeTask = {
  turnIndex: number;
  pollIndex: number;
  applied: boolean;
};

type ReplayRuntimeSession = {
  sessionId: string;
  title: string;
  scenario: ReplayExport;
  currentState: ReplayStateSnapshot;
  nextTurnIndex: number;
  activeTasks: Map<string, ReplayRuntimeTask>;
  completedTasks: Map<string, TaskStatusResult>;
};

type ReplayLogFile = {
  replay?: ReplayExport | null;
};

const replaySessions = new Map<string, ReplayRuntimeSession>();

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

function createReplaySessionId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `replay-${crypto.randomUUID()}`;
  }

  return `replay-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function encodeObjSourceAsDataUrl(source: string) {
  return `data:text/plain;charset=utf-8,${encodeURIComponent(source)}`;
}

function materializeReplayState(state: ReplayStateSnapshot): ReplayStateSnapshot {
  const nextState = deepClone(state);

  for (const [versionKey, objSource] of Object.entries(nextState.modelObjSourcesByVersion)) {
    const detail = nextState.modelDetailsByVersion[versionKey];
    if (!detail) {
      continue;
    }

    detail.objUrl = encodeObjSourceAsDataUrl(objSource);
  }

  return nextState;
}

function getReplaySession(sessionId: string) {
  const session = replaySessions.get(sessionId);
  if (!session) {
    throw new Error(
      "復元セッションが見つかりません。ログファイルをもう一度読み込んでください。",
    );
  }

  return session;
}

function buildReplaySessionTitle(replay: ReplayExport, sessionId: string) {
  if (replay.sessionTitle) {
    return replay.sessionTitle;
  }

  if (replay.sourceSessionId) {
    return `復元セッション ${replay.sourceSessionId.slice(0, 8)}`;
  }

  return `復元セッション ${sessionId.slice(-8)}`;
}

function isReplayExport(value: unknown): value is ReplayExport {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === 1 &&
    typeof candidate.exportedAt === "string" &&
    Array.isArray(candidate.turns) &&
    !!candidate.initialState
  );
}

function parseReplayFromFile(value: unknown) {
  if (isReplayExport(value)) {
    return value;
  }

  if (!value || typeof value !== "object") {
    return null;
  }

  const candidate = value as ReplayLogFile;
  return isReplayExport(candidate.replay) ? candidate.replay : null;
}

export function hasReplaySession(sessionId: string) {
  return replaySessions.has(sessionId);
}

export function getReplaySessionTitle(sessionId: string) {
  return replaySessions.get(sessionId)?.title ?? null;
}

export function registerReplayExport(replay: ReplayExport): CreateSessionResult {
  const replaySessionId = createReplaySessionId();
  replaySessions.set(replaySessionId, {
    sessionId: replaySessionId,
    title: buildReplaySessionTitle(replay, replaySessionId),
    scenario: deepClone(replay),
    currentState: materializeReplayState(replay.initialState),
    nextTurnIndex: 0,
    activeTasks: new Map(),
    completedTasks: new Map(),
  });

  return {
    sessionId: replaySessionId,
    createdAt: new Date().toISOString(),
  };
}

export async function importReplayLogFile(file: File): Promise<CreateSessionResult> {
  const rawText = await file.text();
  const parsed = JSON.parse(rawText) as unknown;
  const replay = parseReplayFromFile(parsed);

  if (!replay) {
    throw new Error("この JSON には replay セクションがありません。");
  }

  return registerReplayExport(replay);
}

export const replaySessionRepository: SessionRepository = {
  async createSession() {
    throw new Error("復元セッションから新規セッションは作成できません。");
  },

  async getMessages(sessionId): Promise<Message[]> {
    return deepClone(getReplaySession(sessionId).currentState.messages);
  },

  async sendMessage(input: SendMessageInput): Promise<SendMessageAccepted> {
    const session = getReplaySession(input.sessionId);
    const nextTurn = session.scenario.turns[session.nextTurnIndex];

    if (!nextTurn) {
      throw new Error("この replay にはこれ以上再生できるやり取りがありません。");
    }

    session.activeTasks.set(nextTurn.taskId, {
      turnIndex: session.nextTurnIndex,
      pollIndex: 0,
      applied: false,
    });
    session.nextTurnIndex += 1;

    return {
      taskId: nextTurn.taskId,
      status: "processing",
    };
  },

  async getTaskStatus(sessionId, taskId): Promise<TaskStatusResult> {
    const session = getReplaySession(sessionId);
    const completedTask = session.completedTasks.get(taskId);
    if (completedTask) {
      return deepClone(completedTask);
    }

    const runtimeTask = session.activeTasks.get(taskId);
    if (!runtimeTask) {
      throw new Error("指定された復元タスクは見つかりません。");
    }

    const turn = session.scenario.turns[runtimeTask.turnIndex];
    const timeline =
      turn.timeline.length > 0
        ? turn.timeline
        : [
            {
              taskId: turn.taskId,
              status: "completed",
            } satisfies TaskStatusResult,
          ];
    const snapshot = deepClone(
      timeline[Math.min(runtimeTask.pollIndex, timeline.length - 1)],
    );

    if (runtimeTask.pollIndex < timeline.length - 1) {
      runtimeTask.pollIndex += 1;
      return snapshot;
    }

    if (!runtimeTask.applied && snapshot.status !== "processing") {
      session.currentState = materializeReplayState(turn.stateAfter);
      runtimeTask.applied = true;
      session.completedTasks.set(taskId, deepClone(snapshot));
      session.activeTasks.delete(taskId);
    }

    return snapshot;
  },

  async getModelVersions(sessionId): Promise<ModelVersion[]> {
    return deepClone(getReplaySession(sessionId).currentState.modelVersions);
  },

  async getModelDetail(sessionId, version): Promise<ModelDetail> {
    const session = getReplaySession(sessionId);
    const detail = session.currentState.modelDetailsByVersion[String(version.versionNumber)];
    if (!detail) {
      throw new Error("指定されたモデル詳細は replay に含まれていません。");
    }

    return deepClone(detail);
  },

  async getAssemblyData(sessionId, version): Promise<AssemblyData> {
    const session = getReplaySession(sessionId);
    const assemblyData =
      session.currentState.assemblyDataByVersion[String(version.versionNumber)];
    if (!assemblyData) {
      throw new Error("指定された組み立て手順は replay に含まれていません。");
    }

    return deepClone(assemblyData);
  },
};
