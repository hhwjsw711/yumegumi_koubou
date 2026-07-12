type DebugLogCategory = "http" | "repository" | "model-viewer";

import { buildReplayExport } from "./replayCapture";

export type DebugLogEntry = {
  id: string;
  timestamp: string;
  category: DebugLogCategory;
  action: string;
  sessionId?: string | null;
  data: Record<string, unknown>;
};

const maxDebugEntries = 500;
const maxLoggedTextLength = 200_000;
const debugLogEntries: DebugLogEntry[] = [];

function createDebugLogId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `debug-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function limitLoggedText(text: string) {
  if (text.length <= maxLoggedTextLength) {
    return {
      text,
      originalLength: text.length,
      truncated: false,
    };
  }

  return {
    text: `${text.slice(0, maxLoggedTextLength)}\n...[truncated ${text.length - maxLoggedTextLength} chars]`,
    originalLength: text.length,
    truncated: true,
  };
}

export function parseJsonSafely(text: string) {
  if (!text.trim()) {
    return undefined;
  }

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function normalizeValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return limitLoggedText(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return snapshotErrorForDebug(value);
  }

  if (typeof File !== "undefined" && value instanceof File) {
    return {
      kind: "file",
      name: value.name,
      size: value.size,
      type: value.type,
      lastModified: value.lastModified,
    };
  }

  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return {
      kind: "blob",
      size: value.size,
      type: value.type,
    };
  }

  if (typeof Headers !== "undefined" && value instanceof Headers) {
    return serializeHeadersForDebug(value);
  }

  if (typeof FormData !== "undefined" && value instanceof FormData) {
    return serializeRequestBodyForDebug(value);
  }

  if (Array.isArray(value)) {
    if (depth >= 6) {
      return `[array:${value.length}]`;
    }

    return value.map((item) => normalizeValue(item, depth + 1, seen));
  }

  if (typeof value === "object") {
    if (depth >= 6) {
      return "[max-depth]";
    }

    if (seen.has(value as object)) {
      return "[circular]";
    }

    seen.add(value as object);

    const next: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      next[key] = normalizeValue(entryValue, depth + 1, seen);
    }
    return next;
  }

  return String(value);
}

export function snapshotErrorForDebug(error: unknown) {
  if (error instanceof Error) {
    const extendedError = error as Error & {
      status?: number;
      errorCode?: string;
    };

    return {
      name: error.name,
      message: error.message,
      status: extendedError.status,
      errorCode: extendedError.errorCode,
      stack: error.stack,
    };
  }

  return {
    message: String(error),
  };
}

export function serializeHeadersForDebug(headers?: HeadersInit | Headers | null) {
  const resolvedHeaders = headers instanceof Headers ? headers : new Headers(headers ?? undefined);
  const next: Record<string, string> = {};

  resolvedHeaders.forEach((value, key) => {
    next[key] = value;
  });

  return next;
}

export function serializeRequestBodyForDebug(body?: BodyInit | null) {
  if (!body) {
    return null;
  }

  if (typeof FormData !== "undefined" && body instanceof FormData) {
    return {
      kind: "form-data",
      fields: Array.from(body.entries()).map(([name, value]) => ({
        name,
        value,
      })),
    };
  }

  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
    return {
      kind: "url-search-params",
      entries: Array.from(body.entries()).map(([name, value]) => ({
        name,
        value,
      })),
    };
  }

  if (typeof body === "string") {
    return {
      kind: "text",
      text: body,
      parsedJson: parseJsonSafely(body),
    };
  }

  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return body;
  }

  if (body instanceof ArrayBuffer) {
    return {
      kind: "array-buffer",
      byteLength: body.byteLength,
    };
  }

  if (ArrayBuffer.isView(body)) {
    return {
      kind: "typed-array",
      byteLength: body.byteLength,
      constructorName: body.constructor.name,
    };
  }

  return body;
}

export function serializeResponseBodyForDebug(bodyText: string, contentType?: string | null) {
  const parsedJson = parseJsonSafely(bodyText);

  return {
    contentType: contentType ?? null,
    text: bodyText,
    parsedJson,
  };
}

export function recordDebugLog(input: {
  category: DebugLogCategory;
  action: string;
  sessionId?: string | null;
  data?: Record<string, unknown>;
}) {
  debugLogEntries.push({
    id: createDebugLogId(),
    timestamp: new Date().toISOString(),
    category: input.category,
    action: input.action,
    sessionId: input.sessionId ?? null,
    data: normalizeValue(input.data ?? {}) as Record<string, unknown>,
  });

  if (debugLogEntries.length > maxDebugEntries) {
    debugLogEntries.splice(0, debugLogEntries.length - maxDebugEntries);
  }
}

function sanitizeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_");
}

export function getDebugLogSnapshot() {
  return {
    exportedAt: new Date().toISOString(),
    currentUrl: typeof window !== "undefined" ? window.location.href : null,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
    entryCount: debugLogEntries.length,
    entries: debugLogEntries,
  };
}

export function downloadDebugLogFile(options?: {
  sessionId?: string | null;
  sessionTitle?: string | null;
}) {
  const replay = buildReplayExport(options?.sessionId, options?.sessionTitle);
  const snapshot = {
    ...getDebugLogSnapshot(),
    sessionId: options?.sessionId ?? null,
    sessionTitle: options?.sessionTitle ?? null,
    replay,
  };
  const fileName = sanitizeFileName(
    `yumegumi_debug_${options?.sessionId ?? "global"}_${new Date().toISOString()}.json`,
  );
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
