import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { EmptyState } from "../../components/common/EmptyState";
import { toUserFacingErrorMessage } from "../../domain/errors/userFacingErrors";
import { buildImageCandidates } from "../../domain/messages/buildImageCandidates";
import { localizeTaskProgressMessage } from "../../domain/messages/localizeTaskProgressMessage";
import { stripMarkdownFormatting } from "../../domain/messages/stripMarkdownFormatting";
import {
  defaultMaterialPreset,
  type MaterialPreset,
} from "../../domain/model/materialPresets";
import { buildSessionView } from "../../domain/session/buildSessionView";
import { recordSessionHistory } from "../../domain/session/sessionHistory";
import {
  getPersistedSessionRuns,
  setPersistedSessionRuns,
} from "../../domain/session/sessionRuns";
import {
  getPersistedSessionTitle,
  setPersistedSessionTitle,
} from "../../domain/session/sessionTitles";
import { AssemblyPanel } from "../../features/assembly/AssemblyPanel";
import { ConversationPanel } from "../../features/conversation/ConversationPanel";
import { PromptComposer } from "../../features/conversation/PromptComposer";
import { ImageAssistPanel } from "../../features/image-assist/ImageAssistPanel";
import { ModelViewerPanel } from "../../features/model-viewer/ModelViewerPanel";
import { exportAssemblyManualPdf } from "../../features/pdf-export/exportAssemblyManualPdf";
import { AppHeader } from "../../features/session-header/AppHeader";
import { AppShell } from "../../layouts/AppShell";
import { sessionRepository } from "../../repositories/appSessionRepository";
import type {
  AgentRun,
  AssemblyData,
  Message,
  ModelDetail,
  ModelVersion,
  TaskStatusResult,
} from "../../types/api";

type WorkspaceTab = "image" | "model" | "steps";
type TemporaryUserUpload = {
  localMessageId: string;
  content: string;
  imageUrls: string[];
  matchedMessageId?: string;
};

type RequestError = Error & {
  status?: number;
  errorCode?: string;
};

const taskLookupInitialDelayMs = 2000;
const taskLookupRetryDelayMs = 1000;
const taskLookupRetryWindowMs = 300000;

function wait(ms: number) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function shouldRetryTaskLookup(error: unknown) {
  const requestError = error as RequestError | null;
  if (requestError?.status === 404) {
    return true;
  }

  if (
    typeof requestError?.errorCode === "string" &&
    requestError.errorCode.toLowerCase().includes("task_not_found")
  ) {
    return true;
  }

  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("task_not_found") ||
    message.includes("指定されたタスクは見つかりません") ||
    message.includes("task was not found") ||
    message.includes("request failed with status 404") ||
    message.includes("リクエストに失敗しました: 404")
  );
}

function formatRunStatus(status: AgentRun["status"]) {
  if (status === "success") return "完了";
  if (status === "running") return "実行中";
  if (status === "warning") return "注意";
  if (status === "error") return "エラー";
  if (status === "retrying") return "再試行中";
  return "待機中";
}

function formatRunTime(run: AgentRun) {
  if (!run.endedAt || run.startedAt === run.endedAt) {
    return run.startedAt;
  }

  return `${run.startedAt} - ${run.endedAt}`;
}

function formatStatusPreviewText(run: AgentRun) {
  const sourceText = run.detail.trim() || run.summary.trim() || "処理状況を表示しています。";
  const normalizedText = stripMarkdownFormatting(sourceText).replace(/\s+/g, " ").trim();

  if (normalizedText.length <= 100) {
    return normalizedText;
  }

  return `${normalizedText.slice(0, 100).trimEnd()}...`;
}

const runTimeFormatter = new Intl.DateTimeFormat("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatClockTime(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return runTimeFormatter.format(date);
  }

  return typeof value === "string" ? value : "";
}

function createTemporaryMessage(
  role: Message["role"],
  content: string,
  options?: Partial<Pick<Message, "id" | "imageUrls" | "createdAt" | "isPending">>,
): Message {
  return {
    id: options?.id ?? `temp-${role}-${crypto.randomUUID()}`,
    role,
    content,
    imageUrls: options?.imageUrls ?? [],
    isPending: options?.isPending ?? false,
    createdAt: options?.createdAt ?? new Date().toISOString(),
  };
}

function createTaskAssistantMessageId(taskId: string) {
  return `temp-assistant-${taskId}`;
}

function getTaskFailureMessage(task: TaskStatusResult) {
  return toUserFacingErrorMessage(
    task.result?.errorMessage ?? task.message,
    "処理に失敗しました。",
  );
}

