import {
  normalizeMaterialLookupLabel,
  type MaterialPreset,
} from "../../domain/model/materialPresets";

type Vec3 = {
  x: number;
  y: number;
  z: number;
};

type ScreenPoint = {
  x: number;
  y: number;
  z: number;
};

type UvPoint = {
  u: number;
  v: number;
};

type RgbColor = {
  r: number;
  g: number;
  b: number;
};

export type ObjFace = {
  indices: [number, number, number];
  partIndex: number;
  partLabel: string;
};

export type ParsedObjMesh = {
  vertices: Vec3[];
  faces: ObjFace[];
};

export type RenderMode = "parts" | "finish";
export type RenderProjectionMode = "perspective" | "orthographic";
export type RenderBackgroundVariant = "studio" | "technical";

type RenderOptions = {
  width: number;
  height: number;
  rotationX: number;
  rotationY: number;
  zoom: number;
  panX: number;
  panY: number;
  projectionMode?: RenderProjectionMode;
  dimensions: {
    width: number;
    height: number;
    depth: number;
  };
  showDimensions?: boolean;
  showEnvironment?: boolean;
  backgroundVariant?: RenderBackgroundVariant;
  shadeMode?: "lit" | "flat";
  mode: RenderMode;
  materialPreset: MaterialPreset;
  partMaterialPresets?: MaterialPreset[];
  partMaterialLabelMap?: Record<string, MaterialPreset>;
  partMaterialSourceByIndex?: string[];
  partMaterialSourceLabelMap?: Record<string, string>;
  materialTextures?: Partial<Record<MaterialPreset, CanvasImageSource | null>>;
  partColors: string[];
  partColorLabelMap?: Record<string, string>;
  highlightPartLabels?: string[];
  surfaceOpacity?: number;
};

type TriangleDraw = {
  color: string;
  depth: number;
  fillColor: RgbColor;
  highlightAlpha: number;
  intensity: number;
  isHighlighted: boolean;
  materialPreset: MaterialPreset;
  normalObject: Vec3;
  partIndex: number;
  points: [ScreenPoint, ScreenPoint, ScreenPoint];
  shadowAlpha: number;
  textureBrightness: number;
  textureSaturation: number;
  textureTintAlpha: number;
  textureTintColor: RgbColor;
  texturePoints?: [UvPoint, UvPoint, UvPoint];
  vertices: [Vec3, Vec3, Vec3];
};

type TextureRasterData = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

type HighlightMask = {
  pixelWidth: number;
  pixelHeight: number;
  selectedPixels: Uint8Array;
};

type MeshBounds = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

const defaultPalette = ["#d49a59", "#7f8a99", "#ceb08a", "#8390a1", "#b6804b"];
const textureScale = 220;
const maxTextureRotation = Math.PI / 2.8;
const textureRotationJitter = Math.PI / 15;
const cameraDistance = 4.2;
const nearClipPadding = 0.35;
const maxVisibleDepth = cameraDistance - nearClipPadding;
const textureRasterCache = new WeakMap<object, TextureRasterData>();

export function normalizePartLabel(label: string) {
  return normalizeMaterialLookupLabel(label);
}

type PartSelectionMatcher = {
  visibleLabelSet: Set<string>;
};

function buildPartSelectionMatcher(partLabels: string[]): PartSelectionMatcher | null {
  if (partLabels.length === 0) {
    return null;
  }

  const visibleLabelSet = new Set<string>();

  for (const label of partLabels) {
    const normalizedLabel = normalizePartLabel(label);
    if (!normalizedLabel) {
      continue;
    }

    visibleLabelSet.add(normalizedLabel);
  }

  if (visibleLabelSet.size === 0) {
    return null;
  }

  return {
    visibleLabelSet,
  };
}

function matchesPartSelection(
  face: Pick<ObjFace, "partLabel">,
  matcher: PartSelectionMatcher,
) {
  return matcher.visibleLabelSet.has(normalizePartLabel(face.partLabel));
}

function parseFaceIndex(token: string, vertexCount: number) {
  const rawIndex = Number(token.split("/")[0]);
  if (!Number.isFinite(rawIndex) || rawIndex === 0) {
    return null;
  }
  return rawIndex > 0 ? rawIndex - 1 : vertexCount + rawIndex;
}

function convertYUpLeftHandedVertexToRendererSpace(vertex: Vec3): Vec3 {
  return {
    x: vertex.x,
    y: vertex.z,
    z: vertex.y,
  };
}

function normalizeMesh(mesh: ParsedObjMesh): ParsedObjMesh {
  if (mesh.vertices.length === 0) {
    return mesh;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const vertex of mesh.vertices) {
    minX = Math.min(minX, vertex.x);
    minY = Math.min(minY, vertex.y);
    minZ = Math.min(minZ, vertex.z);
    maxX = Math.max(maxX, vertex.x);
    maxY = Math.max(maxY, vertex.y);
    maxZ = Math.max(maxZ, vertex.z);
  }

  const center = {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    z: (minZ + maxZ) / 2,
  };
  const maxSpan = Math.max(maxX - minX, maxY - minY, maxZ - minZ) || 1;
  const scale = 1.8 / maxSpan;

  return {
    faces: mesh.faces,
    vertices: mesh.vertices.map((vertex) => ({
      x: (vertex.x - center.x) * scale,
      y: (vertex.y - center.y) * scale,
      z: (vertex.z - center.z) * scale,
    })),
  };
}

export function parseObjMesh(source: string): ParsedObjMesh {
  const vertices: Vec3[] = [];
  const faces: ObjFace[] = [];
  const defaultPartLabel = "default";
  const partIndexMap = new Map<string, number>([[defaultPartLabel, 0]]);
  let currentPartLabel = defaultPartLabel;

  function getPartIndex(label: string) {
    const existing = partIndexMap.get(label);
    if (existing !== undefined) {
      return existing;
    }

    const nextIndex = partIndexMap.size;
    partIndexMap.set(label, nextIndex);
    return nextIndex;
  }

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    if (line.startsWith("g ") || line.startsWith("o ") || line.startsWith("usemtl ")) {
      const nextLabel = line.replace(/^(g|o|usemtl)\s+/, "").trim();
      currentPartLabel = nextLabel || defaultPartLabel;
      getPartIndex(currentPartLabel);
      continue;
    }

    if (line.startsWith("v ")) {
      const [, x, y, z] = line.split(/\s+/);
      vertices.push(convertYUpLeftHandedVertexToRendererSpace({
        x: Number(x),
        y: Number(y),
        z: Number(z),
      }));
      continue;
    }

    if (line.startsWith("f ")) {
      const tokens = line.split(/\s+/).slice(1);
      const vertexIndices = tokens
        .map((token) => parseFaceIndex(token, vertices.length))
        .filter((value): value is number => value !== null);

      for (let index = 1; index < vertexIndices.length - 1; index += 1) {
        faces.push({
          indices: [
            vertexIndices[0],
            vertexIndices[index],
            vertexIndices[index + 1],
          ],
          partIndex: getPartIndex(currentPartLabel),
          partLabel: currentPartLabel,
        });
      }
    }
  }

  return normalizeMesh({ vertices, faces });
}

export function filterObjMeshByPartLabels(
  mesh: ParsedObjMesh,
  visiblePartLabels: string[],
): ParsedObjMesh {
  const matcher = buildPartSelectionMatcher(visiblePartLabels);
  if (!matcher) {
    return mesh;
  }

  const faces = mesh.faces.filter((face) => matchesPartSelection(face, matcher));

  if (faces.length === 0) {
    return mesh;
  }

  const nextVertices: Vec3[] = [];
  const vertexIndexMap = new Map<number, number>();
  const remappedFaces = faces.map((face) => ({
    ...face,
    indices: face.indices.map((vertexIndex) => {
      const existing = vertexIndexMap.get(vertexIndex);
      if (existing !== undefined) {
        return existing;
      }

      const nextIndex = nextVertices.length;
      vertexIndexMap.set(vertexIndex, nextIndex);
      nextVertices.push(mesh.vertices[vertexIndex]);
      return nextIndex;
    }) as [number, number, number],
  }));

  return normalizeMesh({
    vertices: nextVertices,
    faces: remappedFaces,
  });
}

function subtract(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.x - b.x,
    y: a.y - b.y,
    z: a.z - b.z,
  };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(vector: Vec3): Vec3 {
  const length = Math.hypot(vector.x, vector.y, vector.z) || 1;
  return {
    x: vector.x / length,
    y: vector.y / length,
    z: vector.z / length,
  };
}

function rotatePoint(point: Vec3, rotationX: number, rotationY: number): Vec3 {
  const cosX = Math.cos(rotationX);
  const sinX = Math.sin(rotationX);
  const cosY = Math.cos(rotationY);
  const sinY = Math.sin(rotationY);

  const rotatedX = {
    x: point.x,
    y: point.y * cosX - point.z * sinX,
    z: point.y * sinX + point.z * cosX,
  };

  return {
    x: rotatedX.x * cosY - rotatedX.y * sinY,
    y: rotatedX.x * sinY + rotatedX.y * cosY,
    z: rotatedX.z,
  };
}

