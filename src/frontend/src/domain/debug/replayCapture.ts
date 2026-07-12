import type {
  AssemblyData,
  Message,
  ModelDetail,
  ModelVersion,
  TaskStatusResult,
} from "../../types/api";

export type ReplayAttachment = {
  name: string;
  type: string;
  size: number;
  lastModified: number;
  dataUrl: string;
};

export type ReplayUserInput = {
  text: string;
  files: ReplayAttachment[];
};

export type ReplayStateSnapshot = {
  messages: Message[];
  modelVersions: ModelVersion[];
  modelDetailsByVersion: Record<string, ModelDetail>;
  assemblyDataByVersion: Record<string, AssemblyData>;
  modelObjSourcesByVersion: Record<string, string>;
};

export type ReplayTurn = {
  taskId: string;
  userInput: ReplayUserInput;
  timeline: TaskStatusResult[];
  stateAfter: ReplayStateSnapshot;
};

export type ReplayExport = {
  version: 1;
  exportedAt: string;
  sourceSessionId: string | null;
  sessionTitle: string | null;
  initialState: ReplayStateSnapshot;
  turns: ReplayTurn[];
};

type ReplayCaptureTurn = ReplayTurn & {
  stateLocked: boolean;
};

type ReplayCaptureSession = {
  title: string | null;
  initialState: ReplayStateSnapshot;
  currentState: ReplayStateSnapshot;
  turns: ReplayCaptureTurn[];
};

const replayCaptureSessions = new Map<string, ReplayCaptureSession>();

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneMessage(message: Message): Message {
  return {
    ...message,
    imageUrls: [...(message.imageUrls ?? [])],
  };
}

function cloneModelVersion(version: ModelVersion): ModelVersion {
  return {
    ...version,
    summaryParams: { ...version.summaryParams },
  };
}

function cloneModelDetail(detail: ModelDetail): ModelDetail {
  return {
    ...detail,
    summaryParams: { ...detail.summaryParams },
    parts: detail.parts.map((part) => ({
      ...part,
      meshIds: [...part.meshIds],
      dimensions: { ...part.dimensions },
      instances: (part.instances ?? []).map((instance) => ({
        ...instance,
        meshIds: [...instance.meshIds],
        dimensions: { ...instance.dimensions },
      })),
    })),
  };
}

function cloneAssemblyFastener(
  fastener: NonNullable<AssemblyData["steps"][number]["fasteners"]>[number],
) {
  return {
    ...fastener,
  };
}

function cloneAssemblyFastenerSummaryItem(
  fastener: NonNullable<AssemblyData["fastenerSummary"]>[number],
) {
  return {
    ...fastener,
  };
}

function cloneAssemblyData(data: AssemblyData): AssemblyData {
  return {
    ...data,
    purchaseItems: data.purchaseItems.map((item) => ({ ...item })),
    steps: data.steps.map((step) => ({
      ...step,
      involvedParts: [...step.involvedParts],
      involvedPartInstances: [...(step.involvedPartInstances ?? [])],
      completedParts: [...(step.completedParts ?? [])],
      completedPartInstances: [...(step.completedPartInstances ?? [])],
      partsAdded: [...(step.partsAdded ?? [])],
      fasteners: (step.fasteners ?? []).map(cloneAssemblyFastener),
      jointNotes: [...(step.jointNotes ?? [])],
      visualState: {
        activeMeshIds: [...step.visualState.activeMeshIds],
        cameraPosition: { ...step.visualState.cameraPosition },
      },
    })),
    fastenerSummary: (data.fastenerSummary ?? []).map(cloneAssemblyFastenerSummaryItem),
  };
}

function cloneReplayStateSnapshot(state: ReplayStateSnapshot): ReplayStateSnapshot {
  return {
    messages: state.messages.map(cloneMessage),
    modelVersions: state.modelVersions.map(cloneModelVersion),
    modelDetailsByVersion: Object.fromEntries(
      Object.entries(state.modelDetailsByVersion).map(([key, value]) => [
        key,
        cloneModelDetail(value),
      ]),
    ),
    assemblyDataByVersion: Object.fromEntries(
      Object.entries(state.assemblyDataByVersion).map(([key, value]) => [
        key,
        cloneAssemblyData(value),
      ]),
    ),
    modelObjSourcesByVersion: { ...state.modelObjSourcesByVersion },
  };
}

function cloneTaskStatusResult(taskStatus: TaskStatusResult): TaskStatusResult {
  return deepClone(taskStatus);
}

function createEmptyReplayState(): ReplayStateSnapshot {
  return {
    messages: [],
    modelVersions: [],
    modelDetailsByVersion: {},
    assemblyDataByVersion: {},
    modelObjSourcesByVersion: {},
  };
}

function getOrCreateReplayCaptureSession(sessionId: string) {
  const existing = replayCaptureSessions.get(sessionId);
  if (existing) {
    return existing;
  }

  const created: ReplayCaptureSession = {
    title: null,
    initialState: createEmptyReplayState(),
    currentState: createEmptyReplayState(),
    turns: [],
  };
  replayCaptureSessions.set(sessionId, created);
  return created;
}

