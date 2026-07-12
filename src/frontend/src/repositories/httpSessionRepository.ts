import {
  createArtworkDataUrl,
  createItemThumbDataUrl,
} from "../mocks/factories/mockArt";
import {
  parseJsonSafely,
  recordDebugLog,
  serializeHeadersForDebug,
  serializeRequestBodyForDebug,
  serializeResponseBodyForDebug,
  snapshotErrorForDebug,
} from "../domain/debug/apiDebugLog";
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
import { toUserFacingErrorMessage } from "../domain/errors/userFacingErrors";
import { createDistinctPartColor } from "../domain/model/partColors";
import { formatPartDimensions } from "../domain/parts/formatPartDimensions";
import type {
  AssemblyData,
  AssemblyFastener,
  AssemblyFastenerSummaryItem,
  AssemblyStep,
  CreateSessionResult,
  Message,
  ModelDetail,
  ModelVersion,
  Part,
  PartInstance,
  SendMessageAccepted,
  SendMessageInput,
  TaskStatusResult,
} from "../types/api";
import type { SessionRepository } from "./sessionRepository";

const productionApiBaseUrl = "https://yumegumi-api-v2-l77isib7ka-an.a.run.app/api/v1";
const localApiBaseUrl = "http://localhost:8787/api/v1";
const apiBaseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ??
  (import.meta.env.VITE_USE_LOCAL_API === "true"
    ? localApiBaseUrl
    : productionApiBaseUrl);

type ApiCreateSessionResult = {
  session_id: string;
  created_at: string;
};

type ApiMessage = {
  message_id: string;
  role: "user" | "model";
  content: string;
  image_urls?: string[];
  timestamp: string;
};

type ApiModelVersion = {
  model_id: string;
  version_number: number;
  has_obj: boolean;
  has_parts_list: boolean;
  has_assembly_steps: boolean;
  updated_at: string;
};

type ApiPart = {
  part_id: number;
  name: string;
  material: string;
  dimensions: {
    w: number;
    h: number;
    d: number;
  };
  quantity: number;
  mesh_ids?: string[];
  instances?: Array<{
    instance_id: string;
    part_id: number;
    name: string;
    mesh_ids?: string[];
  }>;
};

type ApiAssemblyStep = {
  step_number: number;
  title: string;
  description: string;
  involved_part_instances?: string[];
  completed_part_instances?: string[];
  parts_added?: string[];
  fasteners?: ApiAssemblyFastener[];
  joint_notes?: string[];
  involved_parts?: Array<number | string>;
  completed_parts?: Array<number | string>;
};

type ApiAssemblyFastener = {
  catalog_id?: string;
  name: string;
  type: string;
  size?: string;
  quantity: number;
  purpose?: string;
  note?: string;
};

type ApiAssemblyResponse = {
  steps: ApiAssemblyStep[];
  fastener_summary?: ApiAssemblyFastener[];
};

type ApiTaskStatusResult = {
  task_id: string;
  status: "processing" | "completed" | "failed";
  message?: string;
  result?: {
    message_id?: string;
    response?: {
      role: "model";
      content: string;
      image_urls?: string[];
      timestamp: string;
    };
    generated_data?: {
      model_id: string;
      version_number: number;
      has_obj: boolean;
      has_parts_list: boolean;
      has_assembly_steps: boolean;
    };
    error_code?: string;
    error_message?: string;
  };
};

type ApiErrorPayload = {
  error?: {
    code?: string;
    message?: string;
  };
};

type RequestError = Error & {
  status?: number;
  errorCode?: string;
};

function buildApiUrl(pathname: string) {
  return new URL(pathname.replace(/^\/+/, ""), `${apiBaseUrl}/`).toString();
}

