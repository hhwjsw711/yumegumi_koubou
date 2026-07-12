export type ModelStatus = "Draft" | "Confirmed" | "Generating" | "Error";
export type RunStatus =
  | "pending"
  | "running"
  | "success"
  | "warning"
  | "error"
  | "retrying";
export type SafetyStatus = "safe" | "warning" | "unknown";
export type MessageRole = "user" | "assistant" | "system";
export type TaskStatus = "processing" | "completed" | "failed";

export type Session = {
  sessionId: string;
  title: string;
  status: ModelStatus;
  safetyStatus: SafetyStatus;
  saveState: string;
  currentModelId: string;
};

export type AgentRun = {
  id: string;
  label: string;
  agent: string;
  status: RunStatus;
  startedAt: string;
  endedAt?: string;
  summary: string;
  detail: string;
};

export type Message = {
  id: string;
  role: MessageRole;
  content: string;
  imageUrls?: string[];
  isPending?: boolean;
  createdAt: string;
};

export type ImageCandidate = {
  id: string;
  imageUrl: string;
  promptSummary: string;
  isSelected: boolean;
  createdAt: string;
};

export type SummaryParams = {
  width: number;
  height: number;
  depth: number;
  concept: string;
};

export type ModelVersion = {
  modelId: string;
  versionNumber: number;
  status: ModelStatus;
  thumbnailUrl: string;
  summaryParams: SummaryParams;
  createdAt: string;
  isSelected: boolean;
  safetyStatus: SafetyStatus;
  hasObj: boolean;
  hasPartsList: boolean;
  hasAssemblySteps: boolean;
};

export type PartInstance = {
  instanceId: string;
  partId: string;
  numericId?: number;
  parentPartId: string;
  parentNumericId?: number;
  name: string;
  materialType: string;
  colorCode: string;
  meshIds: string[];
  dimensions: {
    width: number;
    height: number;
    depth: number;
  };
};

export type Part = {
  partId: string;
  numericId?: number;
  name: string;
  role: string;
  materialType: string;
  colorCode: string;
  meshIds: string[];
  dimensions: {
    width: number;
    height: number;
    depth: number;
  };
  notes: string;
  quantity?: number;
  instances?: PartInstance[];
};

export type ModelDetail = {
  modelId: string;
  versionNumber: number;
  status: ModelStatus;
  objUrl: string;
  thumbnailUrl: string;
  safetyStatus: SafetyStatus;
  summaryParams: SummaryParams;
  parts: Part[];
};

export type AssemblyStep = {
  stepNumber: number;
  title: string;
  description: string;
  involvedParts: string[];
  involvedPartInstances?: string[];
  completedParts?: string[];
  completedPartInstances?: string[];
  partsAdded?: string[];
  fasteners?: AssemblyFastener[];
  jointNotes?: string[];
  cautionNotes?: string;
  visualState: {
    activeMeshIds: string[];
    cameraPosition: {
      x: number;
      y: number;
      z: number;
    };
  };
};

export type AssemblyFastener = {
  key: string;
  catalogId?: string;
  name: string;
  type: string;
  size?: string;
  quantity: number;
  purpose?: string;
  note?: string;
};

export type AssemblyFastenerSummaryItem = {
  key: string;
  catalogId?: string;
  name: string;
  type: string;
  size?: string;
  quantity: number;
};

export type PurchaseItem = {
  id: string;
  name: string;
  dimensionsLabel?: string;
  materialType?: string;
  colorCode?: string;
  shopName?: string;
  productUrl?: string;
  quantity: number;
  imageUrl: string;
  usage: string;
};

export type AssemblyData = {
  modelId: string;
  purchaseItems: PurchaseItem[];
  steps: AssemblyStep[];
  fastenerSummary?: AssemblyFastenerSummaryItem[];
};

export type PartBuildStep = {
  title: string;
  description: string;
};

export type PartBuildData = {
  partId: string;
  title: string;
  overview: string;
  materials: string[];
  tools: string[];
  steps: PartBuildStep[];
  notes: string[];
};

export type SendMessageInput = {
  sessionId: string;
  text: string;
  files?: File[];
  imageNames?: string[];
};

export type CreateSessionResult = {
  sessionId: string;
  createdAt: string;
};

export type SendMessageAccepted = {
  taskId: string;
  status: "processing";
};

export type TaskStatusResult = {
  taskId: string;
  status: TaskStatus;
  message?: string;
  result?: {
    messageId?: string;
    response?: {
      role: "assistant";
      content: string;
      imageUrls: string[];
      timestamp: string;
    };
    generatedData?: {
      modelId: string;
      versionNumber: number;
      hasObj: boolean;
      hasPartsList: boolean;
      hasAssemblySteps: boolean;
    };
    errorCode?: string;
    errorMessage?: string;
  };
};

export type SendMessageResult = {
  newMessages: Message[];
  newImageCandidate?: ImageCandidate;
  newAgentRun?: AgentRun;
};