function attachUserUploadsToMessages(messages: Message[], turns: ReplayCaptureTurn[]) {
  const replayableUploads = turns
    .map((turn) => turn.userInput)
    .filter((input) => input.files.length > 0);
  const consumedUploads = new Set<number>();

  return messages.map((message) => {
    if (message.role !== "user" || (message.imageUrls?.length ?? 0) > 0) {
      return message;
    }

    const uploadIndex = replayableUploads.findIndex((input, index) => {
      if (consumedUploads.has(index)) {
        return false;
      }

      return input.text === message.content;
    });

    if (uploadIndex === -1) {
      return message;
    }

    consumedUploads.add(uploadIndex);
    return {
      ...message,
      imageUrls: replayableUploads[uploadIndex].files.map((file) => file.dataUrl),
    };
  });
}

function syncReplaySnapshots(session: ReplayCaptureSession) {
  if (session.turns.length === 0) {
    session.initialState = cloneReplayStateSnapshot(session.currentState);
    return;
  }

  const latestTurn = session.turns[session.turns.length - 1];
  if (latestTurn.stateLocked) {
    return;
  }

  latestTurn.stateAfter = cloneReplayStateSnapshot(session.currentState);
}

export function recordReplaySessionTitle(sessionId: string, title: string | null | undefined) {
  if (!title) {
    return;
  }

  const session = getOrCreateReplayCaptureSession(sessionId);
  session.title = title;
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }

      reject(new Error(`Failed to encode file: ${file.name}`));
    };
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export async function createReplayUserInput(
  text: string,
  files: File[] = [],
): Promise<ReplayUserInput> {
  const replayFiles = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      type: file.type,
      size: file.size,
      lastModified: file.lastModified,
      dataUrl: await readFileAsDataUrl(file),
    })),
  );

  return {
    text,
    files: replayFiles,
  };
}

export function recordReplayTurnAccepted(
  sessionId: string,
  taskId: string,
  userInput: ReplayUserInput,
) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  const latestTurn = session.turns[session.turns.length - 1];
  if (latestTurn) {
    latestTurn.stateLocked = true;
  }

  session.turns.push({
    taskId,
    userInput: deepClone(userInput),
    timeline: [],
    stateAfter: cloneReplayStateSnapshot(session.currentState),
    stateLocked: false,
  });
}

export function recordReplayTaskStatus(sessionId: string, taskStatus: TaskStatusResult) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  const targetTurn = session.turns.find((turn) => turn.taskId === taskStatus.taskId);
  if (!targetTurn) {
    return;
  }

  targetTurn.timeline.push(cloneTaskStatusResult(taskStatus));
  if (taskStatus.status !== "processing") {
    targetTurn.stateAfter = cloneReplayStateSnapshot(session.currentState);
  }
}

export function recordReplayMessagesSnapshot(sessionId: string, messages: Message[]) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  session.currentState.messages = attachUserUploadsToMessages(
    messages.map(cloneMessage),
    session.turns,
  );
  syncReplaySnapshots(session);
}

export function recordReplayModelVersionsSnapshot(sessionId: string, versions: ModelVersion[]) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  session.currentState.modelVersions = versions.map(cloneModelVersion);
  syncReplaySnapshots(session);
}

export function recordReplayModelDetailSnapshot(sessionId: string, modelDetail: ModelDetail) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  session.currentState.modelDetailsByVersion[String(modelDetail.versionNumber)] =
    cloneModelDetail(modelDetail);
  syncReplaySnapshots(session);
}

export function recordReplayAssemblyDataSnapshot(sessionId: string, assemblyData: AssemblyData) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  session.currentState.assemblyDataByVersion[String(assemblyData.modelId)] = cloneAssemblyData(
    assemblyData,
  );
  syncReplaySnapshots(session);
}

export function recordReplayAssemblyDataSnapshotByVersion(
  sessionId: string,
  versionNumber: number,
  assemblyData: AssemblyData,
) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  session.currentState.assemblyDataByVersion[String(versionNumber)] = cloneAssemblyData(
    assemblyData,
  );
  syncReplaySnapshots(session);
}

export function recordReplayObjSource(
  sessionId: string,
  versionNumber: number,
  objSource: string,
) {
  const session = getOrCreateReplayCaptureSession(sessionId);
  session.currentState.modelObjSourcesByVersion[String(versionNumber)] = objSource;
  syncReplaySnapshots(session);
}

export function buildReplayExport(
  sessionId?: string | null,
  sessionTitle?: string | null,
): ReplayExport | null {
  if (!sessionId) {
    return null;
  }

  const session = replayCaptureSessions.get(sessionId);
  if (!session) {
    return null;
  }

  if (sessionTitle) {
    session.title = sessionTitle;
  }

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    sourceSessionId: sessionId,
    sessionTitle: session.title ?? sessionTitle ?? null,
    initialState: cloneReplayStateSnapshot(session.initialState),
    turns: session.turns.map((turn) => ({
      taskId: turn.taskId,
      userInput: deepClone(turn.userInput),
      timeline: turn.timeline.map(cloneTaskStatusResult),
      stateAfter: cloneReplayStateSnapshot(turn.stateAfter),
    })),
  };
}