function createHeaders(sessionId?: string, headers?: HeadersInit) {
  const nextHeaders = new Headers(headers);
  if (sessionId) {
    nextHeaders.set("X-Session-ID", sessionId);
  }
  return nextHeaders;
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
  sessionId?: string,
): Promise<T> {
  const headers = createHeaders(sessionId, init?.headers);
  const body = init?.body;
  const method = init?.method ?? "GET";
  const startedAt = Date.now();

  if (body && !(body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response | null = null;

  try {
    response = await fetch(url, {
      ...init,
      headers,
    });

    const responseText = await response.text();
    const payload = parseJsonSafely(responseText) as ApiErrorPayload | T | null;
    const responseBody = serializeResponseBodyForDebug(
      responseText,
      response.headers.get("content-type"),
    );

  if (!response.ok) {
    const errorPayload = payload as ApiErrorPayload | null;
    const message = toUserFacingErrorMessage(
      errorPayload?.error?.message ?? `リクエストに失敗しました: ${response.status}`,
    );
    const error = new Error(message) as RequestError;
    error.name = "ApiRequestError";
    error.status = response.status;
    error.errorCode = errorPayload?.error?.code;
    recordDebugLog({
      category: "http",
      action: "request-json",
      sessionId,
      data: {
        url,
        method,
        requestHeaders: serializeHeadersForDebug(headers),
        requestBody: serializeRequestBodyForDebug(body),
        responseStatus: response.status,
        responseOk: response.ok,
        responseHeaders: serializeHeadersForDebug(response.headers),
        responseBody,
        durationMs: Date.now() - startedAt,
        error: snapshotErrorForDebug(error),
      },
    });
    throw error;
  }

  recordDebugLog({
    category: "http",
    action: "request-json",
    sessionId,
    data: {
      url,
      method,
      requestHeaders: serializeHeadersForDebug(headers),
      requestBody: serializeRequestBodyForDebug(body),
      responseStatus: response.status,
      responseOk: response.ok,
      responseHeaders: serializeHeadersForDebug(response.headers),
      responseBody,
      durationMs: Date.now() - startedAt,
    },
  });

    return payload as T;
  } catch (error) {
    if (!response) {
      recordDebugLog({
        category: "http",
        action: "request-json",
        sessionId,
        data: {
          url,
          method,
          requestHeaders: serializeHeadersForDebug(headers),
          requestBody: serializeRequestBodyForDebug(body),
          durationMs: Date.now() - startedAt,
          error: snapshotErrorForDebug(error),
        },
      });
    }

    throw error;
  }
}

function summarizeModel(parts: ApiPart[], versionNumber: number, hasAssemblySteps: boolean) {
  const width = Math.max(...parts.map((part) => part.dimensions.w), 0);
  const height = Math.max(...parts.map((part) => part.dimensions.h), 0);
  const depth = Math.max(...parts.map((part) => part.dimensions.d), 0);
  const concept = hasAssemblySteps
    ? `組み立て手順付きモデル v${versionNumber}`
    : `3Dモデル v${versionNumber}`;

  return {
    width,
    height,
    depth,
    concept,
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
  const palette = palettes[(versionNumber - 1) % palettes.length];

  return createArtworkDataUrl(`v${versionNumber}`, concept, palette);
}

function mapMessage(message: ApiMessage): Message {
  return {
    id: message.message_id,
    role: message.role === "model" ? "assistant" : "user",
    content: message.content,
    imageUrls: message.image_urls ?? [],
    createdAt: message.timestamp,
  };
}

function mapPart(part: ApiPart, index: number, total: number): Part {
  const colorCode = createDistinctPartColor(index, total);
  const dimensions = {
    width: part.dimensions.w,
    height: part.dimensions.h,
    depth: part.dimensions.d,
  };
  const instances: PartInstance[] = (part.instances ?? []).map((instance) => ({
    instanceId: instance.instance_id,
    partId: String(instance.part_id),
    numericId: instance.part_id,
    parentPartId: String(part.part_id),
    parentNumericId: part.part_id,
    name: instance.name,
    materialType: part.material,
    colorCode,
    meshIds: (instance.mesh_ids ?? []).filter(Boolean),
    dimensions: { ...dimensions },
  }));
  const meshIds = Array.from(
    new Set([
      ...(part.mesh_ids ?? []).filter(Boolean),
      ...instances.flatMap((instance) => instance.meshIds),
    ]),
  );

  return {
    partId: String(part.part_id),
    numericId: part.part_id,
    name: part.name,
    role: `${part.name}を構成する部材`,
    materialType: part.material,
    colorCode,
    meshIds: meshIds.length > 0 ? meshIds : [part.name],
    dimensions,
    notes: `${part.material} / 数量 ${part.quantity}`,
    quantity: part.quantity,
    instances,
  };
}

function mapParts(parts: ApiPart[]) {
  return parts.map((part, index) => mapPart(part, index, parts.length));
}

function normalizeMeshLabel(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[_\-・/]/g, "");
}

function stripTrailingIndex(value: string) {
  return value.replace(/[0-9０-９]+$/u, "");
}

function extractObjGroupLabels(source: string) {
  const labels: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (
      !line ||
      (!line.startsWith("g ") && !line.startsWith("o ") && !line.startsWith("usemtl "))
    ) {
      continue;
    }

    const label = line.replace(/^(g|o|usemtl)\s+/, "").trim();
    if (!label || seen.has(label)) {
      continue;
    }

    seen.add(label);
    labels.push(label);
  }

  return labels;
}

async function fetchObjGroupLabels(objUrl: string, sessionId: string, versionNumber: number) {
  const headers = createHeaders(sessionId);
  const startedAt = Date.now();
  const response = await fetch(objUrl, {
    headers,
  });
  const source = await response.text();

  recordDebugLog({
    category: "http",
    action: "fetch-obj-group-labels",
    sessionId,
    data: {
      url: objUrl,
      method: "GET",
      requestHeaders: serializeHeadersForDebug(headers),
      responseStatus: response.status,
      responseOk: response.ok,
      responseHeaders: serializeHeadersForDebug(response.headers),
      responseBody: serializeResponseBodyForDebug(
        source,
        response.headers.get("content-type"),
      ),
      durationMs: Date.now() - startedAt,
    },
  });

  if (!response.ok) {
    throw new Error(`OBJ labels could not be loaded: ${response.status}`);
  }

  recordReplayObjSource(sessionId, versionNumber, source);
  return extractObjGroupLabels(source);
}

function extractNumericPartIdFromMeshLabel(label: string) {
  const match = label.trim().toLowerCase().match(/^part[_-]?(\d+)(?:[_-]|$)/);
  if (!match) {
    return null;
  }

  const partId = Number(match[1]);
  return Number.isFinite(partId) ? partId : null;
}

function buildMeshLabelsByNumericPartId(objLabels: string[]) {
  const labelsByPartId = new Map<number, string[]>();

  for (const label of objLabels) {
    const numericPartId = extractNumericPartIdFromMeshLabel(label);
    if (numericPartId === null) {
      continue;
    }

    const existingLabels = labelsByPartId.get(numericPartId);
    if (existingLabels) {
      existingLabels.push(label);
      continue;
    }

    labelsByPartId.set(numericPartId, [label]);
  }

  return labelsByPartId;
}

function resolvePartMeshIds(parts: Part[], objLabels: string[]) {
  if (parts.length === 0 || objLabels.length === 0) {
    return parts;
  }

  const labelsByNumericPartId = buildMeshLabelsByNumericPartId(objLabels);
  const reservedLabels = new Set<string>();

  for (const part of parts) {
    const explicitMeshIds = part.meshIds.filter((meshId) => objLabels.includes(meshId));
    if (explicitMeshIds.length > 0) {
      for (const label of explicitMeshIds) {
        reservedLabels.add(label);
      }
      continue;
    }

    const instanceMeshIds = (part.instances ?? []).flatMap((instance) =>
      instance.numericId === undefined ? [] : (labelsByNumericPartId.get(instance.numericId) ?? []),
    );
    const meshIdsByNumericReference =
      instanceMeshIds.length > 0
        ? instanceMeshIds
        : part.numericId === undefined
          ? []
          : (labelsByNumericPartId.get(part.numericId) ?? []);

    for (const label of meshIdsByNumericReference) {
      reservedLabels.add(label);
    }
  }

  const availableLabels = objLabels
    .map((label, index) => ({
      label,
      index,
      normalized: normalizeMeshLabel(label),
      normalizedBase: normalizeMeshLabel(stripTrailingIndex(label)),
      used: false,
    }))
    .filter((entry) => !reservedLabels.has(entry.label));

  const findAndUseLabel = (
    matcher: (entry: {
      label: string;
      index: number;
      normalized: string;
      normalizedBase: string;
      used: boolean;
    }) => boolean,
  ) => {
    const matchedEntry = availableLabels.find((entry) => !entry.used && matcher(entry));
    if (!matchedEntry) {
      return null;
    }

    matchedEntry.used = true;
    return matchedEntry.label;
  };

  return parts.map((part, index) => {
    const explicitMeshIds = part.meshIds.filter((meshId) => objLabels.includes(meshId));

    if (explicitMeshIds.length > 0) {
      return {
        ...part,
        meshIds: Array.from(new Set(explicitMeshIds)),
      };
    }

    const meshIdsByInstancePartIds = (part.instances ?? []).flatMap((instance) =>
      instance.numericId === undefined ? [] : (labelsByNumericPartId.get(instance.numericId) ?? []),
    );
    const meshIdsByPartId =
      meshIdsByInstancePartIds.length > 0
        ? meshIdsByInstancePartIds
        : part.numericId === undefined
          ? []
          : (labelsByNumericPartId.get(part.numericId) ?? []);
    const resolvedMeshIds = Array.from(new Set(meshIdsByPartId));

    if (resolvedMeshIds.length > 0) {
      return {
        ...part,
        meshIds: resolvedMeshIds,
      };
    }

    const normalizedName = normalizeMeshLabel(part.name);
    const normalizedBaseName = normalizeMeshLabel(stripTrailingIndex(part.name));
    const resolvedLabel =
      findAndUseLabel((entry) => entry.normalized === normalizedName) ??
      findAndUseLabel((entry) => entry.normalizedBase === normalizedBaseName) ??
      findAndUseLabel(
        (entry) =>
          normalizedName.length > 0 &&
          (entry.normalized.includes(normalizedName) || normalizedName.includes(entry.normalized)),
      ) ??
      findAndUseLabel((entry) => entry.index === index) ??
      findAndUseLabel(() => true);

    if (!resolvedLabel) {
      return part;
    }

    return {
      ...part,
      meshIds: [resolvedLabel],
    };
  });
}

function buildPurchaseItems(parts: Part[]) {
  return parts.map((part) => ({
    id: `purchase-${part.partId}`,
    name: part.name,
    dimensionsLabel: formatPartDimensions(part.dimensions),
    materialType: part.materialType,
    colorCode: part.colorCode,
    quantity: part.quantity ?? 1,
    imageUrl: createItemThumbDataUrl(part.name, part.colorCode),
    usage: part.notes,
  }));
}

type PartLookupMaps = {
  partById: Map<string, Part>;
  partByNumericId: Map<number, Part>;
  partByName: Map<string, Part>;
  instanceById: Map<string, PartInstance>;
  instanceByNumericId: Map<number, PartInstance>;
  instanceByName: Map<string, PartInstance>;
};

function buildPartLookupMaps(parts: Part[]): PartLookupMaps {
  const partById = new Map<string, Part>();
  const partByNumericId = new Map<number, Part>();
  const partByName = new Map<string, Part>();
  const instanceById = new Map<string, PartInstance>();
  const instanceByNumericId = new Map<number, PartInstance>();
  const instanceByName = new Map<string, PartInstance>();

  for (const part of parts) {
    partById.set(part.partId, part);
    if (part.numericId !== undefined) {
      partByNumericId.set(part.numericId, part);
    }
    if (!partByName.has(part.name)) {
      partByName.set(part.name, part);
    }

    for (const instance of part.instances ?? []) {
      instanceById.set(instance.instanceId, instance);
      if (instance.numericId !== undefined) {
        instanceByNumericId.set(instance.numericId, instance);
      }
      if (!instanceByName.has(instance.name)) {
        instanceByName.set(instance.name, instance);
      }
    }
  }

  return {
    partById,
    partByNumericId,
    partByName,
    instanceById,
    instanceByNumericId,
    instanceByName,
  };
}

function toNumericReference(value: string) {
  if (!/^-?\d+$/.test(value.trim())) {
    return null;
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

type ResolvedAssemblyReference = {
  part: Part | null;
  instance: PartInstance | null;
  meshIds: string[];
};

function resolveAssemblyReference(
  reference: string,
  lookupMaps: PartLookupMaps,
): ResolvedAssemblyReference | null {
  const directInstance = lookupMaps.instanceById.get(reference);
  if (directInstance) {
    return {
      part: lookupMaps.partById.get(directInstance.parentPartId) ?? null,
      instance: directInstance,
      meshIds: directInstance.meshIds,
    };
  }

  const numericReference = toNumericReference(reference);
  if (numericReference !== null) {
    const numericInstance = lookupMaps.instanceByNumericId.get(numericReference);
    if (numericInstance) {
      return {
        part: lookupMaps.partById.get(numericInstance.parentPartId) ?? null,
        instance: numericInstance,
        meshIds: numericInstance.meshIds,
      };
    }
  }

  const directPart = lookupMaps.partById.get(reference);
  if (directPart) {
    return {
      part: directPart,
      instance: null,
      meshIds: directPart.meshIds,
    };
  }

  const namedInstance = lookupMaps.instanceByName.get(reference);
  if (namedInstance) {
    return {
      part: lookupMaps.partById.get(namedInstance.parentPartId) ?? null,
      instance: namedInstance,
      meshIds: namedInstance.meshIds,
    };
  }

  const namedPart = lookupMaps.partByName.get(reference);
  if (namedPart) {
    return {
      part: namedPart,
      instance: null,
      meshIds: namedPart.meshIds,
    };
  }

  if (numericReference !== null) {
    const numericPart = lookupMaps.partByNumericId.get(numericReference);
    if (numericPart) {
      return {
        part: numericPart,
        instance: null,
        meshIds: numericPart.meshIds,
      };
    }
  }

  return null;
}

function resolveMeshIdsFromPartReferences(
  references: string[],
  lookupMaps: PartLookupMaps,
) {
  return Array.from(
    new Set(
      references.flatMap((reference) => resolveAssemblyReference(reference, lookupMaps)?.meshIds ?? []),
    ),
  );
}

function mapApiAssemblyFastener(
  fastener: ApiAssemblyFastener,
  stepNumber: number,
  index: number,
): AssemblyFastener {
  return {
    key:
      fastener.catalog_id?.trim() ||
      `fastener:${stepNumber}:${index}:${fastener.name}:${fastener.type}`,
    catalogId: fastener.catalog_id,
    name: fastener.name,
    type: fastener.type,
    size: fastener.size,
    quantity: fastener.quantity,
    purpose: fastener.purpose,
    note: fastener.note,
  };
}

function mapApiAssemblyFastenerSummary(
  fastener: ApiAssemblyFastener,
  index: number,
): AssemblyFastenerSummaryItem {
  return {
    key:
      fastener.catalog_id?.trim() ||
      `fastener-summary:${index}:${fastener.name}:${fastener.type}`,
    catalogId: fastener.catalog_id,
    name: fastener.name,
    type: fastener.type,
    size: fastener.size,
    quantity: fastener.quantity,
  };
}

function mapAssemblyConnectorParts(
  _step: ApiAssemblyStep,
  _lookupMaps: PartLookupMaps,
): never[] {
  /*
  const references = collectStepConnectorReferences(step);
  if (references.length === 0) {
    return [];
  }

  return references.map((reference, index) => {
    if (typeof reference === "string" || typeof reference === "number") {
      const resolved = resolveAssemblyReference(String(reference), lookupMaps);
      const part = resolved?.part;
      const instance = resolved?.instance;

      return {
        key:
          instance?.instanceId
            ? `instance:${instance.instanceId}`
            : part?.partId
              ? `part:${part.partId}`
              : `connector:${step.step_number}:${index}`,
        name: instance?.name ?? part?.name ?? String(reference),
        quantity: part?.quantity,
        materialType: instance?.materialType ?? part?.materialType,
        dimensions: instance?.dimensions ?? part?.dimensions ?? null,
        selectPartId: part?.partId ?? null,
        highlightMeshIds: resolved?.meshIds ?? [],
      };
    }

    const fallbackReference =
      reference.partId ??
      reference.part_id ??
      reference.id;
    const resolved = fallbackReference
      ? resolveAssemblyReference(String(fallbackReference), lookupMaps)
      : null;
    const part = resolved?.part;
    const instance = resolved?.instance;
    const dimensions =
      normalizeConnectorDimensions(reference.dimensions) ??
      instance?.dimensions ??
      part?.dimensions ??
      null;

    return {
      key:
        instance?.instanceId
          ? `instance:${instance.instanceId}`
          : part?.partId
            ? `part:${part.partId}`
            : `connector:${step.step_number}:${index}`,
      name:
        reference.name ??
        reference.label ??
        reference.part_name ??
        reference.partName ??
        instance?.name ??
        part?.name ??
        `接合部品 ${index + 1}`,
      quantity: reference.quantity ?? reference.count ?? part?.quantity,
      materialType:
        reference.material ??
        reference.material_type ??
        reference.materialType ??
        instance?.materialType ??
        part?.materialType,
      dimensions,
      notes: reference.notes ?? reference.note ?? reference.description,
      selectPartId: part?.partId ?? null,
      highlightMeshIds:
        reference.meshIds ??
        reference.mesh_ids ??
        resolved?.meshIds ??
        [],
    };
  });
  */
  return [];
}

void mapAssemblyConnectorParts;

function buildActiveMeshIdsFromPartCounts(
  partCounts: Map<string, number>,
  lookupMaps: PartLookupMaps,
) {
  return Array.from(
    new Set(
      Array.from(partCounts.entries()).flatMap(([partId, count]) => {
        if (count <= 0) {
          return [];
        }

        const meshIds = resolveMeshIdsFromPartReferences([partId], lookupMaps);
        return meshIds.slice(0, Math.min(count, meshIds.length));
      }),
    ),
  );
}

function mapAssemblySteps(steps: ApiAssemblyStep[] | undefined, parts: Part[]): AssemblyStep[] {
  const lookupMaps = buildPartLookupMaps(parts);
  const assembledCounts = new Map<string, number>();

  return (steps ?? []).map((step) => {
    const involvedPartIds = (step.involved_parts ?? []).map((partId) => String(partId));
    const completedPartIds = (step.completed_parts ?? []).map((partId) => String(partId));
    const involvedPartInstances = (step.involved_part_instances ?? []).map((partId) =>
      String(partId),
    );
    const completedPartInstances = (step.completed_part_instances ?? []).map((partId) =>
      String(partId),
    );
    const partsAdded = (step.parts_added ?? []).map((partName) => String(partName));
    const fasteners = (step.fasteners ?? []).map((fastener, index) =>
      mapApiAssemblyFastener(fastener, step.step_number, index),
    );
    const jointNotes = (step.joint_notes ?? []).map((note) => String(note)).filter(Boolean);

    for (const partId of involvedPartIds) {
      assembledCounts.set(partId, (assembledCounts.get(partId) ?? 0) + 1);
    }
    if (involvedPartIds.length === 0) {
      for (const instanceId of involvedPartInstances) {
        const resolved = resolveAssemblyReference(instanceId, lookupMaps);
        const parentPartId = resolved?.part?.partId;
        if (parentPartId) {
          assembledCounts.set(parentPartId, (assembledCounts.get(parentPartId) ?? 0) + 1);
        }
      }
    }

    const activeMeshIdsFromCompletedInstances = resolveMeshIdsFromPartReferences(
      completedPartInstances,
      lookupMaps,
    );
    const activeMeshIdsFromCompletedParts = resolveMeshIdsFromPartReferences(
      completedPartIds,
      lookupMaps,
    );

    return {
      stepNumber: step.step_number,
      title: step.title,
      description: step.description,
      involvedParts: involvedPartIds,
      involvedPartInstances,
      completedParts: completedPartIds,
      completedPartInstances,
      partsAdded,
      fasteners,
      jointNotes,
      cautionNotes: jointNotes.length > 0 ? jointNotes.join(" / ") : undefined,
      visualState: {
        activeMeshIds:
          activeMeshIdsFromCompletedInstances.length > 0
            ? activeMeshIdsFromCompletedInstances
            : activeMeshIdsFromCompletedParts.length > 0
              ? activeMeshIdsFromCompletedParts
              : buildActiveMeshIdsFromPartCounts(assembledCounts, lookupMaps),
        cameraPosition: {
          x: 0,
          y: 160 + step.step_number * 8,
          z: 360 - step.step_number * 12,
        },
      },
    };
  });
}

async function fetchParts(sessionId: string, versionNumber: number) {
  const response = await requestJson<{ parts: ApiPart[] }>(
    buildApiUrl(`/sessions/${sessionId}/models/${versionNumber}/parts`),
    undefined,
    sessionId,
  );
  return response.parts;
}

export const httpSessionRepository: SessionRepository = {
  async createSession(): Promise<CreateSessionResult> {
    const response = await requestJson<ApiCreateSessionResult>(buildApiUrl("/sessions"), {
      method: "POST",
    });

    return {
      sessionId: response.session_id,
      createdAt: response.created_at,
    };
  },

  async getMessages(sessionId): Promise<Message[]> {
    const response = await requestJson<{ messages: ApiMessage[] }>(
      buildApiUrl(`/sessions/${sessionId}/messages`),
      undefined,
      sessionId,
    );
    const messages = response.messages.map(mapMessage);
    recordReplayMessagesSnapshot(sessionId, messages);
    return messages;
  },

  async sendMessage(input: SendMessageInput): Promise<SendMessageAccepted> {
    const replayUserInput = await createReplayUserInput(input.text, input.files ?? []);
    const formData = new FormData();
    formData.set("content", input.text);

    for (const file of input.files ?? []) {
      formData.append("files", file);
    }

    const response = await requestJson<{ task_id: string; status: "processing" }>(
      buildApiUrl(`/sessions/${input.sessionId}/messages`),
      {
        method: "POST",
        body: formData,
      },
      input.sessionId,
    );

    recordReplayTurnAccepted(input.sessionId, response.task_id, replayUserInput);

    return {
      taskId: response.task_id,
      status: response.status,
    };
  },

  async getTaskStatus(sessionId, taskId): Promise<TaskStatusResult> {
    const response = await requestJson<ApiTaskStatusResult>(
      buildApiUrl(`/sessions/${sessionId}/tasks/${taskId}`),
      undefined,
      sessionId,
    );

    const taskStatus = {
      taskId: response.task_id,
      status: response.status,
      message: response.message,
      result: response.result
        ? {
            messageId: response.result.message_id,
            response: response.result.response
              ? {
                  role: "assistant",
                  content: response.result.response.content,
                  imageUrls: response.result.response.image_urls ?? [],
                  timestamp: response.result.response.timestamp,
                }
              : undefined,
            generatedData: response.result.generated_data
              ? {
                  modelId: response.result.generated_data.model_id,
                  versionNumber: response.result.generated_data.version_number,
                  hasObj: response.result.generated_data.has_obj,
                  hasPartsList: response.result.generated_data.has_parts_list,
                  hasAssemblySteps: response.result.generated_data.has_assembly_steps,
                }
              : undefined,
            errorCode: response.result.error_code,
            errorMessage: response.result.error_message,
          }
        : undefined,
    } satisfies TaskStatusResult;

    recordReplayTaskStatus(sessionId, taskStatus);
    return taskStatus;
  },

  async getModelVersions(sessionId): Promise<ModelVersion[]> {
    const response = await requestJson<{ models: ApiModelVersion[] }>(
      buildApiUrl(`/sessions/${sessionId}/models`),
      undefined,
      sessionId,
    );

    const versions = await Promise.all(
      response.models.map(async (model) => {
        const parts = model.has_parts_list
          ? await fetchParts(sessionId, model.version_number).catch(() => [])
          : [];
        const summaryParams = summarizeModel(
          parts,
          model.version_number,
          model.has_assembly_steps,
        );

        return {
          modelId: model.model_id,
          versionNumber: model.version_number,
          status: model.has_assembly_steps ? "Confirmed" : model.has_obj ? "Draft" : "Generating",
          thumbnailUrl: buildThumbnailUrl(
            model.version_number,
            summaryParams.concept,
            model.has_assembly_steps,
          ),
          summaryParams,
          createdAt: model.updated_at,
          isSelected: false,
          safetyStatus: model.has_assembly_steps ? "safe" : "unknown",
          hasObj: model.has_obj,
          hasPartsList: model.has_parts_list,
          hasAssemblySteps: model.has_assembly_steps,
        } satisfies ModelVersion;
      }),
    );

    recordReplayModelVersionsSnapshot(sessionId, versions);
    return versions;
  },

  async getModelDetail(sessionId, version): Promise<ModelDetail> {
    const objUrl = buildApiUrl(`/sessions/${sessionId}/models/${version.versionNumber}/model`);
    const parts = version.hasPartsList
      ? mapParts(await fetchParts(sessionId, version.versionNumber))
      : [];
    const resolvedParts =
      version.hasObj && parts.length > 0
        ? await fetchObjGroupLabels(objUrl, sessionId, version.versionNumber)
            .then((labels) => resolvePartMeshIds(parts, labels))
            .catch(() => parts)
        : parts;

    const modelDetail = {
      modelId: version.modelId,
      versionNumber: version.versionNumber,
      status: version.status,
      objUrl,
      thumbnailUrl: version.thumbnailUrl,
      safetyStatus: version.safetyStatus,
      summaryParams:
        resolvedParts.length > 0
          ? summarizeModel(
              resolvedParts.map((part) => ({
                part_id: part.numericId ?? Number(part.partId),
                name: part.name,
                material: part.materialType,
                dimensions: {
                  w: part.dimensions.width,
                  h: part.dimensions.height,
                  d: part.dimensions.depth,
                },
                quantity: part.quantity ?? 1,
              })),
              version.versionNumber,
              version.hasAssemblySteps,
            )
          : version.summaryParams,
      parts: resolvedParts,
    } satisfies ModelDetail;

    recordReplayModelDetailSnapshot(sessionId, modelDetail);
    return modelDetail;
  },

  async getAssemblyData(sessionId, version, model): Promise<AssemblyData> {
    const response = await requestJson<ApiAssemblyResponse>(
      buildApiUrl(`/sessions/${sessionId}/models/${version.versionNumber}/assembly`),
      undefined,
      sessionId,
    );
    const resolvedModel = model ?? (await this.getModelDetail(sessionId, version));

    const assemblyData = {
      modelId: version.modelId,
      purchaseItems: buildPurchaseItems(resolvedModel.parts),
      steps: mapAssemblySteps(response.steps ?? [], resolvedModel.parts),
      fastenerSummary: (response.fastener_summary ?? []).map((fastener, index) =>
        mapApiAssemblyFastenerSummary(fastener, index),
      ),
    } satisfies AssemblyData;

    recordReplayAssemblyDataSnapshotByVersion(sessionId, version.versionNumber, assemblyData);
    return assemblyData;
  },
};
