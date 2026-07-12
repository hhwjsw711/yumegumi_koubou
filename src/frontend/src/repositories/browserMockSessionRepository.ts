import {
  createArtworkDataUrl,
  createItemThumbDataUrl,
} from "../mocks/factories/mockArt";
import { assignDistinctPartColors } from "../domain/model/partColors";
import { formatPartDimensions } from "../domain/parts/formatPartDimensions";
import {
  createReplayUserInput,
  recordReplayAssemblyDataSnapshotByVersion,
  recordReplayMessagesSnapshot,
  recordReplayModelDetailSnapshot,
  recordReplayModelVersionsSnapshot,
  recordReplayObjSource,
  recordReplayTaskStatus,
  recordReplayTurnAccepted,
} from "../domain/debug/replayCapture";
import { chairObjSource } from "../features/model-viewer/chairObj";
import type {
  AssemblyData,
  AssemblyStep,
  CreateSessionResult,
  Message,
  ModelDetail,
  ModelVersion,
  Part,
  SendMessageAccepted,
  SendMessageInput,
  TaskStatusResult,
} from "../types/api";
import type { SessionRepository } from "./sessionRepository";

type StoredModel = {
  modelId: string;
  versionNumber: number;
  updatedAt: string;
  parts: Part[];
  assemblySteps: AssemblyStep[] | null;
};

type StoredSession = {
  sessionId: string;
  createdAt: string;
  messages: Message[];
  models: StoredModel[];
  counters: {
    message: number;
    task: number;
    concept: number;
  };
};

type StoredSessions = Record<string, StoredSession>;
type GeneratedData = NonNullable<NonNullable<TaskStatusResult["result"]>["generatedData"]>;

type MockTask = {
  sessionId: string;
  readyAt: number;
  applied: boolean;
  processingMessage: string;
  resultMessage: string;
  userMessage: Message;
  assistantMessage: Message;
  generatedData?: GeneratedData;
  apply?: (session: StoredSession) => void;
};

const sessions: StoredSessions = {};
const tasks = new Map<string, MockTask>();

function createEmptySession(sessionId: string): StoredSession {
  return {
    sessionId,
    createdAt: new Date().toISOString(),
    messages: [],
    models: [],
    counters: {
      message: 1,
      task: 1,
      concept: 0,
    },
  };
}

function getOrCreateSession(sessionId: string): StoredSession {
  const session = sessions[sessionId];
  if (session) {
    return session;
  }

  const nextSession = createEmptySession(sessionId);
  sessions[sessionId] = nextSession;
  return nextSession;
}

function saveSession(session: StoredSession) {
  sessions[session.sessionId] = session;
}

function makeTimestamp(offsetMs = 0) {
  return new Date(Date.now() + offsetMs).toISOString();
}