function upsertMessage(current: Message[], nextMessage: Message) {
  const existingIndex = current.findIndex((message) => message.id === nextMessage.id);
  if (existingIndex === -1) {
    return [...current, nextMessage];
  }

  return current.map((message, index) => (index === existingIndex ? nextMessage : message));
}

function buildTaskAssistantMessage(
  taskId: string,
  task: TaskStatusResult,
  existingMessage?: Message,
) {
  const existingResponse = task.result?.response;
  const fallbackContent =
    task.status === "failed"
      ? getTaskFailureMessage(task)
      : task.status === "processing"
        ? localizeTaskProgressMessage(task.message)
        : task.message ?? "処理が完了しました。";

  return createTemporaryMessage("assistant", existingResponse?.content ?? fallbackContent, {
    id: createTaskAssistantMessageId(taskId),
    imageUrls: existingResponse?.imageUrls ?? [],
    isPending: task.status === "processing" && !existingResponse,
    createdAt: existingResponse?.timestamp ?? existingMessage?.createdAt,
  });
}

function upsertTaskAssistantMessage(current: Message[], taskId: string, task: TaskStatusResult) {
  const messageId = createTaskAssistantMessageId(taskId);
  const existingMessage = current.find((message) => message.id === messageId);
  return upsertMessage(current, buildTaskAssistantMessage(taskId, task, existingMessage));
}

function mergeTemporaryUploadsIntoMessages(
  sourceMessages: Message[],
  temporaryUploads: TemporaryUserUpload[],
) {
  const assignedMessageIds = new Set<string>();

  const attachUpload = (message: Message, upload: TemporaryUserUpload) => {
    assignedMessageIds.add(message.id);
    upload.matchedMessageId = message.id;

    return {
      ...message,
      imageUrls: upload.imageUrls,
    };
  };

  return sourceMessages.map((message) => {
    if (
      message.role !== "user" ||
      assignedMessageIds.has(message.id) ||
      (message.imageUrls?.length ?? 0) > 0
    ) {
      return message;
    }

    const matchedUpload = temporaryUploads.find(
      (upload) => upload.matchedMessageId === message.id && upload.imageUrls.length > 0,
    );
    if (matchedUpload) {
      return attachUpload(message, matchedUpload);
    }

    const nextUpload = temporaryUploads.find(
      (upload) =>
        !upload.matchedMessageId &&
        upload.content === message.content &&
        upload.imageUrls.length > 0,
    );
    if (nextUpload) {
      return attachUpload(message, nextUpload);
    }

    return message;
  });
}

function getLatestModelVersion(versions: ModelVersion[]) {
  return versions[versions.length - 1] ?? null;
}

function detectCompletedWorkspaceTab(
  task: TaskStatusResult,
  previousLatestVersion: ModelVersion | null,
  latestVersion: ModelVersion | null,
) {
  const responseText = `${task.message ?? ""}\n${task.result?.response?.content ?? ""}`.toLowerCase();
  const hasImages = (task.result?.response?.imageUrls.length ?? 0) > 0;
  const latestVersionChanged =
    latestVersion?.versionNumber !== undefined &&
    latestVersion.versionNumber !== previousLatestVersion?.versionNumber;
  const gainedModel =
    Boolean(latestVersion?.hasObj) &&
    (latestVersionChanged || !previousLatestVersion?.hasObj);
  const gainedAssembly =
    Boolean(latestVersion?.hasAssemblySteps) &&
    (latestVersionChanged || !previousLatestVersion?.hasAssemblySteps);
  const assemblyCompleted =
    /組み立て.*完了|組立.*完了|assembly.*completed|assembly.*done/.test(responseText);
  const modelCompleted =
    /3d.*完了|モデル.*完了|obj.*完了|3d model.*completed|model creation completed/.test(
      responseText,
    );

  if (
    latestVersion?.hasAssemblySteps &&
    (gainedAssembly || assemblyCompleted)
  ) {
    return "steps" as const;
  }

  if (
    latestVersion?.hasObj &&
    (gainedModel || modelCompleted)
  ) {
    return "model" as const;
  }

  if (hasImages) {
    return "image" as const;
  }

  if (latestVersion?.hasAssemblySteps) {
    return "steps" as const;
  }

  if (latestVersion?.hasObj) {
    return "model" as const;
  }

  return null;
}

type RunTaskKind = "image" | "model" | "assembly" | "generic";

function normalizeStatusText(text?: string | null) {
  return stripMarkdownFormatting(text ?? "").replace(/\s+/g, " ").trim();
}