function isInsideNearPlane(point: Vec3) {
  return point.y <= maxVisibleDepth;
}

function intersectNearPlane(start: Vec3, end: Vec3): Vec3 {
  const deltaDepth = end.y - start.y || 0.00001;
  const t = (maxVisibleDepth - start.y) / deltaDepth;

  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
    z: start.z + (end.z - start.z) * t,
  };
}

function clipSegmentToNearPlane(start: Vec3, end: Vec3): [Vec3, Vec3] | null {
  const startInside = isInsideNearPlane(start);
  const endInside = isInsideNearPlane(end);

  if (!startInside && !endInside) {
    return null;
  }

  if (startInside && endInside) {
    return [start, end];
  }

  const intersection = intersectNearPlane(start, end);
  return startInside ? [start, intersection] : [intersection, end];
}

function clipPolygonToNearPlane(points: Vec3[]): Vec3[] {
  if (points.length === 0) {
    return [];
  }

  const clipped: Vec3[] = [];

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const currentInside = isInsideNearPlane(current);
    const nextInside = isInsideNearPlane(next);

    if (currentInside && nextInside) {
      clipped.push(next);
      continue;
    }

    if (currentInside && !nextInside) {
      clipped.push(intersectNearPlane(current, next));
      continue;
    }

    if (!currentInside && nextInside) {
      clipped.push(intersectNearPlane(current, next));
      clipped.push(next);
    }
  }

  return clipped;
}

function getMeshBounds(vertices: Vec3[]): MeshBounds {
  return vertices.reduce<MeshBounds>(
    (bounds, vertex) => ({
      minX: Math.min(bounds.minX, vertex.x),
      maxX: Math.max(bounds.maxX, vertex.x),
      minY: Math.min(bounds.minY, vertex.y),
      maxY: Math.max(bounds.maxY, vertex.y),
      minZ: Math.min(bounds.minZ, vertex.z),
      maxZ: Math.max(bounds.maxZ, vertex.z),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
      minZ: Number.POSITIVE_INFINITY,
      maxZ: Number.NEGATIVE_INFINITY,
    },
  );
}

function projectPoint(
  point: Vec3,
  width: number,
  height: number,
  zoom: number,
  projectionMode: RenderProjectionMode,
  panX = 0,
  panY = 0,
): ScreenPoint {
  if (projectionMode === "orthographic") {
    const scale = Math.min(width, height) * 0.4 * zoom;

    return {
      x: width / 2 + panX + point.x * scale,
      y: height / 2 + panY - point.z * scale,
      z: point.y,
    };
  }

  const distanceToCamera = Math.max(nearClipPadding, cameraDistance - point.y);
  const perspective = (Math.min(width, height) * 0.72 * zoom) / distanceToCamera;

  return {
    x: width / 2 + panX + point.x * perspective,
    y: height / 2 + panY - point.z * perspective,
    // Use reciprocal camera distance so the software Z buffer stays correct under perspective.
    z: 1 / distanceToCamera,
  };
}

function getProjectedBounds(points: ScreenPoint[]) {
  return points.reduce(
    (bounds, point) => ({
      minX: Math.min(bounds.minX, point.x),
      maxX: Math.max(bounds.maxX, point.x),
      minY: Math.min(bounds.minY, point.y),
      maxY: Math.max(bounds.maxY, point.y),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
    },
  );
}

function resolveAutoCenterPan(
  points: Vec3[],
  width: number,
  height: number,
  zoom: number,
  projectionMode: RenderProjectionMode,
) {
  if (points.length === 0) {
    return { panX: 0, panY: 0 };
  }

  const projectedBounds = getProjectedBounds(
    points.map((point) => projectPoint(point, width, height, zoom, projectionMode)),
  );
  const projectedCenterX = (projectedBounds.minX + projectedBounds.maxX) / 2;
  const projectedCenterY = (projectedBounds.minY + projectedBounds.maxY) / 2;

  return {
    panX: width / 2 - projectedCenterX,
    panY: height / 2 - projectedCenterY,
  };
}

function drawLineSegment(
  ctx: CanvasRenderingContext2D,
  start: ScreenPoint,
  end: ScreenPoint,
  color: string,
  lineWidth: number,
) {
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawArrowCap(
  ctx: CanvasRenderingContext2D,
  from: ScreenPoint,
  to: ScreenPoint,
  color: string,
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const size = 8;

  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - Math.cos(angle - Math.PI / 7) * size,
    to.y - Math.sin(angle - Math.PI / 7) * size,
  );
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - Math.cos(angle + Math.PI / 7) * size,
    to.y - Math.sin(angle + Math.PI / 7) * size,
  );
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawDimensionLine(
  ctx: CanvasRenderingContext2D,
  start: ScreenPoint,
  end: ScreenPoint,
  label: string,
  color: string,
) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const length = Math.hypot(deltaX, deltaY);
  if (length < 18) {
    return;
  }

  drawLineSegment(ctx, start, end, color, 1.4);
  drawArrowCap(ctx, end, start, color);
  drawArrowCap(ctx, start, end, color);

  const normalX = -deltaY / length;
  const normalY = deltaX / length;
  const labelX = (start.x + end.x) / 2 + normalX * 14;
  const labelY = (start.y + end.y) / 2 + normalY * 14;
  let angle = Math.atan2(deltaY, deltaX);
  if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
    angle += Math.PI;
  }

  ctx.save();
  ctx.translate(labelX, labelY);
  ctx.rotate(angle);
  ctx.font = "600 13px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
  ctx.lineWidth = 4;
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(label, 0, 0);
  ctx.restore();
}

function drawDimensionGuides(
  ctx: CanvasRenderingContext2D,
  bounds: MeshBounds,
  options: Pick<
    RenderOptions,
    | "width"
    | "height"
    | "rotationX"
    | "rotationY"
    | "zoom"
    | "panX"
    | "panY"
    | "projectionMode"
    | "dimensions"
  >,
) {
  const {
    width,
    height,
    rotationX,
    rotationY,
    zoom,
    panX,
    panY,
    projectionMode = "perspective",
    dimensions,
  } = options;
  const color = "#5f8cff";
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const spanZ = bounds.maxZ - bounds.minZ;
  const offsetX = Math.max(spanX * 0.18, 0.16);
  const offsetY = Math.max(spanY * 0.16, 0.14);
  const offsetZ = Math.max(spanZ * 0.2, 0.16);
  const frontY = bounds.maxY + offsetY;
  const rightX = bounds.maxX + offsetX;
  const bottomZ = bounds.minZ - offsetZ;

  const projectGuidePoint = (point: Vec3) =>
    projectPoint(
      rotatePoint(point, rotationX, rotationY),
      width,
      height,
      zoom,
      projectionMode,
      panX,
      panY,
    );

  const widthEdgeA = projectGuidePoint({ x: bounds.minX, y: frontY, z: bounds.minZ });
  const widthEdgeB = projectGuidePoint({ x: bounds.maxX, y: frontY, z: bounds.minZ });
  const widthDimA = projectGuidePoint({ x: bounds.minX, y: frontY, z: bottomZ });
  const widthDimB = projectGuidePoint({ x: bounds.maxX, y: frontY, z: bottomZ });

  const heightEdgeA = projectGuidePoint({ x: rightX, y: frontY, z: bounds.minZ });
  const heightEdgeB = projectGuidePoint({ x: rightX, y: frontY, z: bounds.maxZ });
  const heightRefA = projectGuidePoint({ x: bounds.maxX, y: frontY, z: bounds.minZ });
  const heightRefB = projectGuidePoint({ x: bounds.maxX, y: frontY, z: bounds.maxZ });

  const depthRefA = projectGuidePoint({ x: rightX, y: bounds.maxY, z: bottomZ });
  const depthRefB = projectGuidePoint({ x: rightX, y: bounds.minY, z: bottomZ });
  const depthEdgeA = projectGuidePoint({ x: bounds.maxX, y: bounds.maxY, z: bottomZ });
  const depthEdgeB = projectGuidePoint({ x: bounds.maxX, y: bounds.minY, z: bottomZ });

  ctx.save();
  drawLineSegment(ctx, widthEdgeA, widthDimA, color, 1);
  drawLineSegment(ctx, widthEdgeB, widthDimB, color, 1);
  drawDimensionLine(ctx, widthDimA, widthDimB, `X ${dimensions.width} mm`, color);

  drawLineSegment(ctx, heightRefA, heightEdgeA, color, 1);
  drawLineSegment(ctx, heightRefB, heightEdgeB, color, 1);
  drawDimensionLine(ctx, heightEdgeA, heightEdgeB, `Y ${dimensions.height} mm`, color);

  drawLineSegment(ctx, depthEdgeA, depthRefA, color, 1);
  drawLineSegment(ctx, depthEdgeB, depthRefB, color, 1);
  drawDimensionLine(ctx, depthRefA, depthRefB, `Z ${dimensions.depth} mm`, color);
  ctx.restore();
}