function encodeTextDataUrl(text: string) {
  return `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
}

function summarizeParts(parts: Part[], versionNumber: number, hasAssemblySteps: boolean) {
  const width = Math.max(...parts.map((part) => part.dimensions.width), 0);
  const height = Math.max(...parts.map((part) => part.dimensions.height), 0);
  const depth = Math.max(...parts.map((part) => part.dimensions.depth), 0);

  return {
    width,
    height,
    depth,
    concept: hasAssemblySteps
      ? `組み立て手順付きモデル v${versionNumber}`
      : `3Dモデル v${versionNumber}`,
  };
}

function buildThumbnailUrl(versionNumber: number, concept: string, hasAssemblySteps: boolean) {
  const palettes: Array<[string, string, string]> = hasAssemblySteps
    ? [
        ["#4d5f6e", "#273038", "#d7a15a"],
        ["#5f5340", "#2a2521", "#dda45f"],
      ]
    : [
        ["#315274", "#1a2431", "#d4a069"],
        ["#5a6f54", "#243225", "#c7a04c"],
      ];

  return createArtworkDataUrl(
    `v${versionNumber}`,
    concept,
    palettes[(versionNumber - 1) % palettes.length],
  );
}

function createAttachmentPreview(fileName: string) {
  return createArtworkDataUrl("参考画像", fileName, ["#5f7fc3", "#304d8f", "#94b8ff"]);
}

function createConceptImage(index: number, prompt: string) {
  const palettes: Array<[string, string, string]> = [
    ["#4d5f6e", "#273038", "#d7a15a"],
    ["#5f5340", "#2a2521", "#dda45f"],
    ["#48665a", "#21342d", "#d9b36b"],
  ];

  return createArtworkDataUrl(
    `案 ${String(index + 1).padStart(2, "0")}`,
    prompt,
    palettes[index % palettes.length],
  );
}

function createMessage(
  session: StoredSession,
  role: Message["role"],
  content: string,
  imageUrls: string[] = [],
  timestamp = makeTimestamp(),
): Message {
  const id = `msg_${session.counters.message++}`;
  return {
    id,
    role,
    content,
    imageUrls,
    createdAt: timestamp,
  };
}

function cloneMessage(message: Message): Message {
  return {
    ...message,
    imageUrls: [...(message.imageUrls ?? [])],
  };
}

function createPart(
  partId: number,
  name: string,
  materialType: string,
  width: number,
  height: number,
  depth: number,
  quantity: number,
  meshIds: string[] = [name],
): Part {
  return {
    partId: String(partId),
    numericId: partId,
    name,
    role: `${name}を構成する部材`,
    materialType,
    colorCode: "#c78f54",
    meshIds,
    dimensions: {
      width,
      height,
      depth,
    },
    notes: `${materialType} / 数量 ${quantity}`,
    quantity,
  };
}

export function createTemplate(versionNumber: number) {
  const templates = [
    {
      parts: [
        createPart(1, "天板", "アカシア集成材", 1200, 30, 400, 1),
        createPart(2, "側板", "SPF", 400, 450, 20, 2),
        createPart(3, "棚板", "SPF", 1100, 20, 300, 1),
      ],
      steps: [
        {
          stepNumber: 1,
          title: "側板を固定する",
          description: "基準面をそろえて、左右の側板を天板へ固定します。",
          involvedParts: ["1", "2"],
          completedParts: ["1", "2"],
          visualState: {
            activeMeshIds: ["part-1", "part-2"],
            cameraPosition: { x: 0, y: 170, z: 360 },
          },
        },
        {
          stepNumber: 2,
          title: "棚板を取り付ける",
          description: "中央の棚板を差し込み、全体の水平を確認します。",
          involvedParts: ["3"],
          completedParts: ["1", "2", "3"],
          visualState: {
            activeMeshIds: ["part-1", "part-2", "part-3"],
            cameraPosition: { x: 20, y: 180, z: 330 },
          },
        },
      ] satisfies AssemblyStep[],
    },
    {
      parts: [
        createPart(1, "天板", "オーク集成材", 1100, 30, 420, 1),
        createPart(2, "左フレーム", "黒皮鉄", 50, 700, 50, 1),
        createPart(3, "右フレーム", "黒皮鉄", 50, 700, 50, 1),
        createPart(4, "中棚", "合板", 860, 24, 300, 1),
        createPart(5, "背面ブレース", "スチールフラットバー", 980, 18, 6, 1),
      ],
      steps: [
        {
          stepNumber: 1,
          title: "天板と中棚を位置合わせする",
          description: "天板の下に中棚を配置し、左右の余白を確認します。",
          involvedParts: ["1", "4"],
          completedParts: ["1", "4"],
          visualState: {
            activeMeshIds: ["part-1", "part-4"],
            cameraPosition: { x: 0, y: 180, z: 430 },
          },
        },
        {
          stepNumber: 2,
          title: "左右フレームを固定する",
          description: "左右のフレームを固定し、全体の直角とねじれを確認します。",
          involvedParts: ["2", "3"],
          completedParts: ["1", "2", "3", "4"],
          visualState: {
            activeMeshIds: ["part-1", "part-2", "part-3", "part-4"],
            cameraPosition: { x: 40, y: 160, z: 380 },
          },
        },
        {
          stepNumber: 3,
          title: "背面ブレースを取り付ける",
          description: "背面ブレースを取り付けて、全体の剛性を安定させます。",
          involvedParts: ["5"],
          completedParts: ["1", "2", "3", "4", "5"],
          visualState: {
            activeMeshIds: ["part-1", "part-2", "part-3", "part-4", "part-5"],
            cameraPosition: { x: -20, y: 170, z: 360 },
          },
        },
      ] satisfies AssemblyStep[],
    },
  ];

  const template = templates[(versionNumber - 1) % templates.length];
  return {
    ...template,
    parts: assignDistinctPartColors(template.parts),
  };
}

function createChairTemplate() {
  const template = {
    parts: [
      createPart(1, "天板", "オーク集成材", 300, 45, 300, 1),
      createPart(2, "脚1", "アッシュ角材", 35, 420, 35, 1),
      createPart(3, "脚2", "アッシュ角材", 35, 420, 35, 1),
      createPart(4, "脚3", "アッシュ角材", 35, 420, 35, 1),
      createPart(5, "脚4", "アッシュ角材", 35, 420, 35, 1),
      createPart(6, "貫A", "アッシュ角材", 220, 40, 30, 1),
      createPart(7, "貫B", "アッシュ角材", 220, 40, 30, 1),
    ],
    steps: [
      {
        stepNumber: 1,
        title: "脚1と脚2を天板に固定する",
        description: "天板の裏面を基準にして、前側の脚2本を取り付けます。",
        involvedParts: ["1", "2", "3"],
        completedParts: ["1", "2", "3"],
        visualState: {
          activeMeshIds: ["天板", "脚1", "脚2"],
          cameraPosition: { x: 24, y: 160, z: 360 },
        },
      },
      {
        stepNumber: 2,
        title: "脚3と脚4を追加する",
        description: "残りの脚2本を固定し、4点で水平が出ていることを確認します。",
        involvedParts: ["4", "5"],
        completedParts: ["1", "2", "3", "4", "5"],
        visualState: {
          activeMeshIds: ["天板", "脚1", "脚2", "脚3", "脚4"],
          cameraPosition: { x: -20, y: 170, z: 360 },
        },
      },
      {
        stepNumber: 3,
        title: "貫Aと貫Bで補強する",
        description: "脚同士をつなぐ貫材を取り付け、座面下の剛性を安定させます。",
        involvedParts: ["6", "7"],
        completedParts: ["1", "2", "3", "4", "5", "6", "7"],
        visualState: {
          activeMeshIds: ["天板", "脚1", "脚2", "脚3", "脚4", "貫A", "貫B"],
          cameraPosition: { x: 0, y: 180, z: 330 },
        },
      },
    ] satisfies AssemblyStep[],
  };

  return {
    ...template,
    parts: assignDistinctPartColors(template.parts),
  };
}

function toModelVersion(model: StoredModel): ModelVersion {
  const hasAssemblySteps = Boolean(model.assemblySteps);
  const summaryParams = summarizeParts(model.parts, model.versionNumber, hasAssemblySteps);

  return {
    modelId: model.modelId,
    versionNumber: model.versionNumber,
    status: hasAssemblySteps ? "Confirmed" : "Draft",
    thumbnailUrl: buildThumbnailUrl(
      model.versionNumber,
      summaryParams.concept,
      hasAssemblySteps,
    ),
    summaryParams,
    createdAt: model.updatedAt,
    isSelected: false,
    safetyStatus: hasAssemblySteps ? "safe" : "unknown",
    hasObj: true,
    hasPartsList: true,
    hasAssemblySteps,
  };
}

function toModelDetail(model: StoredModel): ModelDetail {
  const version = toModelVersion(model);

  return {
    modelId: version.modelId,
    versionNumber: version.versionNumber,
    status: version.status,
    objUrl: encodeTextDataUrl(chairObjSource),
    thumbnailUrl: version.thumbnailUrl,
    safetyStatus: version.safetyStatus,
    summaryParams: version.summaryParams,
    parts: model.parts,
  };
}

function toAssemblyData(model: StoredModel): AssemblyData {
  return {
    modelId: model.modelId,
    purchaseItems: model.parts.map((part) => ({
      id: `purchase-${part.partId}`,
      name: part.name,
      dimensionsLabel: formatPartDimensions(part.dimensions),
      materialType: part.materialType,
      colorCode: part.colorCode,
      quantity: part.quantity ?? 1,
      imageUrl: createItemThumbDataUrl(part.name, part.colorCode),
      usage: part.notes,
    })),
    steps: model.assemblySteps ?? [],
  };
}

function createModelRecord(versionNumber: number, withAssemblySteps: boolean): StoredModel {
  const template = createChairTemplate();
  return {
    modelId: `model_${versionNumber}`,
    versionNumber,
    updatedAt: makeTimestamp(1000),
    parts: template.parts,
    assemblySteps: withAssemblySteps ? template.steps : null,
  };
}

function buildConceptTask(
  session: StoredSession,
  content: string,
  fileNames: string[],
): Omit<MockTask, "sessionId" | "readyAt" | "applied"> {
  const conceptIndex = session.counters.concept++;

  return {
    processingMessage: "イメージ案を生成しています...",
    resultMessage: "完了しました。",
    userMessage: createMessage(
      session,
      "user",
      content,
      fileNames.map(createAttachmentPreview),
    ),
    assistantMessage: createMessage(
      session,
      "assistant",
      "イメージ案を生成しました。方向性がよければ、このまま3Dモデル化できます。",
      [createConceptImage(conceptIndex, content || "家具のデザイン案")],
      makeTimestamp(1000),
    ),
  };
}

function buildModelTask(
  session: StoredSession,
  content: string,
  fileNames: string[],
): Omit<MockTask, "sessionId" | "readyAt" | "applied"> {
  const versionNumber = session.models.length + 1;
  const model = createModelRecord(versionNumber, false);

  return {
    processingMessage: "3Dモデルを生成しています...",
    resultMessage: "完了しました。",
    userMessage: createMessage(
      session,
      "user",
      content,
      fileNames.map(createAttachmentPreview),
    ),
    assistantMessage: createMessage(
      session,
      "assistant",
      "3Dモデル案を作成しました。形状と部品構成を確認してください。",
      [],
      model.updatedAt,
    ),
    generatedData: {
      modelId: model.modelId,
      versionNumber: model.versionNumber,
      hasObj: true,
      hasPartsList: true,
      hasAssemblySteps: false,
    },
    apply(nextSession) {
      nextSession.models.push(model);
    },
  };
}

function buildAssemblyTask(
  session: StoredSession,
  content: string,
  fileNames: string[],
): Omit<MockTask, "sessionId" | "readyAt" | "applied"> {
  const latestModel = session.models[session.models.length - 1];
  const nextModel = latestModel
    ? {
        ...latestModel,
        updatedAt: makeTimestamp(1000),
        assemblySteps: createChairTemplate().steps,
      }
    : createModelRecord(1, true);

  return {
    processingMessage: "組み立て手順を生成しています...",
    resultMessage: "完了しました。",
    userMessage: createMessage(
      session,
      "user",
      content,
      fileNames.map(createAttachmentPreview),
    ),
    assistantMessage: createMessage(
      session,
      "assistant",
      "現在のモデルに組み立て手順を追加しました。",
      [],
      nextModel.updatedAt,
    ),
    generatedData: {
      modelId: nextModel.modelId,
      versionNumber: nextModel.versionNumber,
      hasObj: true,
      hasPartsList: true,
      hasAssemblySteps: true,
    },
    apply(nextSession) {
      const existingIndex = nextSession.models.findIndex(
        (model) => model.versionNumber === nextModel.versionNumber,
      );

      if (existingIndex >= 0) {
        nextSession.models[existingIndex] = nextModel;
        return;
      }

      nextSession.models.push(nextModel);
    },
  };
}

function createTaskPlan(session: StoredSession, content: string, fileNames: string[]) {
  const normalized = content.toLowerCase();

  if (
    content.includes("組み立て") ||
    content.includes("組立") ||
    content.includes("手順") ||
    content.includes("assembly")
  ) {
    return buildAssemblyTask(session, content, fileNames);
  }

  if (
    normalized.includes("3d") ||
    content.includes("モデル") ||
    normalized.includes("obj") ||
    content.includes("寸法") ||
    content.includes("設計")
  ) {
    return buildModelTask(session, content, fileNames);
  }

  return buildConceptTask(session, content, fileNames);
}

function ensureTaskCompleted(taskId: string): MockTask {
  const task = tasks.get(taskId);
  if (!task) {
    throw new Error("タスクが見つかりません。");
  }

  if (task.applied || Date.now() < task.readyAt) {
    return task;
  }

  const session = getOrCreateSession(task.sessionId);
  session.messages.push(task.userMessage, task.assistantMessage);
  task.apply?.(session);
  task.applied = true;
  saveSession(session);
  return task;
}

export const browserMockSessionRepository: SessionRepository = {
  async createSession(): Promise<CreateSessionResult> {
    const sessionId = crypto.randomUUID();
    const session = createEmptySession(sessionId);
    saveSession(session);
    return {
      sessionId,
      createdAt: session.createdAt,
    };
  },

  async getMessages(sessionId): Promise<Message[]> {
    const messages = getOrCreateSession(sessionId).messages.map(cloneMessage);
    recordReplayMessagesSnapshot(sessionId, messages);
    return messages;
  },

  async sendMessage(input: SendMessageInput): Promise<SendMessageAccepted> {
    const session = getOrCreateSession(input.sessionId);
    const replayUserInput = await createReplayUserInput(input.text, input.files ?? []);
    const taskId = `task_${session.counters.task++}`;
    const plan = createTaskPlan(
      session,
      input.text,
      (input.files ?? []).map((file) => file.name),
    );
    saveSession(session);

    tasks.set(taskId, {
      sessionId: input.sessionId,
      readyAt: Date.now() + 1000,
      applied: false,
      ...plan,
    });
    recordReplayTurnAccepted(input.sessionId, taskId, replayUserInput);

    return {
      taskId,
      status: "processing",
    };
  },

  async getTaskStatus(sessionId, taskId): Promise<TaskStatusResult> {
    const task = tasks.get(taskId);
    if (!task || task.sessionId !== sessionId) {
      throw new Error("タスクが見つかりません。");
    }

    const resolvedTask = ensureTaskCompleted(taskId);

    if (!resolvedTask.applied) {
      const taskStatus = {
        taskId,
        status: "processing",
        message: resolvedTask.processingMessage,
      } satisfies TaskStatusResult;
      recordReplayTaskStatus(sessionId, taskStatus);
      return taskStatus;
    }

    const taskStatus = {
      taskId,
      status: "completed",
      message: resolvedTask.resultMessage,
      result: {
        messageId: resolvedTask.assistantMessage.id,
        response: {
          role: "assistant",
          content: resolvedTask.assistantMessage.content,
          imageUrls: resolvedTask.assistantMessage.imageUrls ?? [],
          timestamp: resolvedTask.assistantMessage.createdAt,
        },
        generatedData: resolvedTask.generatedData,
      },
    } satisfies TaskStatusResult;
    recordReplayTaskStatus(sessionId, taskStatus);
    return taskStatus;
  },

  async getModelVersions(sessionId): Promise<ModelVersion[]> {
    const versions = getOrCreateSession(sessionId).models.map(toModelVersion);
    recordReplayModelVersionsSnapshot(sessionId, versions);
    return versions;
  },

  async getModelDetail(sessionId, version): Promise<ModelDetail> {
    const model = getOrCreateSession(sessionId).models.find(
      (candidate) => candidate.versionNumber === version.versionNumber,
    );

    if (!model) {
      throw new Error("モデルが見つかりません。");
    }

    const modelDetail = toModelDetail(model);
    recordReplayObjSource(sessionId, version.versionNumber, chairObjSource);
    recordReplayModelDetailSnapshot(sessionId, modelDetail);
    return modelDetail;
  },

  async getAssemblyData(sessionId, version): Promise<AssemblyData> {
    const model = getOrCreateSession(sessionId).models.find(
      (candidate) => candidate.versionNumber === version.versionNumber,
    );

    if (!model || !model.assemblySteps) {
      throw new Error("組み立て手順が見つかりません。");
    }

    const assemblyData = toAssemblyData(model);
    recordReplayAssemblyDataSnapshotByVersion(sessionId, version.versionNumber, assemblyData);
    return assemblyData;
  },
};