function looksLikeShortJapaneseStatus(text?: string | null) {
  const normalized = normalizeStatusText(text);
  if (!normalized) {
    return false;
  }

  return (
    /[\u3040-\u30ff\u3400-\u9fff]/.test(normalized) &&
    normalized.length <= 72 &&
    !/[#>*`]/.test(normalized)
  );
}

function inferRunTaskKindFromText(text: string): RunTaskKind {
  const normalized = normalizeStatusText(text).toLowerCase();

  if (/組み立て|組立|手順|説明書|assembly|manual|instruction|step/.test(normalized)) {
    return "assembly";
  }

  if (/3d|obj|モデル|設計|図面|four view|四面図|model/.test(normalized)) {
    return "model";
  }

  if (/画像|イメージ|image|concept|render/.test(normalized)) {
    return "image";
  }

  return "generic";
}

function inferRunTaskKind(task: TaskStatusResult, fallbackSummary: string): RunTaskKind {
  if (task.result?.generatedData?.hasAssemblySteps) {
    return "assembly";
  }

  if (task.result?.generatedData?.hasObj) {
    return "model";
  }

  if ((task.result?.response?.imageUrls.length ?? 0) > 0) {
    return "image";
  }

  return inferRunTaskKindFromText(
    [task.message, task.result?.response?.content, fallbackSummary].filter(Boolean).join("\n"),
  );
}

function getRunLabel(kind: RunTaskKind) {
  if (kind === "assembly") return "組み立て手順生成";
  if (kind === "model") return "3Dモデル生成";
  if (kind === "image") return "イメージ案生成";
  return "生成処理";
}

function getRunProgressSummary(kind: RunTaskKind) {
  if (kind === "assembly") return "組み立て手順を生成しています。";
  if (kind === "model") return "3Dモデルを生成しています。";
  if (kind === "image") return "イメージ案を生成しています。";
  return "処理を進めています。";
}

function getRunCompletedSummary(kind: RunTaskKind) {
  if (kind === "assembly") return "組み立て手順の生成が完了しました。";
  if (kind === "model") return "3Dモデルの生成が完了しました。";
  if (kind === "image") return "イメージ案の生成が完了しました。";
  return "処理が完了しました。";
}

function getRunCompletedDetail(kind: RunTaskKind) {
  if (kind === "assembly") return "組み立て手順を更新し、画面に反映しました。";
  if (kind === "model") return "3Dモデルを更新し、画面に反映しました。";
  if (kind === "image") return "生成したイメージを画面に反映しました。";
  return "最新の結果を画面に反映しました。";
}

function getRunProgressDetail(task: TaskStatusResult, kind: RunTaskKind) {
  if (looksLikeShortJapaneseStatus(task.message)) {
    return normalizeStatusText(task.message);
  }

  const localized = normalizeStatusText(localizeTaskProgressMessage(task.message));
  if (looksLikeShortJapaneseStatus(localized)) {
    return localized;
  }

  return getRunProgressSummary(kind);
}

function buildRunPresentation(task: TaskStatusResult, fallbackSummary: string) {
  if (task.status === "failed") {
    const failureMessage = getTaskFailureMessage(task);
    return {
      label: "生成処理",
      summary: failureMessage,
      detail: failureMessage,
    };
  }

  const kind = inferRunTaskKind(task, fallbackSummary);

  if (task.status === "processing") {
    return {
      label: getRunLabel(kind),
      summary: getRunProgressSummary(kind),
      detail: getRunProgressDetail(task, kind),
    };
  }

  return {
    label: getRunLabel(kind),
    summary: getRunCompletedSummary(kind),
    detail: looksLikeShortJapaneseStatus(task.message)
      ? normalizeStatusText(task.message)
      : getRunCompletedDetail(kind),
  };
}

function createRun(taskId: string, summary: string): AgentRun {
  const startedAt = formatClockTime(new Date());
  const kind = inferRunTaskKindFromText(summary);

  return {
    id: taskId,
    label: getRunLabel(kind),
    agent: "APIバックエンド",
    status: "running",
    startedAt,
    summary: getRunProgressSummary(kind),
    detail: getRunProgressSummary(kind),
  };

  return {
    id: taskId,
    label: "バックエンド処理",
    agent: "APIモック",
    status: "running",
    startedAt,
    summary,
    detail: "タスクを受け付けました。完了まで状態を確認しています。",
  };
}

function updateRun(
  currentRuns: AgentRun[],
  taskId: string,
  task: TaskStatusResult,
  fallbackSummary: string,
) {
  const presentation = buildRunPresentation(task, fallbackSummary);
  const resolvedStatus: AgentRun["status"] =
    task.status === "completed"
      ? "success"
      : task.status === "failed"
        ? "error"
        : "running";
  const resolvedRun =
    currentRuns.find((run) => run.id === taskId) ?? createRun(taskId, fallbackSummary);

  return [
    {
      ...resolvedRun,
      label: presentation.label,
      status: resolvedStatus,
      summary: presentation.summary,
      detail: presentation.detail,
      endedAt: task.status === "processing" ? undefined : formatClockTime(new Date()),
    },
    ...currentRuns.filter((run) => run.id !== taskId),
  ];

  const nextStatus: AgentRun["status"] =
    task.status === "completed"
      ? "success"
      : task.status === "failed"
        ? "error"
        : "running";
  const nextSummary =
    task.status === "failed"
      ? getTaskFailureMessage(task)
      : task.result?.response?.content ?? task.message ?? fallbackSummary;
  const nextDetail =
    task.status === "failed"
      ? getTaskFailureMessage(task)
      : task.message ?? "処理中です...";

  const nextRun =
    currentRuns.find((run) => run.id === taskId) ?? createRun(taskId, fallbackSummary);

  return [
    {
      ...nextRun,
      status: nextStatus,
      summary: nextSummary,
      detail: nextDetail,
      endedAt:
        task.status === "processing" ? undefined : formatClockTime(new Date()),
    },
    ...currentRuns.filter((run) => run.id !== taskId),
  ];
}

export function WorkspacePage() {
  const { sessionId } = useParams();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [baseDataSessionId, setBaseDataSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRun[]>([]);
  const [modelVersions, setModelVersions] = useState<ModelVersion[]>([]);
  const [currentModel, setCurrentModel] = useState<ModelDetail | null>(null);
  const [assemblyData, setAssemblyData] = useState<AssemblyData | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [isRunTimelineOpen, setIsRunTimelineOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("image");
  const [pendingAutoTab, setPendingAutoTab] = useState<WorkspaceTab | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [sessionTitle, setSessionTitle] = useState<string | null>(null);
  const [saveState, setSaveState] = useState("保存済み");
  const [activeTaskStatus, setActiveTaskStatus] = useState<
    "processing" | "completed" | "failed" | undefined
  >(undefined);
  const previousImageCountRef = useRef(0);
  const temporaryUploadsRef = useRef<TemporaryUserUpload[]>([]);
  const selectedMaterialPreset: MaterialPreset = defaultMaterialPreset;

  const hasCurrentSessionBaseData = baseDataSessionId === sessionId;
  const visibleMessages = hasCurrentSessionBaseData ? messages : [];
  const visibleAgentRuns = hasCurrentSessionBaseData ? agentRuns : [];
  const visibleModelVersions = hasCurrentSessionBaseData ? modelVersions : [];
  const visibleCurrentModel = hasCurrentSessionBaseData ? currentModel : null;
  const visibleAssemblyData = hasCurrentSessionBaseData ? assemblyData : null;
  const visibleActiveTaskStatus = hasCurrentSessionBaseData ? activeTaskStatus : undefined;
  const images = buildImageCandidates(visibleMessages);
  const selectedVersion =
    visibleModelVersions.find((version) => version.modelId === selectedModelId) ??
    visibleModelVersions[visibleModelVersions.length - 1];
  const canOpenModelTab = Boolean(selectedVersion?.hasObj && visibleCurrentModel);
  const canOpenStepsTab = Boolean(selectedVersion?.hasAssemblySteps && visibleAssemblyData);
  const session = useMemo(
    () =>
      sessionId
        ? buildSessionView({
            sessionId,
            selectedVersion,
            taskStatus: visibleActiveTaskStatus,
            saveState: isExportingPdf ? "PDF出力中" : saveState,
            sessionTitle,
          })
        : null,
    [
      isExportingPdf,
      saveState,
      selectedVersion,
      sessionId,
      sessionTitle,
      visibleActiveTaskStatus,
    ],
  );

  useEffect(() => {
    if (!sessionId) {
      setSessionTitle(null);
      return;
    }

    setSessionTitle(getPersistedSessionTitle(sessionId));
  }, [sessionId]);

  function handleSessionTitleChange(nextTitle: string) {
    if (!sessionId) {
      return;
    }

    setSessionTitle(setPersistedSessionTitle(sessionId, nextTitle));
  }

  useEffect(() => {
    if (!sessionId || baseDataSessionId !== sessionId) {
      return;
    }

    setPersistedSessionRuns(sessionId, agentRuns);
  }, [agentRuns, baseDataSessionId, sessionId]);

  useEffect(() => {
    const preventFileDropNavigation = (event: DragEvent) => {
      const transfer = event.dataTransfer;
      if (!transfer) {
        return;
      }

      const hasFiles =
        transfer.files.length > 0 || Array.from(transfer.types).includes("Files");
      if (!hasFiles) {
        return;
      }

      event.preventDefault();
    };

    window.addEventListener("dragover", preventFileDropNavigation);
    window.addEventListener("drop", preventFileDropNavigation);

    return () => {
      window.removeEventListener("dragover", preventFileDropNavigation);
      window.removeEventListener("drop", preventFileDropNavigation);
    };
  }, []);

  useEffect(() => {
    const activeImageUrls = new Set(messages.flatMap((message) => message.imageUrls ?? []));

    temporaryUploadsRef.current = temporaryUploadsRef.current.filter((upload) => {
      const isActive = upload.imageUrls.some((url) => activeImageUrls.has(url));
      if (isActive) {
        return true;
      }

      for (const url of upload.imageUrls) {
        URL.revokeObjectURL(url);
      }
      return false;
    });
  }, [messages]);

  useEffect(() => {
    return () => {
      for (const upload of temporaryUploadsRef.current) {
        for (const url of upload.imageUrls) {
          URL.revokeObjectURL(url);
        }
      }
      temporaryUploadsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (images.length === 0) {
      setSelectedImageId(null);
      previousImageCountRef.current = 0;
      return;
    }

    const hasNewImages = images.length > previousImageCountRef.current;

    setSelectedImageId((current) => {
      if (hasNewImages) {
        return images[0].id;
      }

      return current && images.some((image) => image.id === current)
        ? current
        : images[0].id;
    });

    previousImageCountRef.current = images.length;
  }, [images]);

  useEffect(() => {
    if (workspaceTab === "steps" && !canOpenStepsTab) {
      setWorkspaceTab(canOpenModelTab ? "model" : "image");
      return;
    }

    if (workspaceTab === "model" && !canOpenModelTab) {
      setWorkspaceTab("image");
    }
  }, [canOpenModelTab, canOpenStepsTab, workspaceTab]);

  useEffect(() => {
    if (pendingAutoTab === "steps") {
      if (canOpenStepsTab && assemblyData) {
        setWorkspaceTab("steps");
        setPendingAutoTab(null);
      }
      return;
    }

    if (pendingAutoTab === "model") {
      if (canOpenModelTab) {
        setWorkspaceTab("model");
        setPendingAutoTab(null);
      }
      return;
    }

    if (pendingAutoTab === "image") {
      setWorkspaceTab("image");
      setPendingAutoTab(null);
    }
  }, [assemblyData, canOpenModelTab, canOpenStepsTab, pendingAutoTab]);

  useEffect(() => {
    if (!sessionId || !session) {
      return;
    }

    if (baseDataSessionId !== sessionId) {
      return;
    }

    recordSessionHistory({
      sessionId,
      title: session.title,
      lastVisitedPath: `/sessions/${sessionId}/workspace`,
      lastModelVersion: selectedVersion?.versionNumber,
    });
  }, [baseDataSessionId, selectedVersion?.versionNumber, session, sessionId]);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    const currentSessionId = sessionId;
    let cancelled = false;

    async function loadBaseData() {
      setIsLoading(true);
      setError(null);
      setBaseDataSessionId(null);
      setMessages([]);
      setAgentRuns(getPersistedSessionRuns(currentSessionId));
      setModelVersions([]);
      setCurrentModel(null);
      setAssemblyData(null);
      setSelectedImageId(null);
      setSelectedModelId(null);
      setSelectedPartId(null);
      setPendingAutoTab(null);
      setActiveTaskStatus(undefined);
      setIsRunTimelineOpen(false);
      previousImageCountRef.current = 0;

      try {
        const [messageData, versionData] = await Promise.all([
          sessionRepository.getMessages(currentSessionId),
          sessionRepository.getModelVersions(currentSessionId),
        ]);

        if (cancelled) {
          return;
        }

        setMessages(
          mergeTemporaryUploadsIntoMessages(messageData, temporaryUploadsRef.current),
        );
        setModelVersions(versionData);
        setSelectedModelId((current) => {
          if (current && versionData.some((version) => version.modelId === current)) {
            return current;
          }
          return versionData[versionData.length - 1]?.modelId ?? null;
        });
        setBaseDataSessionId(currentSessionId);
      } catch (loadError) {
        if (!cancelled) {
          setBaseDataSessionId(null);
          setError(
            loadError instanceof Error ? loadError.message : "ワークスペースの読み込みに失敗しました。",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadBaseData();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !selectedVersion || baseDataSessionId !== sessionId) {
      setCurrentModel(null);
      setAssemblyData(null);
      setSelectedPartId(null);
      return;
    }

    const currentSessionId = sessionId;
    let cancelled = false;

    async function loadModelData() {
      setCurrentModel(null);
      setAssemblyData(null);
      setSelectedPartId(null);

      try {
        const modelDetail =
          selectedVersion.hasObj || selectedVersion.hasPartsList
            ? await sessionRepository.getModelDetail(currentSessionId, selectedVersion)
            : null;
        const assembly =
          selectedVersion.hasAssemblySteps && modelDetail
            ? await sessionRepository.getAssemblyData(
                currentSessionId,
                selectedVersion,
                modelDetail,
              )
            : null;

        if (cancelled) {
          return;
        }

        setCurrentModel(modelDetail);
        setAssemblyData(assembly);
        setSelectedPartId(null);
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error ? loadError.message : "モデル情報の読み込みに失敗しました。",
          );
        }
      }
    }

    void loadModelData();

    return () => {
      cancelled = true;
    };
  }, [baseDataSessionId, selectedVersion, sessionId]);

  async function refreshWorkspaceData(preferredVersionNumber?: number) {
    if (!sessionId) {
      return null;
    }

    const [messageData, versionData] = await Promise.all([
      sessionRepository.getMessages(sessionId),
      sessionRepository.getModelVersions(sessionId),
    ]);

    setMessages(mergeTemporaryUploadsIntoMessages(messageData, temporaryUploadsRef.current));
    setModelVersions(versionData);

    const preferredVersion = preferredVersionNumber
      ? versionData.find((version) => version.versionNumber === preferredVersionNumber)
      : undefined;
    const fallbackVersion = versionData[versionData.length - 1];

    if (preferredVersion) {
      setSelectedModelId(preferredVersion.modelId);
      return {
        versions: versionData,
        selectedVersion: preferredVersion,
      };
    }

    if (fallbackVersion) {
      setSelectedModelId(fallbackVersion.modelId);
    }

    return {
      versions: versionData,
      selectedVersion: fallbackVersion ?? null,
    };
  }

  async function pollTask(
    taskId: string,
    fallbackSummary: string,
    previousLatestVersion: ModelVersion | null,
  ) {
    if (!sessionId) {
      return;
    }

    const lookupStartTime = Date.now();
    await wait(taskLookupInitialDelayMs);

    while (true) {
      let task: TaskStatusResult;

      try {
        task = await sessionRepository.getTaskStatus(sessionId, taskId);
      } catch (taskLookupError) {
        if (shouldRetryTaskLookup(taskLookupError)) {
          if (Date.now() - lookupStartTime < taskLookupRetryWindowMs) {
            await wait(taskLookupRetryDelayMs);
            continue;
          }

          throw new Error(
            "バックエンドのタスク登録待ちが5分でタイムアウトしました。しばらく待ってから再試行してください。",
          );
        }

        if (taskLookupError instanceof Error) {
          throw new Error(toUserFacingErrorMessage(taskLookupError));
        }

        throw taskLookupError;
      }

      setActiveTaskStatus(task.status);
      setAgentRuns((current) => updateRun(current, taskId, task, fallbackSummary));
      setMessages((current) => upsertTaskAssistantMessage(current, taskId, task));

      if (task.status === "processing") {
        await wait(1200);
        continue;
      }

      if (task.status === "failed") {
        setSaveState("失敗");
        setActiveTaskStatus(undefined);
        throw new Error(getTaskFailureMessage(task));
      }

      const generatedVersionNumber = task.result?.generatedData?.versionNumber;
      const refreshResult = await refreshWorkspaceData(generatedVersionNumber);
      const latestVersion = refreshResult?.selectedVersion ?? getLatestModelVersion(refreshResult?.versions ?? []);
      const nextTab = detectCompletedWorkspaceTab(
        task,
        previousLatestVersion,
        latestVersion ?? previousLatestVersion,
      );

      if (nextTab) {
        setPendingAutoTab(nextTab);
      }

      setSaveState("保存済み");
      setActiveTaskStatus(undefined);
      return;
    }
  }

  async function handleSend(text: string, files: File[]) {
    if (!sessionId) {
      return;
    }

    const previousLatestVersion = getLatestModelVersion(modelVersions);
    const runSummary =
      text || (files.length > 0 ? `画像 ${files.length} 枚を送信` : "メッセージを送信");
    const temporaryImageUrls = files.map((file) => URL.createObjectURL(file));
    const temporaryUserMessage = createTemporaryMessage("user", text, {
      imageUrls: temporaryImageUrls,
    });
    if (temporaryImageUrls.length > 0) {
      temporaryUploadsRef.current.push({
        localMessageId: temporaryUserMessage.id,
        content: text,
        imageUrls: temporaryImageUrls,
      });
    }
    setMessages((current) => [...current, temporaryUserMessage]);

    try {
      setSaveState("送信中");
      const accepted = await sessionRepository.sendMessage({
        sessionId,
        text,
        files,
      });
      setMessages((current) =>
        upsertMessage(
          current,
          createTemporaryMessage("assistant", localizeTaskProgressMessage(), {
            id: createTaskAssistantMessageId(accepted.taskId),
            isPending: true,
          }),
        ),
      );
      setActiveTaskStatus(accepted.status);
      setAgentRuns((current) => [createRun(accepted.taskId, runSummary), ...current]);
      void pollTask(accepted.taskId, runSummary, previousLatestVersion).catch((pollError) => {
        const errorMessage = toUserFacingErrorMessage(pollError);

        setActiveTaskStatus(undefined);
        setSaveState("失敗");
        setAgentRuns((current) =>
          updateRun(
            current,
            accepted.taskId,
            {
              taskId: accepted.taskId,
              status: "failed",
              message: errorMessage,
              result: { errorMessage },
            },
            runSummary,
          ),
        );
        setMessages((current) =>
          upsertMessage(
            current,
            createTemporaryMessage("assistant", errorMessage, {
              id: createTaskAssistantMessageId(accepted.taskId),
            }),
          ),
        );
        window.alert(errorMessage);
      });
    } catch (sendError) {
      setMessages((current) =>
        current.filter((message) => message.id !== temporaryUserMessage.id),
      );
      setActiveTaskStatus(undefined);
      setSaveState("失敗");
      window.alert(
        toUserFacingErrorMessage(sendError, "メッセージの送信に失敗しました。"),
      );
    }
  }

  async function handleExportPdf() {
    if (!session || !currentModel || !assemblyData || isExportingPdf) {
      return;
    }

    setIsExportingPdf(true);
    setSaveState("PDF出力中");

    try {
      await exportAssemblyManualPdf({
        session,
        model: currentModel,
        assemblyData,
        selectedMaterialPreset,
      });
      setSaveState("保存済み");
    } catch (exportError) {
      setSaveState("失敗");
      window.alert(
        toUserFacingErrorMessage(exportError, "PDFの出力に失敗しました。"),
      );
    } finally {
      setIsExportingPdf(false);
    }
  }

  if (!sessionId) {
    return <div className="loading-state">セッションIDが見つかりません。</div>;
  }

  if (isLoading) {
    return <div className="loading-state">ワークスペースを読み込んでいます...</div>;
  }

  if (error || !session) {
    return (
      <div className="loading-state">
        <EmptyState
          title="ワークスペースを表示できません"
          description={error ?? "予期しないエラーが発生しました。"}
        />
      </div>
    );
  }

  const currentRun =
    visibleAgentRuns.find((run) => run.status === "running") ?? visibleAgentRuns[0] ?? null;
  const statusPanel = currentRun ? (
    <section
      className={`model-status-strip workspace-status-strip ${
        isRunTimelineOpen ? "model-status-strip-open" : ""
      }`}
    >
      <div className="model-status-head">
        <div className="model-status-main">
          <span className={`status-pill status-pill-${currentRun.status}`}>
            {formatRunStatus(currentRun.status)}
          </span>
          <div>
            <strong>{currentRun.label}</strong>
            <p className="model-status-preview">{formatStatusPreviewText(currentRun)}</p>
          </div>
        </div>
        <div className="model-status-meta">
          <span>{formatRunTime(currentRun)}</span>
        </div>
        <button
          type="button"
          className={`model-status-toggle ${
            isRunTimelineOpen ? "model-status-toggle-open" : ""
          }`}
          aria-expanded={isRunTimelineOpen}
          aria-label={isRunTimelineOpen ? "Close status history" : "Open status history"}
          onClick={() => setIsRunTimelineOpen((current) => !current)}
        >
          {isRunTimelineOpen ? "-" : "+"}
        </button>
      </div>
      {isRunTimelineOpen && (
        <div className="model-status-flow">
          {visibleAgentRuns.map((run, index) => (
            <article key={run.id} className="model-status-flow-item">
              <div className="model-status-flow-marker">
                <span className={`model-status-flow-dot model-status-flow-dot-${run.status}`} />
                {index < visibleAgentRuns.length - 1 ? (
                  <span className="model-status-flow-line" />
                ) : null}
              </div>
              <div className="model-status-flow-body">
                <div className="model-status-flow-row">
                  <strong>{run.label}</strong>
                  <span className={`status-pill status-pill-${run.status}`}>
                    {formatRunStatus(run.status)}
                  </span>
                </div>
                <div className="model-status-flow-meta">
                  <span>{formatRunTime(run)}</span>
                </div>
                <p>{run.summary}</p>
                <span className="model-status-flow-detail">{run.detail}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  ) : null;

  return (
    <AppShell
      header={
        <AppHeader
          session={session}
          canExportPdf={Boolean(visibleCurrentModel && visibleAssemblyData)}
          isExportingPdf={isExportingPdf}
          onExportPdf={handleExportPdf}
          onSessionTitleChange={handleSessionTitleChange}
        />
      }
    >
      <div className="workspace-shell">
        <aside className="workspace-chat-sidebar">
          <section className="panel chat-shell-card">
            <ConversationPanel messages={visibleMessages} embedded />
            <PromptComposer
              onSend={handleSend}
              embedded
              disabled={visibleActiveTaskStatus === "processing"}
            />
          </section>
        </aside>

        <section className="panel workspace-tabs-shell">
          {statusPanel}

          <div className="workspace-tabbar">
            <button
              type="button"
              className={`workspace-tab-button ${
                workspaceTab === "image" ? "workspace-tab-button-active" : ""
              }`}
              onClick={() => setWorkspaceTab("image")}
            >
              画像
            </button>
            <button
              type="button"
              className={`workspace-tab-button ${
                workspaceTab === "model" ? "workspace-tab-button-active" : ""
              }`}
              disabled={!canOpenModelTab}
              onClick={() => setWorkspaceTab("model")}
            >
              3Dモデル
            </button>
            <button
              type="button"
              className={`workspace-tab-button ${
                workspaceTab === "steps" ? "workspace-tab-button-active" : ""
              }`}
              disabled={!canOpenStepsTab}
              onClick={() => setWorkspaceTab("steps")}
            >
              組み立て
            </button>
          </div>

          <div className="workspace-tabbody">
            {workspaceTab === "image" && (
              <ImageAssistPanel
                images={images}
                selectedImageId={selectedImageId}
                onSelect={setSelectedImageId}
              />
            )}

            {workspaceTab === "model" && (
              <div className="stack">
                {currentRun && (
                  <section
                    className={`model-status-strip ${
                      isRunTimelineOpen ? "model-status-strip-open" : ""
                    }`}
                  >
                    <div className="model-status-head">
                      <div className="model-status-main">
                        <span className={`status-pill status-pill-${currentRun.status}`}>
                          {formatRunStatus(currentRun.status)}
                        </span>
                        <div>
                          <strong>{currentRun.label}</strong>
                          <p className="model-status-preview">
                            {formatStatusPreviewText(currentRun)}
                          </p>
                        </div>
                      </div>
                      <div className="model-status-meta">
                        <span>{formatRunTime(currentRun)}</span>
                      </div>
                      <button
                        type="button"
                        className={`model-status-toggle ${
                          isRunTimelineOpen ? "model-status-toggle-open" : ""
                        }`}
                        aria-expanded={isRunTimelineOpen}
                        aria-label={isRunTimelineOpen ? "Close status history" : "Open status history"}
                        onClick={() => setIsRunTimelineOpen((current) => !current)}
                      >
                        {isRunTimelineOpen ? "-" : "+"}
                      </button>
                    </div>
                    {isRunTimelineOpen && (
                      <div className="model-status-flow">
                        {visibleAgentRuns.map((run, index) => (
                          <article key={run.id} className="model-status-flow-item">
                            <div className="model-status-flow-marker">
                              <span
                                className={`model-status-flow-dot model-status-flow-dot-${run.status}`}
                              />
                              {index < visibleAgentRuns.length - 1 ? (
                                <span className="model-status-flow-line" />
                              ) : null}
                            </div>
                            <div className="model-status-flow-body">
                              <div className="model-status-flow-row">
                                <strong>{run.label}</strong>
                                <span className={`status-pill status-pill-${run.status}`}>
                                  {formatRunStatus(run.status)}
                                </span>
                              </div>
                              <div className="model-status-flow-meta">
                                <span>{formatRunTime(run)}</span>
                              </div>
                              <p>{run.summary}</p>
                              <span className="model-status-flow-detail">{run.detail}</span>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                <ModelViewerPanel
                  model={visibleCurrentModel}
                  selectedPartId={selectedPartId}
                  selectedMaterialPreset={selectedMaterialPreset}
                  onSelectPart={setSelectedPartId}
                />
              </div>
            )}

            {workspaceTab === "steps" && (
              <AssemblyPanel
                assemblyData={visibleAssemblyData}
                model={visibleCurrentModel}
                selectedPartId={selectedPartId}
                selectedMaterialPreset={selectedMaterialPreset}
                onSelectPart={setSelectedPartId}
              />
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
