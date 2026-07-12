import {
  materialPresets,
  type MaterialPreset,
} from "../../domain/model/materialPresets";
import {
  recordDebugLog,
  serializeHeadersForDebug,
  serializeResponseBodyForDebug,
  snapshotErrorForDebug,
} from "../../domain/debug/apiDebugLog";
import { createMaterialTextureCanvas } from "./materialTextureFactory";
import { parseObjMesh, type ParsedObjMesh } from "./objViewerCore";

export type MaterialTextureMap = Record<MaterialPreset, HTMLCanvasElement>;

export const fallbackMesh: ParsedObjMesh = {
  vertices: [],
  faces: [],
};
export const fallbackSourceLabel = "3Dモデル";

let materialTexturePromise: Promise<MaterialTextureMap> | null = null;

export function normalizeObjUrl(objUrl: string) {
  if (typeof window !== "undefined" && window.location.protocol === "file:") {
    return null;
  }

  return objUrl;
}

function buildObjSourceLabel(objUrl: string) {
  if (objUrl.startsWith("data:")) {
    return fallbackSourceLabel;
  }

  try {
    const url = new URL(
      objUrl,
      typeof window !== "undefined" ? window.location.origin : "http://localhost",
    );
    const fileName = url.pathname.split("/").filter(Boolean).pop();

    if (!fileName || fileName === "model") {
      return "API取得OBJ";
    }

    return decodeURIComponent(fileName);
  } catch {
    return "OBJデータ";
  }
}

function extractSessionIdFromObjUrl(objUrl: string) {
  const match = objUrl.match(/\/sessions\/([^/]+)\//);
  return match?.[1] ?? null;
}

export async function loadObjMeshFromUrl(
  objUrl: string,
): Promise<{ mesh: ParsedObjMesh; sourceLabel: string }> {
  const resolvedUrl = normalizeObjUrl(objUrl);
  if (!resolvedUrl) {
    recordDebugLog({
      category: "model-viewer",
      action: "load-obj-mesh-fallback",
      data: {
        objUrl,
        reason: "file-protocol-or-unavailable-url",
      },
    });
    return {
      mesh: fallbackMesh,
      sourceLabel: fallbackSourceLabel,
    };
  }

  const sessionId = extractSessionIdFromObjUrl(resolvedUrl);

  try {
    const startedAt = Date.now();
    const response = await fetch(resolvedUrl);
    if (!response.ok) {
      throw new Error(`OBJの読み込みに失敗しました: ${resolvedUrl}`);
    }

    const source = await response.text();
    recordDebugLog({
      category: "model-viewer",
      action: "load-obj-mesh",
      sessionId,
      data: {
        url: resolvedUrl,
        method: "GET",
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
    return {
      mesh: parseObjMesh(source),
      sourceLabel: buildObjSourceLabel(resolvedUrl),
    };
  } catch (error) {
    recordDebugLog({
      category: "model-viewer",
      action: "load-obj-mesh-error",
      sessionId,
      data: {
        url: resolvedUrl,
        error: snapshotErrorForDebug(error),
      },
    });

    return {
      mesh: fallbackMesh,
      sourceLabel: fallbackSourceLabel,
    };
  }
}

function createTextureMap() {
  return Object.fromEntries(
    materialPresets.map((materialPreset) => [
      materialPreset,
      createMaterialTextureCanvas(materialPreset),
    ]),
  ) as MaterialTextureMap;
}

export async function loadMaterialTextures() {
  if (!materialTexturePromise) {
    materialTexturePromise = Promise.resolve(createTextureMap());
  }

  return materialTexturePromise;
}