function hexToRgb(hex: string) {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) {
    return { r: 212, g: 154, b: 89 };
  }

  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function parseColorToRgb(color: string) {
  if (color.startsWith("#")) {
    return hexToRgb(color);
  }

  const rgbMatch = color.match(
    /rgb\(\s*(?<r>\d+)\s*,\s*(?<g>\d+)\s*,\s*(?<b>\d+)\s*\)/i,
  );
  if (rgbMatch?.groups) {
    return {
      r: Number(rgbMatch.groups.r),
      g: Number(rgbMatch.groups.g),
      b: Number(rgbMatch.groups.b),
    };
  }

  return hexToRgb(color);
}

function clampColorChannel(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clampUnit(value: number) {
  return Math.max(0, Math.min(1, value));
}

function rgbToHsv(color: RgbColor) {
  const r = color.r / 255;
  const g = color.g / 255;
  const b = color.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let hue = 0;
  if (delta > 0) {
    if (max === r) {
      hue = ((g - b) / delta) % 6;
    } else if (max === g) {
      hue = (b - r) / delta + 2;
    } else {
      hue = (r - g) / delta + 4;
    }
  }

  return {
    h: (hue * 60 + 360) % 360,
    s: max === 0 ? 0 : delta / max,
    v: max,
  };
}

function hsvToRgb(hsv: { h: number; s: number; v: number }): RgbColor {
  const hue = ((hsv.h % 360) + 360) % 360;
  const saturation = clampUnit(hsv.s);
  const value = clampUnit(hsv.v);
  const chroma = value * saturation;
  const segment = hue / 60;
  const x = chroma * (1 - Math.abs((segment % 2) - 1));

  let r = 0;
  let g = 0;
  let b = 0;

  if (segment >= 0 && segment < 1) {
    r = chroma;
    g = x;
  } else if (segment < 2) {
    r = x;
    g = chroma;
  } else if (segment < 3) {
    g = chroma;
    b = x;
  } else if (segment < 4) {
    g = x;
    b = chroma;
  } else if (segment < 5) {
    r = x;
    b = chroma;
  } else {
    r = chroma;
    b = x;
  }

  const match = value - chroma;

  return {
    r: clampColorChannel((r + match) * 255),
    g: clampColorChannel((g + match) * 255),
    b: clampColorChannel((b + match) * 255),
  };
}

function adjustTextureSampleColor(
  color: RgbColor,
  brightness: number,
  saturation: number,
) {
  if (
    Math.abs(brightness - 1) < 0.001 &&
    Math.abs(saturation - 1) < 0.001
  ) {
    return color;
  }

  const hsv = rgbToHsv(color);
  return hsvToRgb({
    h: hsv.h,
    s: clampUnit(hsv.s * saturation),
    v: clampUnit(hsv.v * brightness),
  });
}

function shadeColor(color: string, intensity: number) {
  const { r, g, b } = hexToRgb(color);
  const blend = Math.max(0.24, Math.min(1.05, intensity));
  const highlight = 22;

  return `rgb(${Math.round(r * blend + highlight)}, ${Math.round(
    g * blend + highlight,
  )}, ${Math.round(b * blend + highlight)})`;
}

function blendColor(baseColor: string, mixColor: string, mixRatio: number) {
  const base = hexToRgb(baseColor);
  const mix = hexToRgb(mixColor);
  const ratio = Math.max(0, Math.min(1, mixRatio));
  const inverseRatio = 1 - ratio;
  const toHex = (value: number) => value.toString(16).padStart(2, "0");

  const r = Math.round(base.r * inverseRatio + mix.r * ratio);
  const g = Math.round(base.g * inverseRatio + mix.g * ratio);
  const b = Math.round(base.b * inverseRatio + mix.b * ratio);

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function getMaterialBaseColor(preset: MaterialPreset) {
  if (preset === "wood") return "#c89a62";
  if (preset === "wood_pine_wood") return "#e4cfaa";
  if (preset === "wood_plywood") return "#d3ae7f";
  if (preset === "wood_mdf") return "#b89b79";
  if (preset === "metal") return "#98a3ab";
  if (preset === "metal_steel") return "#7e858d";
  if (preset === "metal_aluminum") return "#bbc4cb";
  if (preset === "plastic") return "#ebe9e3";
  if (preset === "plastic_acrylic") return "#eef5f8";
  if (preset === "rubber") return "#47433f";
  if (preset === "rubber_natural_rubber") return "#3f3630";
  if (preset === "fabric") return "#b8b2a7";
  if (preset === "fabric_canvas") return "#d9ceb6";
  if (preset === "paper") return "#f0eadf";
  if (preset === "paper_cardboard") return "#c79b67";
  if (preset === "glass") return "#e7f0f4";
  if (preset === "glass_clear_glass") return "#eff7fb";
  if (preset === "stone") return "#b8b8b4";
  if (preset === "stone_marble") return "#eeece6";
  if (preset === "unknown") return "#b7b1a7";

  switch (preset) {
    case "合板":
      return "#d3ae7f";
    case "無垢材":
      return "#c78e53";
    case "集成材":
      return "#d0a06a";
    case "MDF":
      return "#b89b79";
    case "パーティクルボード":
      return "#c5a078";
    case "SPF材":
      return "#e3cda6";
    case "シナ合板":
      return "#ead8b2";
    case "スチール":
      return "#7e858d";
    case "アルミ":
      return "#bbc4cb";
    case "樹脂":
      return "#ebe9e3";
    case "アクリル":
      return "#edf4f7";
    case "不明":
      return "#b7b1a7";
    case "胶合板":
      return "#d3ae7f";
    case "实木":
      return "#c78e53";
    case "刨花板":
      return "#c5a078";
    case "钢材":
      return "#7e858d";
    case "铝材":
      return "#bbc4cb";
    case "树脂":
      return "#ebe9e3";
    case "亚克力":
      return "#edf4f7";
    case "未知":
      return "#b7b1a7";
    default:
      return "#b7b1a7";
  }
}

function isMaterialPresetFamily(preset: MaterialPreset, family: string) {
  return preset === family || preset.startsWith(`${family}_`);
}

function hasMaterialToken(materialKey: string, tokens: string[]) {
  return tokens.some((token) =>
    materialKey.includes(normalizeMaterialLookupLabel(token)),
  );
}

function getResolvedMaterialBaseColor(
  preset: MaterialPreset,
  materialSource?: string,
) {
  const materialKey = normalizeMaterialLookupLabel(materialSource ?? "");

  if (isMaterialPresetFamily(preset, "wood")) {
    if (hasMaterialToken(materialKey, ["ウォルナット", "walnut"])) return "#855b42";
    if (hasMaterialToken(materialKey, ["オーク", "oak"])) return "#b88957";
    if (hasMaterialToken(materialKey, ["ビーチ", "beech", "ブナ", "ぶな"])) return "#d4b17d";
    if (hasMaterialToken(materialKey, ["バーチ", "birch", "白樺", "しらかば"])) {
      return "#dbc294";
    }
    if (hasMaterialToken(materialKey, ["チーク", "teak"])) return "#ba7b4a";
    if (hasMaterialToken(materialKey, ["杉", "cedar", "sugi"])) return "#c18857";
    if (hasMaterialToken(materialKey, ["ヒノキ", "檜", "hinoki", "cypress"])) {
      return "#ddc79a";
    }
    if (hasMaterialToken(materialKey, ["合板", "plywood"])) return "#ca9d6b";
    if (hasMaterialToken(materialKey, ["mdf"])) return "#b79274";
    if (hasMaterialToken(materialKey, ["spf", "パイン", "pine"])) return "#e2cea6";
  }

  if (isMaterialPresetFamily(preset, "metal")) {
    if (hasMaterialToken(materialKey, ["ステンレス", "stainless"])) return "#aab5bf";
    if (hasMaterialToken(materialKey, ["アルミ", "aluminum", "aluminium"])) {
      return "#c2ccd5";
    }
    if (hasMaterialToken(materialKey, ["スチール", "steel", "iron", "鉄"])) {
      return "#7c858d";
    }
    if (hasMaterialToken(materialKey, ["真鍮", "brass"])) return "#be9957";
    if (hasMaterialToken(materialKey, ["銅", "copper"])) return "#b97958";
  }

  if (isMaterialPresetFamily(preset, "plastic")) {
    if (hasMaterialToken(materialKey, ["アクリル", "acrylic", "pmma"])) return "#eef6fb";
    if (hasMaterialToken(materialKey, ["abs"])) return "#ddd9d1";
    if (hasMaterialToken(materialKey, ["塩ビ", "pvc"])) return "#dde3e6";
    if (hasMaterialToken(materialKey, ["ポリカ", "polycarbonate"])) return "#e5ecef";
  }

  if (isMaterialPresetFamily(preset, "rubber")) {
    if (hasMaterialToken(materialKey, ["天然ゴム", "naturalrubber"])) return "#433832";
    if (hasMaterialToken(materialKey, ["eva"])) return "#535755";
  }

  if (isMaterialPresetFamily(preset, "fabric")) {
    if (hasMaterialToken(materialKey, ["帆布", "キャンバス", "canvas"])) return "#d8ccb3";
    if (hasMaterialToken(materialKey, ["デニム", "denim"])) return "#95a6b3";
    if (hasMaterialToken(materialKey, ["フェルト", "felt"])) return "#b8afa2";
  }

  if (isMaterialPresetFamily(preset, "paper")) {
    if (hasMaterialToken(materialKey, ["段ボール", "cardboard"])) return "#ca9d69";
    if (hasMaterialToken(materialKey, ["クラフト", "kraft"])) return "#cda26b";
  }

  if (isMaterialPresetFamily(preset, "glass")) {
    if (hasMaterialToken(materialKey, ["すりガラス", "frosted"])) return "#ddebed";
    if (hasMaterialToken(materialKey, ["透明", "clear", "glassclear"])) return "#eff7fb";
  }

  if (isMaterialPresetFamily(preset, "stone")) {
    if (hasMaterialToken(materialKey, ["大理石", "marble"])) return "#efede7";
    if (hasMaterialToken(materialKey, ["御影石", "granite"])) return "#aba9a4";
    if (hasMaterialToken(materialKey, ["コンクリート", "concrete"])) return "#adada8";
  }

  return getMaterialBaseColor(preset);
}

function getMaterialTextureTintAlpha(
  preset: MaterialPreset,
  materialSource?: string,
) {
  const materialKey = normalizeMaterialLookupLabel(materialSource ?? "");

  if (isMaterialPresetFamily(preset, "wood")) {
    if (hasMaterialToken(materialKey, ["ウォルナット", "walnut", "チーク", "teak"])) {
      return 0.18;
    }
    if (hasMaterialToken(materialKey, ["オーク", "oak", "ビーチ", "beech"])) {
      return 0.16;
    }
    if (hasMaterialToken(materialKey, ["合板", "plywood", "mdf"])) {
      return 0.15;
    }
    return 0.14;
  }

  if (isMaterialPresetFamily(preset, "metal")) {
    if (hasMaterialToken(materialKey, ["真鍮", "brass", "銅", "copper"])) {
      return 0.14;
    }
    return 0.1;
  }

  if (isMaterialPresetFamily(preset, "plastic")) {
    return hasMaterialToken(materialKey, ["アクリル", "acrylic", "pmma"]) ? 0.06 : 0.08;
  }

  if (isMaterialPresetFamily(preset, "glass")) {
    return 0.05;
  }

  if (isMaterialPresetFamily(preset, "stone")) {
    return 0.12;
  }

  if (isMaterialPresetFamily(preset, "paper")) {
    return 0.12;
  }

  if (isMaterialPresetFamily(preset, "fabric")) {
    return 0.1;
  }

  if (isMaterialPresetFamily(preset, "rubber")) {
    return 0.08;
  }

  return 0.09;
}

function hashMaterialKey(materialKey: string) {
  let hash = 2166136261;

  for (let index = 0; index < materialKey.length; index += 1) {
    hash ^= materialKey.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function applyMaterialStringVariance(
  base: { brightness: number; saturation: number },
  materialKey: string,
  options?: {
    brightnessAmount?: number;
    saturationAmount?: number;
  },
) {
  if (!materialKey) {
    return base;
  }

  const hash = hashMaterialKey(materialKey);
  const brightnessAmount = options?.brightnessAmount ?? 0.05;
  const saturationAmount = options?.saturationAmount ?? 0.08;
  const brightnessOffset = (((hash & 0xff) / 255) - 0.5) * brightnessAmount * 2;
  const saturationOffset = ((((hash >>> 8) & 0xff) / 255) - 0.5) * saturationAmount * 2;

  return {
    brightness: Math.max(0.78, Math.min(1.18, base.brightness + brightnessOffset)),
    saturation: Math.max(0.62, Math.min(1.24, base.saturation + saturationOffset)),
  };
}

function getMaterialTextureAdjustments(
  preset: MaterialPreset,
  materialSource?: string,
) {
  const materialKey = normalizeMaterialLookupLabel(materialSource ?? "");
  const withVariance = (
    base: { brightness: number; saturation: number },
    options?: { brightnessAmount?: number; saturationAmount?: number },
  ) => applyMaterialStringVariance(base, materialKey, options);

  if (isMaterialPresetFamily(preset, "wood")) {
    if (hasMaterialToken(materialKey, ["walnut", "\u30a6\u30a9\u30eb\u30ca\u30c3\u30c8"])) {
      return withVariance({ brightness: 0.84, saturation: 1.08 });
    }
    if (hasMaterialToken(materialKey, ["oak", "\u30aa\u30fc\u30af"])) {
      return withVariance({ brightness: 1.04, saturation: 1.1 });
    }
    if (
      hasMaterialToken(materialKey, [
        "beech",
        "\u30d3\u30fc\u30c1",
        "\u30d6\u30ca",
        "\u3076\u306a",
      ])
    ) {
      return withVariance({ brightness: 1.08, saturation: 0.94 });
    }
    if (
      hasMaterialToken(materialKey, [
        "birch",
        "\u30d0\u30fc\u30c1",
        "\u767d\u6a3a",
        "\u3057\u3089\u304b\u3070",
      ])
    ) {
      return withVariance({ brightness: 1.12, saturation: 0.9 });
    }
    if (hasMaterialToken(materialKey, ["teak", "\u30c1\u30fc\u30af"])) {
      return withVariance({ brightness: 0.93, saturation: 1.14 });
    }
    if (hasMaterialToken(materialKey, ["cedar", "sugi", "\u6749"])) {
      return withVariance({ brightness: 0.98, saturation: 1.12 });
    }
    if (
      hasMaterialToken(materialKey, [
        "hinoki",
        "cypress",
        "\u30d2\u30ce\u30ad",
        "\u6a9c",
      ])
    ) {
      return withVariance({ brightness: 1.12, saturation: 0.86 });
    }
    if (hasMaterialToken(materialKey, ["plywood", "\u5408\u677f"])) {
      return withVariance({ brightness: 0.98, saturation: 0.9 });
    }
    if (hasMaterialToken(materialKey, ["mdf"])) {
      return withVariance({ brightness: 0.92, saturation: 0.74 });
    }
    if (
      hasMaterialToken(materialKey, [
        "spf",
        "pine",
        "\u30d1\u30a4\u30f3",
      ])
    ) {
      return withVariance({ brightness: 1.1, saturation: 0.9 });
    }
    if (
      hasMaterialToken(materialKey, [
        "\u96c6\u6210\u6750",
        "laminatedwood",
        "gluedlaminated",
        "glulam",
      ])
    ) {
      return withVariance({ brightness: 1.02, saturation: 0.88 });
    }
    if (
      hasMaterialToken(materialKey, [
        "\u7121\u57a2\u6750",
        "\u7121\u57a2",
        "solidwood",
        "solidlumber",
      ])
    ) {
      return withVariance({ brightness: 0.99, saturation: 1.04 });
    }
    if (hasMaterialToken(materialKey, ["ash", "\u30a2\u30c3\u30b7\u30e5"])) {
      return withVariance({ brightness: 1.08, saturation: 0.92 });
    }
    if (hasMaterialToken(materialKey, ["maple", "\u30e1\u30fc\u30d7\u30eb"])) {
      return withVariance({ brightness: 1.12, saturation: 0.88 });
    }
    if (hasMaterialToken(materialKey, ["cherry", "\u30c1\u30a7\u30ea\u30fc"])) {
      return withVariance({ brightness: 0.95, saturation: 1.1 });
    }
    if (hasMaterialToken(materialKey, ["mahogany", "\u30de\u30db\u30ac\u30cb\u30fc"])) {
      return withVariance({ brightness: 0.86, saturation: 1.12 });
    }
    if (hasMaterialToken(materialKey, ["rubberwood", "\u30e9\u30d0\u30fc\u30a6\u30c3\u30c9"])) {
      return withVariance({ brightness: 1.03, saturation: 0.9 });
    }
    if (hasMaterialToken(materialKey, ["osb"])) {
      return withVariance({ brightness: 0.93, saturation: 0.98 });
    }
    if (
      hasMaterialToken(materialKey, [
        "particleboard",
        "\u30d1\u30fc\u30c6\u30a3\u30af\u30eb\u30dc\u30fc\u30c9",
      ])
    ) {
      return withVariance({ brightness: 0.9, saturation: 0.7 });
    }

    return withVariance({ brightness: 1, saturation: 0.96 });
  }

  if (isMaterialPresetFamily(preset, "metal")) {
    if (hasMaterialToken(materialKey, ["stainless", "\u30b9\u30c6\u30f3\u30ec\u30b9"])) {
      return withVariance({ brightness: 1.05, saturation: 0.7 });
    }
    if (
      hasMaterialToken(materialKey, [
        "aluminum",
        "aluminium",
        "\u30a2\u30eb\u30df",
      ])
    ) {
      return withVariance({ brightness: 1.06, saturation: 0.78 });
    }
    if (hasMaterialToken(materialKey, ["steel", "iron", "\u30b9\u30c1\u30fc\u30eb", "\u9244"])) {
      return withVariance({ brightness: 0.9, saturation: 0.7 });
    }
    if (hasMaterialToken(materialKey, ["brass", "\u771f\u9375"])) {
      return withVariance({ brightness: 0.96, saturation: 1.2 });
    }
    if (hasMaterialToken(materialKey, ["copper", "\u92c5"])) {
      return withVariance({ brightness: 0.95, saturation: 1.16 });
    }

    return withVariance({ brightness: 1, saturation: 0.82 });
  }

  if (isMaterialPresetFamily(preset, "plastic")) {
    if (
      hasMaterialToken(materialKey, [
        "acrylic",
        "pmma",
        "\u30a2\u30af\u30ea\u30eb",
      ])
    ) {
      return withVariance({ brightness: 1.08, saturation: 0.72 });
    }
    if (hasMaterialToken(materialKey, ["abs"])) {
      return withVariance({ brightness: 0.96, saturation: 0.78 });
    }
    if (hasMaterialToken(materialKey, ["pvc", "\u5869\u30d3"])) {
      return withVariance({ brightness: 0.98, saturation: 0.74 });
    }
    if (hasMaterialToken(materialKey, ["polycarbonate", "\u30dd\u30ea\u30ab"])) {
      return withVariance({ brightness: 1.04, saturation: 0.7 });
    }

    return withVariance({ brightness: 1, saturation: 0.86 });
  }

  if (isMaterialPresetFamily(preset, "rubber")) {
    if (
      hasMaterialToken(materialKey, [
        "naturalrubber",
        "\u5929\u7136\u30b4\u30e0",
      ])
    ) {
      return withVariance({ brightness: 0.92, saturation: 0.94 });
    }
    if (hasMaterialToken(materialKey, ["eva"])) {
      return withVariance({ brightness: 1.02, saturation: 0.8 });
    }

    return withVariance({ brightness: 1, saturation: 0.88 });
  }

  if (isMaterialPresetFamily(preset, "fabric")) {
    if (
      hasMaterialToken(materialKey, [
        "canvas",
        "\u30ad\u30e3\u30f3\u30d0\u30b9",
        "\u5e06\u5e03",
      ])
    ) {
      return withVariance({ brightness: 1.02, saturation: 0.92 });
    }
    if (hasMaterialToken(materialKey, ["denim", "\u30c7\u30cb\u30e0"])) {
      return withVariance({ brightness: 0.9, saturation: 0.96 });
    }
    if (hasMaterialToken(materialKey, ["felt", "\u30d5\u30a7\u30eb\u30c8"])) {
      return withVariance({ brightness: 0.96, saturation: 0.82 });
    }

    return withVariance({ brightness: 1, saturation: 0.9 });
  }

  if (isMaterialPresetFamily(preset, "paper")) {
    if (
      hasMaterialToken(materialKey, [
        "cardboard",
        "\u6bb5\u30dc\u30fc\u30eb",
      ])
    ) {
      return withVariance({ brightness: 0.95, saturation: 0.96 });
    }
    if (hasMaterialToken(materialKey, ["kraft", "\u30af\u30e9\u30d5\u30c8"])) {
      return withVariance({ brightness: 0.98, saturation: 1.02 });
    }

    return withVariance({ brightness: 1, saturation: 0.9 });
  }

  if (isMaterialPresetFamily(preset, "glass")) {
    if (
      hasMaterialToken(materialKey, [
        "frosted",
        "\u3059\u308a\u30ac\u30e9\u30b9",
      ])
    ) {
      return withVariance({ brightness: 1.04, saturation: 0.66 });
    }
    if (hasMaterialToken(materialKey, ["clear", "\u900f\u660e"])) {
      return withVariance({ brightness: 1.08, saturation: 0.58 });
    }

    return withVariance({ brightness: 1.04, saturation: 0.62 });
  }

  if (isMaterialPresetFamily(preset, "stone")) {
    if (hasMaterialToken(materialKey, ["marble", "\u5927\u7406\u77f3"])) {
      return withVariance({ brightness: 1.02, saturation: 0.78 });
    }
    if (hasMaterialToken(materialKey, ["granite", "\u5fa1\u5f71\u77f3"])) {
      return withVariance({ brightness: 0.94, saturation: 0.72 });
    }
    if (hasMaterialToken(materialKey, ["concrete", "\u30b3\u30f3\u30af\u30ea\u30fc\u30c8"])) {
      return withVariance({ brightness: 0.96, saturation: 0.64 });
    }

    return withVariance({ brightness: 1, saturation: 0.82 });
  }

  return withVariance({ brightness: 1, saturation: 1 }, {
    brightnessAmount: 0.06,
    saturationAmount: 0.1,
  });
}

function resolveFaceMaterialPreset(
  face: ObjFace,
  partMaterialPresets: MaterialPreset[] | undefined,
  partMaterialLabelMap: Record<string, MaterialPreset> | undefined,
  fallbackPreset: MaterialPreset,
) {
  const labelPreset = partMaterialLabelMap?.[normalizePartLabel(face.partLabel)];
  if (labelPreset) {
    return labelPreset;
  }

  return partMaterialPresets?.[face.partIndex] ?? fallbackPreset;
}

function resolveFaceMaterialSource(
  face: ObjFace,
  partMaterialSourceByIndex: string[] | undefined,
  partMaterialSourceLabelMap: Record<string, string> | undefined,
) {
  const labelSource = partMaterialSourceLabelMap?.[normalizePartLabel(face.partLabel)];
  if (labelSource) {
    return labelSource;
  }

  return partMaterialSourceByIndex?.[face.partIndex] ?? "";
}

function resolveFacePartColor(
  face: ObjFace,
  partColors: string[],
  partColorLabelMap: Record<string, string> | undefined,
) {
  const labelColor = partColorLabelMap?.[normalizePartLabel(face.partLabel)];
  if (labelColor) {
    return labelColor;
  }

  return partColors[face.partIndex % partColors.length];
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  variant: RenderBackgroundVariant,
) {
  if (variant === "technical") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = "rgba(119, 146, 191, 0.12)";
    ctx.lineWidth = 1;

    for (let x = 24; x < width; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    for (let y = 24; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(73, 109, 173, 0.22)";
    ctx.strokeRect(12, 12, width - 24, height - 24);
    return;
  }

  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "#faf9f5");
  gradient.addColorStop(0.55, "#f3f1eb");
  gradient.addColorStop(1, "#ece9e2");

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.6, height * 0.24, 0, width * 0.6, height * 0.24, width * 0.55);
  glow.addColorStop(0, "rgba(255, 255, 255, 0.92)");
  glow.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

function drawGroundPlane(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rotationX: number,
  rotationY: number,
  zoom: number,
  panX: number,
  panY: number,
) {
  const planeZ = -1.18;
  const extent = 4.2;
  const rotatedCorners = [
    { x: -extent, y: -extent, z: planeZ },
    { x: extent, y: -extent, z: planeZ },
    { x: extent, y: extent, z: planeZ },
    { x: -extent, y: extent, z: planeZ },
  ].map((point) => rotatePoint(point, rotationX, rotationY));
  const clippedCorners = clipPolygonToNearPlane(rotatedCorners);

  if (clippedCorners.length >= 3) {
    const projectedCorners = clippedCorners.map((point) =>
      projectPoint(point, width, height, zoom, "perspective", panX, panY),
    );

    ctx.beginPath();
    ctx.moveTo(projectedCorners[0].x, projectedCorners[0].y);
    for (const corner of projectedCorners.slice(1)) {
      ctx.lineTo(corner.x, corner.y);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(243, 240, 233, 0.96)";
    ctx.fill();
  }

  for (let index = -8; index <= 8; index += 1) {
    const major = index === 0 || index % 4 === 0;
    const stroke = major ? "rgba(166, 160, 151, 0.38)" : "rgba(188, 183, 175, 0.22)";

    const lineA = clipSegmentToNearPlane(
      rotatePoint({ x: index * 0.5, y: -extent, z: planeZ }, rotationX, rotationY),
      rotatePoint({ x: index * 0.5, y: extent, z: planeZ }, rotationX, rotationY),
    );

    const lineB = clipSegmentToNearPlane(
      rotatePoint({ x: -extent, y: index * 0.5, z: planeZ }, rotationX, rotationY),
      rotatePoint({ x: extent, y: index * 0.5, z: planeZ }, rotationX, rotationY),
    );

    if (!lineA && !lineB) {
      continue;
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = major ? 1.35 : 1;

    if (lineA) {
      const projectedLineA = lineA.map((point) =>
        projectPoint(point, width, height, zoom, "perspective", panX, panY),
      ) as [ScreenPoint, ScreenPoint];

      ctx.beginPath();
      ctx.moveTo(projectedLineA[0].x, projectedLineA[0].y);
      ctx.lineTo(projectedLineA[1].x, projectedLineA[1].y);
      ctx.stroke();
    }

    if (lineB) {
      const projectedLineB = lineB.map((point) =>
        projectPoint(point, width, height, zoom, "perspective", panX, panY),
      ) as [ScreenPoint, ScreenPoint];

      ctx.beginPath();
      ctx.moveTo(projectedLineB[0].x, projectedLineB[0].y);
      ctx.lineTo(projectedLineB[1].x, projectedLineB[1].y);
      ctx.stroke();
    }
  }
}

function drawShadow(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rotationX: number,
  rotationY: number,
  zoom: number,
  panX: number,
  panY: number,
) {
  const rotatedShadowPoints = [
    { x: -1.05, y: -0.9, z: -1.17 },
    { x: 1.05, y: -0.9, z: -1.17 },
    { x: 1.05, y: 0.9, z: -1.17 },
    { x: -1.05, y: 0.9, z: -1.17 },
  ].map((point) => rotatePoint(point, rotationX, rotationY));
  const clippedShadowPoints = clipPolygonToNearPlane(rotatedShadowPoints);

  if (clippedShadowPoints.length < 3) {
    return;
  }

  const projectedShadowPoints = clippedShadowPoints.map((point) =>
    projectPoint(point, width, height, zoom, "perspective", panX, panY),
  );

  ctx.beginPath();
  ctx.moveTo(projectedShadowPoints[0].x, projectedShadowPoints[0].y);
  for (const point of projectedShadowPoints.slice(1)) {
    ctx.lineTo(point.x, point.y);
  }
  ctx.closePath();
  ctx.fillStyle = "rgba(60, 54, 45, 0.12)";
  ctx.fill();
}

function rotateUvPoint(point: UvPoint, rotation: number): UvPoint {
  if (rotation === 0) {
    return point;
  }

  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);

  return {
    u: point.u * cos - point.v * sin,
    v: point.u * sin + point.v * cos,
  };
}

function computePartTextureRotation(partIndex: number) {
  const primarySeed = Math.sin((partIndex + 1) * 12.9898) * 43758.5453;
  const secondarySeed = Math.sin((partIndex + 1) * 78.233) * 12345.6789;
  const primary = primarySeed - Math.floor(primarySeed);
  const secondary = secondarySeed - Math.floor(secondarySeed);

  return (
    (primary - 0.5) * maxTextureRotation * 2 +
    (secondary - 0.5) * textureRotationJitter * 2
  );
}

function computeTriplanarUv(
  vertex: Vec3,
  normalObject: Vec3,
  textureRotation = 0,
): UvPoint {
  const weights = {
    x: Math.abs(normalObject.x),
    y: Math.abs(normalObject.y),
    z: Math.abs(normalObject.z),
  };
  const total = weights.x + weights.y + weights.z || 1;
  const blend = {
    x: weights.x / total,
    y: weights.y / total,
    z: weights.z / total,
  };

  const projectionX = rotateUvPoint(
    { u: vertex.z * textureScale, v: vertex.y * textureScale },
    textureRotation,
  );
  const projectionY = rotateUvPoint(
    { u: vertex.x * textureScale, v: vertex.z * textureScale },
    textureRotation,
  );
  const projectionZ = rotateUvPoint(
    { u: vertex.x * textureScale, v: vertex.y * textureScale },
    textureRotation,
  );

  return {
    u:
      projectionX.u * blend.x +
      projectionY.u * blend.y +
      projectionZ.u * blend.z,
    v:
      projectionX.v * blend.x +
      projectionY.v * blend.y +
      projectionZ.v * blend.z,
  };
}

function computeAffineTransform(
  uvPoints: [UvPoint, UvPoint, UvPoint],
  screenPoints: [ScreenPoint, ScreenPoint, ScreenPoint],
) {
  const [uv1, uv2, uv3] = uvPoints;
  const [p1, p2, p3] = screenPoints;
  const denominator =
    uv1.u * (uv2.v - uv3.v) +
    uv2.u * (uv3.v - uv1.v) +
    uv3.u * (uv1.v - uv2.v);

  if (Math.abs(denominator) < 0.0001) {
    return null;
  }

  const a =
    (p1.x * (uv2.v - uv3.v) +
      p2.x * (uv3.v - uv1.v) +
      p3.x * (uv1.v - uv2.v)) /
    denominator;
  const b =
    (p1.y * (uv2.v - uv3.v) +
      p2.y * (uv3.v - uv1.v) +
      p3.y * (uv1.v - uv2.v)) /
    denominator;
  const c =
    (p1.x * (uv3.u - uv2.u) +
      p2.x * (uv1.u - uv3.u) +
      p3.x * (uv2.u - uv1.u)) /
    denominator;
  const d =
    (p1.y * (uv3.u - uv2.u) +
      p2.y * (uv1.u - uv3.u) +
      p3.y * (uv2.u - uv1.u)) /
    denominator;
  const e =
    (p1.x * (uv2.u * uv3.v - uv3.u * uv2.v) +
      p2.x * (uv3.u * uv1.v - uv1.u * uv3.v) +
      p3.x * (uv1.u * uv2.v - uv2.u * uv1.v)) /
    denominator;
  const f =
    (p1.y * (uv2.u * uv3.v - uv3.u * uv2.v) +
      p2.y * (uv3.u * uv1.v - uv1.u * uv3.v) +
      p3.y * (uv1.u * uv2.v - uv2.u * uv1.v)) /
    denominator;

  return { a, b, c, d, e, f };
}

function getTextureRasterData(texture: CanvasImageSource) {
  if (typeof document === "undefined" || typeof texture !== "object" || texture === null) {
    return null;
  }

  const textureObject = texture as object;
  const cached = textureRasterCache.get(textureObject);
  if (cached) {
    return cached;
  }

  const source = texture as {
    width?: number;
    height?: number;
    naturalWidth?: number;
    naturalHeight?: number;
    videoWidth?: number;
    videoHeight?: number;
  };
  const width = source.naturalWidth ?? source.videoWidth ?? source.width ?? 0;
  const height = source.naturalHeight ?? source.videoHeight ?? source.height ?? 0;

  if (width <= 0 || height <= 0) {
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const canvasContext = canvas.getContext("2d");
  if (!canvasContext) {
    return null;
  }

  canvasContext.drawImage(texture, 0, 0, width, height);
  const imageData = canvasContext.getImageData(0, 0, width, height);
  const rasterData = {
    data: imageData.data,
    width,
    height,
  };
  textureRasterCache.set(textureObject, rasterData);
  return rasterData;
}

function wrapTextureCoordinate(value: number, size: number) {
  const wrapped = value % size;
  return wrapped < 0 ? wrapped + size : wrapped;
}

function readTexturePixel(textureData: TextureRasterData, x: number, y: number): RgbColor {
  const pixelIndex = (y * textureData.width + x) * 4;
  return {
    r: textureData.data[pixelIndex],
    g: textureData.data[pixelIndex + 1],
    b: textureData.data[pixelIndex + 2],
  };
}

function sampleTextureBilinear(
  textureData: TextureRasterData,
  u: number,
  v: number,
): RgbColor {
  const sampleX = wrapTextureCoordinate(u - 0.5, textureData.width);
  const sampleY = wrapTextureCoordinate(v - 0.5, textureData.height);
  const x0 = Math.floor(sampleX);
  const y0 = Math.floor(sampleY);
  const x1 = (x0 + 1) % textureData.width;
  const y1 = (y0 + 1) % textureData.height;
  const tx = sampleX - x0;
  const ty = sampleY - y0;

  const c00 = readTexturePixel(textureData, x0, y0);
  const c10 = readTexturePixel(textureData, x1, y0);
  const c01 = readTexturePixel(textureData, x0, y1);
  const c11 = readTexturePixel(textureData, x1, y1);

  const topWeight = 1 - ty;
  const bottomWeight = ty;
  const leftWeight = 1 - tx;
  const rightWeight = tx;

  return {
    r: clampColorChannel(
      c00.r * leftWeight * topWeight +
        c10.r * rightWeight * topWeight +
        c01.r * leftWeight * bottomWeight +
        c11.r * rightWeight * bottomWeight,
    ),
    g: clampColorChannel(
      c00.g * leftWeight * topWeight +
        c10.g * rightWeight * topWeight +
        c01.g * leftWeight * bottomWeight +
        c11.g * rightWeight * bottomWeight,
    ),
    b: clampColorChannel(
      c00.b * leftWeight * topWeight +
        c10.b * rightWeight * topWeight +
        c01.b * leftWeight * bottomWeight +
        c11.b * rightWeight * bottomWeight,
    ),
  };
}

function shouldUseDepthRasterizer(surfaceOpacity: number) {
  return surfaceOpacity >= 0.999;
}

function blendOver(
  base: RgbColor,
  overlay: RgbColor,
  alpha: number,
): RgbColor {
  const inverseAlpha = 1 - alpha;
  return {
    r: clampColorChannel(base.r * inverseAlpha + overlay.r * alpha),
    g: clampColorChannel(base.g * inverseAlpha + overlay.g * alpha),
    b: clampColorChannel(base.b * inverseAlpha + overlay.b * alpha),
  };
}

function rasterizeTriangles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  triangles: TriangleDraw[],
  mode: RenderMode,
  materialTextures: Partial<Record<MaterialPreset, CanvasImageSource | null>> | undefined,
) {
  const canvasElement = ctx.canvas;
  const pixelWidth = Math.max(1, canvasElement.width);
  const pixelHeight = Math.max(1, canvasElement.height);
  const pixelScaleX = pixelWidth / Math.max(1, width);
  const pixelScaleY = pixelHeight / Math.max(1, height);
  const imageData = ctx.getImageData(0, 0, pixelWidth, pixelHeight);
  const pixels = imageData.data;
  const depthBuffer = new Float32Array(pixelWidth * pixelHeight);
  const selectedPixels = new Uint8Array(pixelWidth * pixelHeight);
  depthBuffer.fill(Number.NEGATIVE_INFINITY);

  const edge = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
  ) => (cx - ax) * (by - ay) - (cy - ay) * (bx - ax);

  for (const triangle of triangles) {
    const texture =
      mode === "finish"
        ? (materialTextures?.[triangle.materialPreset] ?? null)
        : null;
    const textureData = texture ? getTextureRasterData(texture) : null;
    const p0 = {
      x: triangle.points[0].x * pixelScaleX,
      y: triangle.points[0].y * pixelScaleY,
      z: triangle.points[0].z,
    };
    const p1 = {
      x: triangle.points[1].x * pixelScaleX,
      y: triangle.points[1].y * pixelScaleY,
      z: triangle.points[1].z,
    };
    const p2 = {
      x: triangle.points[2].x * pixelScaleX,
      y: triangle.points[2].y * pixelScaleY,
      z: triangle.points[2].z,
    };
    const area = edge(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y);
    if (Math.abs(area) < 0.0001) {
      continue;
    }

    const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
    const maxX = Math.min(pixelWidth - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
    const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
    const maxY = Math.min(pixelHeight - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));
    const uvPoints = triangle.texturePoints;

    for (let y = minY; y <= maxY; y += 1) {
      const sampleY = y + 0.5;

      for (let x = minX; x <= maxX; x += 1) {
        const sampleX = x + 0.5;
        const w0 = edge(p1.x, p1.y, p2.x, p2.y, sampleX, sampleY);
        const w1 = edge(p2.x, p2.y, p0.x, p0.y, sampleX, sampleY);
        const w2 = edge(p0.x, p0.y, p1.x, p1.y, sampleX, sampleY);

        if (
          (area > 0 && (w0 < 0 || w1 < 0 || w2 < 0)) ||
          (area < 0 && (w0 > 0 || w1 > 0 || w2 > 0))
        ) {
          continue;
        }

        const b0 = w0 / area;
        const b1 = w1 / area;
        const b2 = w2 / area;
        const depth = b0 * p0.z + b1 * p1.z + b2 * p2.z;
        const depthIndex = y * pixelWidth + x;

        if (depth <= depthBuffer[depthIndex]) {
          continue;
        }

        depthBuffer[depthIndex] = depth;
        selectedPixels[depthIndex] = triangle.isHighlighted ? 1 : 0;

        let nextColor = triangle.fillColor;

        if (textureData && uvPoints) {
          const u = b0 * uvPoints[0].u + b1 * uvPoints[1].u + b2 * uvPoints[2].u;
          const v = b0 * uvPoints[0].v + b1 * uvPoints[1].v + b2 * uvPoints[2].v;
          nextColor = sampleTextureBilinear(textureData, u, v);
          nextColor = adjustTextureSampleColor(
            nextColor,
            triangle.textureBrightness,
            triangle.textureSaturation,
          );

          if (triangle.textureTintAlpha > 0) {
            nextColor = blendOver(
              nextColor,
              triangle.textureTintColor,
              triangle.textureTintAlpha,
            );
          }

          if (triangle.shadowAlpha > 0) {
            nextColor = blendOver(nextColor, { r: 24, g: 28, b: 34 }, triangle.shadowAlpha);
          }

          if (triangle.highlightAlpha > 0) {
            nextColor = blendOver(
              nextColor,
              { r: 255, g: 255, b: 255 },
              triangle.highlightAlpha,
            );
          }
        }

        const pixelIndex = depthIndex * 4;
        pixels[pixelIndex] = nextColor.r;
        pixels[pixelIndex + 1] = nextColor.g;
        pixels[pixelIndex + 2] = nextColor.b;
        pixels[pixelIndex + 3] = 255;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  for (let index = 0; index < selectedPixels.length; index += 1) {
    if (selectedPixels[index] === 1) {
      return {
        pixelWidth,
        pixelHeight,
        selectedPixels,
      };
    }
  }

  return null;
}

function drawHighlightMask(
  ctx: CanvasRenderingContext2D,
  highlightMask: HighlightMask,
) {
  const { pixelWidth, pixelHeight, selectedPixels } = highlightMask;
  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = pixelWidth;
  overlayCanvas.height = pixelHeight;
  const overlayContext = overlayCanvas.getContext("2d");
  if (!overlayContext) {
    return;
  }

  const overlayImage = overlayContext.createImageData(pixelWidth, pixelHeight);
  const overlayPixels = overlayImage.data;
  const outlineColor = { r: 255, g: 82, b: 82 };

  const paintPixel = (x: number, y: number, alpha: number) => {
    if (x < 0 || y < 0 || x >= pixelWidth || y >= pixelHeight) {
      return;
    }

    const pixelIndex = (y * pixelWidth + x) * 4;
    if (alpha <= overlayPixels[pixelIndex + 3]) {
      return;
    }

    overlayPixels[pixelIndex] = outlineColor.r;
    overlayPixels[pixelIndex + 1] = outlineColor.g;
    overlayPixels[pixelIndex + 2] = outlineColor.b;
    overlayPixels[pixelIndex + 3] = alpha;
  };

  const hasNeighborGap = (x: number, y: number) => {
    const neighborOffsets = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];

    return neighborOffsets.some(([offsetX, offsetY]) => {
      const nextX = x + offsetX;
      const nextY = y + offsetY;
      if (nextX < 0 || nextY < 0 || nextX >= pixelWidth || nextY >= pixelHeight) {
        return true;
      }

      return selectedPixels[nextY * pixelWidth + nextX] === 0;
    });
  };

  for (let y = 0; y < pixelHeight; y += 1) {
    for (let x = 0; x < pixelWidth; x += 1) {
      if (selectedPixels[y * pixelWidth + x] === 0 || !hasNeighborGap(x, y)) {
        continue;
      }

      for (let offsetY = -3; offsetY <= 3; offsetY += 1) {
        for (let offsetX = -3; offsetX <= 3; offsetX += 1) {
          const distance = Math.hypot(offsetX, offsetY);
          if (distance > 3.2) {
            continue;
          }

          const alpha = distance <= 0.5 ? 255 : distance <= 1.5 ? 220 : 96;
          paintPixel(x + offsetX, y + offsetY, alpha);
        }
      }
    }
  }

  overlayContext.putImageData(overlayImage, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(overlayCanvas, 0, 0);
  ctx.restore();
}

function renderTextureTriangle(
  ctx: CanvasRenderingContext2D,
  triangle: TriangleDraw,
  texture: CanvasImageSource,
) {
  const uvPoints = triangle.texturePoints;
  if (!uvPoints) {
    return;
  }

  const transform = computeAffineTransform(uvPoints, triangle.points);
  if (!transform) {
    return;
  }

  const pattern = ctx.createPattern(texture, "repeat");
  if (!pattern) {
    return;
  }

  const minU = Math.min(uvPoints[0].u, uvPoints[1].u, uvPoints[2].u);
  const minV = Math.min(uvPoints[0].v, uvPoints[1].v, uvPoints[2].v);
  const maxU = Math.max(uvPoints[0].u, uvPoints[1].u, uvPoints[2].u);
  const maxV = Math.max(uvPoints[0].v, uvPoints[1].v, uvPoints[2].v);
  const padding = 256;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
  ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
  ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(
    transform.a,
    transform.b,
    transform.c,
    transform.d,
    transform.e,
    transform.f,
  );
  if (
    Math.abs(triangle.textureBrightness - 1) >= 0.001 ||
    Math.abs(triangle.textureSaturation - 1) >= 0.001
  ) {
    ctx.filter = `saturate(${Math.round(triangle.textureSaturation * 100)}%) brightness(${Math.round(
      triangle.textureBrightness * 100,
    )}%)`;
  }
  ctx.fillStyle = pattern;
  ctx.fillRect(
    minU - padding,
    minV - padding,
    maxU - minU + padding * 2,
    maxV - minV + padding * 2,
  );
  if (triangle.textureTintAlpha > 0) {
    const { r, g, b } = triangle.textureTintColor;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${triangle.textureTintAlpha})`;
    ctx.fillRect(
      minU - padding,
      minV - padding,
      maxU - minU + padding * 2,
      maxV - minV + padding * 2,
    );
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
  ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
  ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
  ctx.closePath();
  ctx.fillStyle = `rgba(24, 28, 34, ${Math.max(0.04, 0.22 - triangle.intensity * 0.14)})`;
  ctx.fill();

  const highlightAlpha = Math.max(0, triangle.intensity - 0.8) * 0.12;
  if (highlightAlpha > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${highlightAlpha})`;
    ctx.fill();
  }

  ctx.restore();
}

export function renderObjMesh(
  ctx: CanvasRenderingContext2D,
  mesh: ParsedObjMesh,
  options: RenderOptions,
) {
  const {
    width,
    height,
    rotationX,
    rotationY,
    zoom,
    panX,
    panY,
    projectionMode = "perspective",
    dimensions,
    showDimensions = true,
    showEnvironment = projectionMode === "perspective",
    backgroundVariant = "studio",
    shadeMode = "lit",
    mode,
    materialPreset,
    partMaterialPresets,
    partMaterialLabelMap,
    partMaterialSourceByIndex,
    partMaterialSourceLabelMap,
    materialTextures,
    partColors,
    partColorLabelMap,
    highlightPartLabels = [],
    surfaceOpacity = 1,
  } = options;

  ctx.clearRect(0, 0, width, height);
  drawBackground(ctx, width, height, backgroundVariant);

  if (mesh.vertices.length === 0 || mesh.faces.length === 0) {
    if (showEnvironment) {
      drawGroundPlane(
        ctx,
        width,
        height,
        rotationX,
        rotationY,
        zoom,
        panX,
        panY,
      );
    }
    return;
  }

  const bounds = getMeshBounds(mesh.vertices);
  const transformedVertices = mesh.vertices.map((vertex) =>
    rotatePoint(vertex, rotationX, rotationY),
  );
  const autoCenterPan = resolveAutoCenterPan(
    transformedVertices,
    width,
    height,
    zoom,
    projectionMode,
  );
  const adjustedPanX = panX + autoCenterPan.panX;
  const adjustedPanY = panY + autoCenterPan.panY;
  const projectedVertices = transformedVertices.map((vertex) =>
    projectPoint(
      vertex,
      width,
      height,
      zoom,
      projectionMode,
      adjustedPanX,
      adjustedPanY,
    ),
  );
  const lightDirection = normalize({ x: 0.35, y: 1, z: 0.6 });
  const palette = partColors.length > 0 ? partColors : defaultPalette;
  const highlightMatcher = buildPartSelectionMatcher(highlightPartLabels);
  const hasHighlights = highlightMatcher !== null;

  const triangles = mesh.faces
    .map((face) => {
      const [faceA, faceB, faceC] = face.indices;
      const aObject = mesh.vertices[faceA];
      const bObject = mesh.vertices[faceB];
      const cObject = mesh.vertices[faceC];
      const a = transformedVertices[faceA];
      const b = transformedVertices[faceB];
      const c = transformedVertices[faceC];
      const normalObject = normalize(
        cross(subtract(bObject, aObject), subtract(cObject, aObject)),
      );
      const normalCamera = normalize(cross(subtract(b, a), subtract(c, a)));
      const resolvedMaterialPreset = resolveFaceMaterialPreset(
        face,
        partMaterialPresets,
        partMaterialLabelMap,
        materialPreset,
      );
      const resolvedMaterialSource = resolveFaceMaterialSource(
        face,
        partMaterialSourceByIndex,
        partMaterialSourceLabelMap,
      );
      const textureRotation = computePartTextureRotation(face.partIndex);

      const dot =
        normalCamera.x * lightDirection.x +
        normalCamera.y * lightDirection.y +
        normalCamera.z * lightDirection.z;
      const intensity = Math.max(0.28, Math.abs(dot));
      const finishBaseColor = getResolvedMaterialBaseColor(
        resolvedMaterialPreset,
        resolvedMaterialSource,
      );
      const textureAdjustments =
        mode === "finish"
          ? getMaterialTextureAdjustments(
              resolvedMaterialPreset,
              resolvedMaterialSource,
            )
          : { brightness: 1, saturation: 1 };
      const baseColor =
        mode === "parts"
          ? resolveFacePartColor(face, palette, partColorLabelMap)
          : finishBaseColor;
      const isHighlighted = highlightMatcher
        ? matchesPartSelection(face, highlightMatcher)
        : false;
      const renderedBaseColor =
        hasHighlights && !isHighlighted
          ? mode === "parts"
            ? blendColor(baseColor, "#dce3ef", 0.38)
            : blendColor(baseColor, "#e5ddd1", 0.24)
          : baseColor;
      const shadedColor =
        shadeMode === "flat"
          ? renderedBaseColor
          : shadeColor(
              renderedBaseColor,
              hasHighlights && !isHighlighted ? intensity * 0.96 : intensity,
            );

      return {
        color: shadedColor,
        depth: (a.y + b.y + c.y) / 3,
        fillColor: parseColorToRgb(shadedColor),
        highlightAlpha: Math.max(0, intensity - 0.8) * 0.12,
        intensity,
        isHighlighted,
        materialPreset: resolvedMaterialPreset,
        normalObject,
        partIndex: face.partIndex,
        points: [
          projectedVertices[faceA],
          projectedVertices[faceB],
          projectedVertices[faceC],
        ] as [ScreenPoint, ScreenPoint, ScreenPoint],
        shadowAlpha: Math.max(0.04, 0.22 - intensity * 0.14),
        textureBrightness: textureAdjustments.brightness,
        textureSaturation: textureAdjustments.saturation,
        textureTintAlpha:
          mode === "finish"
            ? getMaterialTextureTintAlpha(
                resolvedMaterialPreset,
                resolvedMaterialSource,
              )
            : 0,
        textureTintColor: parseColorToRgb(finishBaseColor),
        texturePoints:
          mode === "finish"
            ? [
                computeTriplanarUv(aObject, normalObject, textureRotation),
                computeTriplanarUv(bObject, normalObject, textureRotation),
                computeTriplanarUv(cObject, normalObject, textureRotation),
              ] as [UvPoint, UvPoint, UvPoint]
            : undefined,
        vertices: [aObject, bObject, cObject] as [Vec3, Vec3, Vec3],
      };
    })
    .sort((left, right) => left.depth - right.depth);

  if (showEnvironment) {
    drawGroundPlane(
      ctx,
      width,
      height,
      rotationX,
      rotationY,
      zoom,
      adjustedPanX,
      adjustedPanY,
    );
    drawShadow(
      ctx,
      width,
      height,
      rotationX,
      rotationY,
      zoom,
      adjustedPanX,
      adjustedPanY,
    );
  }

  const usingDepthRasterizer = shouldUseDepthRasterizer(surfaceOpacity);
  let highlightMask: HighlightMask | null = null;

  if (usingDepthRasterizer) {
    highlightMask = rasterizeTriangles(ctx, width, height, triangles, mode, materialTextures);
  } else {
    for (const triangle of triangles) {
      ctx.save();
      ctx.globalAlpha = surfaceOpacity;

      const materialTexture = materialTextures?.[triangle.materialPreset] ?? null;
      if (mode === "finish" && materialTexture) {
        renderTextureTriangle(ctx, triangle, materialTexture);
      } else {
        ctx.beginPath();
        ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
        ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
        ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
        ctx.closePath();
        ctx.fillStyle = triangle.color;
        ctx.fill();
      }
      ctx.restore();
    }
  }

  if (mode === "parts" && !usingDepthRasterizer) {
    for (const triangle of triangles) {
      ctx.strokeStyle =
        hasHighlights && triangle.isHighlighted
          ? "rgba(201, 44, 44, 0.82)"
          : hasHighlights
            ? "rgba(120, 110, 98, 0.1)"
            : "rgba(120, 110, 98, 0.2)";
      ctx.lineWidth = hasHighlights && triangle.isHighlighted ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
      ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
      ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  if (hasHighlights) {
    if (usingDepthRasterizer && highlightMask) {
      drawHighlightMask(ctx, highlightMask);
    } else {
      for (const triangle of triangles) {
        if (!triangle.isHighlighted) {
          continue;
        }

        ctx.save();
        ctx.strokeStyle = "rgba(255, 82, 82, 0.98)";
        ctx.lineWidth = 2.8;
        ctx.shadowColor = "rgba(255, 82, 82, 0.46)";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
        ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
        ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  if (showDimensions) {
    drawDimensionGuides(ctx, bounds, {
      width,
      height,
      rotationX,
      rotationY,
      zoom,
      projectionMode,
      panX: adjustedPanX,
      panY: adjustedPanY,
      dimensions,
    });
  }
}
