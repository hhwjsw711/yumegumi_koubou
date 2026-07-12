function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function encodeSvg(svg) {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function createArtworkDataUrl(title, subtitle, colors) {
  const [primary, secondary, accent] = colors;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${primary}" />
          <stop offset="100%" stop-color="${secondary}" />
        </linearGradient>
      </defs>
      <rect width="1200" height="800" rx="42" fill="url(#bg)" />
      <rect x="72" y="96" width="1056" height="608" rx="34" fill="rgba(255,255,255,0.10)" />
      <g transform="translate(600 402)">
        <rect x="-230" y="-132" width="460" height="60" rx="18" fill="${accent}" opacity="0.94" />
        <rect x="-212" y="-72" width="48" height="260" rx="16" fill="#363c45" />
        <rect x="164" y="-72" width="48" height="260" rx="16" fill="#363c45" />
        <rect x="-120" y="20" width="240" height="38" rx="16" fill="#efd5ae" opacity="0.9" />
      </g>
      <text x="96" y="128" fill="#fff5e7" font-size="34" font-family="Verdana, sans-serif">${title}</text>
      <text x="96" y="170" fill="#fff5e7" font-size="18" font-family="Verdana, sans-serif" opacity="0.82">${subtitle}</text>
    </svg>
  `;
  return encodeSvg(svg);
}

function createThumbDataUrl(label, color) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220">
      <rect width="320" height="220" rx="24" fill="${color}" />
      <rect x="54" y="48" width="212" height="108" rx="18" fill="rgba(255,255,255,0.18)" />
      <text x="160" y="192" text-anchor="middle" fill="#fff7ea" font-size="22" font-family="Verdana, sans-serif">${label}</text>
    </svg>
  `;
  return encodeSvg(svg);
}

function formatDimensions(dimensions) {
  return `${dimensions.width} x ${dimensions.height} x ${dimensions.depth} mm`;
}

function formatMessageTime(value) {
  if (String(value).includes("T") && String(value).length >= 16) {
    return String(value).slice(11, 16);
  }
  return String(value).slice(-5);
}

function formatRoleLabel(role) {
  if (role === "user") return "You";
  if (role === "system") return "System";
  return "yumegumi";
}

function getMessageInitial(role) {
  if (role === "user") return "Y";
  if (role === "system") return "S";
  return "C";
}

function renderSafetyLabel(status) {
  if (status === "safe") return "安全";
  if (status === "warning") return "要確認";
  return "未判定";
}

function renderRunStatusLabel(status) {
  if (status === "success") return "完了";
  if (status === "running") return "実行中";
  if (status === "warning") return "注意";
  if (status === "error") return "失敗";
  if (status === "retrying") return "再試行";
  return "待機";
}

const cubeObjSource = `
# Cube
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
f 1 2 3 4
f 2 6 7 3
f 6 5 8 7
f 5 1 4 8
f 4 3 7 8
f 5 6 2 1
`.trim();

function parseObjMesh(source) {
  const vertices = [];
  const faces = [];

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("v ")) {
      const [, x, y, z] = line.split(/\s+/);
      vertices.push({ x: Number(x), y: Number(y), z: Number(z) });
      continue;
    }

    if (line.startsWith("f ")) {
      const indices = line
        .split(/\s+/)
        .slice(1)
        .map((token) => Number(token.split("/")[0]) - 1)
        .filter((value) => Number.isFinite(value));

      for (let index = 1; index < indices.length - 1; index += 1) {
        faces.push([indices[0], indices[index], indices[index + 1]]);
      }
    }
  }

  if (vertices.length === 0) {
    return { vertices, faces };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  vertices.forEach((vertex) => {
    minX = Math.min(minX, vertex.x);
    minY = Math.min(minY, vertex.y);
    minZ = Math.min(minZ, vertex.z);
    maxX = Math.max(maxX, vertex.x);
    maxY = Math.max(maxY, vertex.y);
    maxZ = Math.max(maxZ, vertex.z);
  });

  const center = {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    z: (minZ + maxZ) / 2,
  };
  const maxSpan = Math.max(maxX - minX, maxY - minY, maxZ - minZ) || 1;
  const scale = 1.8 / maxSpan;

  return {
    faces,
    vertices: vertices.map((vertex) => ({
      x: (vertex.x - center.x) * scale,
      y: (vertex.y - center.y) * scale,
      z: (vertex.z - center.z) * scale,
    })),
  };
}

function rotatePoint(point, rotationX, rotationY) {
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
    x: rotatedX.x * cosY + rotatedX.z * sinY,
    y: rotatedX.y,
    z: -rotatedX.x * sinY + rotatedX.z * cosY,
  };
}

function subtract(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(vector) {
  const length = Math.hypot(vector.x, vector.y, vector.z) || 1;
  return {
    x: vector.x / length,
    y: vector.y / length,
    z: vector.z / length,
  };
}

const cameraDistance = 4.2;
const nearClipPadding = 0.35;
const maxVisibleZ = cameraDistance - nearClipPadding;
const initialViewerRotationX = 0;
const initialViewerRotationY = 0.34;

function isInsideNearPlane(point) {
  return point.z <= maxVisibleZ;
}

function intersectNearPlane(start, end) {
  const deltaZ = end.z - start.z || 0.00001;
  const t = (maxVisibleZ - start.z) / deltaZ;
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
    z: maxVisibleZ,
  };
}

function clipSegmentToNearPlane(start, end) {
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

function clipPolygonToNearPlane(points) {
  if (points.length === 0) {
    return [];
  }

  const clipped = [];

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

function getMeshBounds(vertices) {
  return vertices.reduce(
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

function projectPoint(point, width, height, zoom, panX = 0, panY = 0) {
  const perspective =
    (Math.min(width, height) * 0.72 * zoom) /
    Math.max(nearClipPadding, cameraDistance - point.z);
  return {
    x: width / 2 + panX + point.x * perspective,
    y: height / 2 + panY - point.y * perspective,
    z: point.z,
  };
}

function drawLineSegment(ctx, start, end, color, lineWidth) {
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawArrowCap(ctx, from, to, color) {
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

function drawDimensionLine(ctx, start, end, label, color) {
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

function drawDimensionGuidesEnhanced(ctx, bounds, width, height, rotationX, rotationY, zoom, panX, panY, dimensions) {
  const color = "#5f8cff";
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const spanZ = bounds.maxZ - bounds.minZ;
  const offsetX = Math.max(spanX * 0.18, 0.16);
  const offsetY = Math.max(spanY * 0.2, 0.16);
  const offsetZ = Math.max(spanZ * 0.16, 0.14);
  const frontZ = bounds.maxZ + offsetZ;
  const rightX = bounds.maxX + offsetX;
  const bottomY = bounds.minY - offsetY;

  const projectGuidePoint = (point) =>
    projectPoint(rotatePoint(point, rotationX, rotationY), width, height, zoom, panX, panY);

  const widthEdgeA = projectGuidePoint({ x: bounds.minX, y: bounds.minY, z: frontZ });
  const widthEdgeB = projectGuidePoint({ x: bounds.maxX, y: bounds.minY, z: frontZ });
  const widthDimA = projectGuidePoint({ x: bounds.minX, y: bottomY, z: frontZ });
  const widthDimB = projectGuidePoint({ x: bounds.maxX, y: bottomY, z: frontZ });

  const heightEdgeA = projectGuidePoint({ x: rightX, y: bounds.minY, z: frontZ });
  const heightEdgeB = projectGuidePoint({ x: rightX, y: bounds.maxY, z: frontZ });
  const heightRefA = projectGuidePoint({ x: bounds.maxX, y: bounds.minY, z: frontZ });
  const heightRefB = projectGuidePoint({ x: bounds.maxX, y: bounds.maxY, z: frontZ });

  const depthRefA = projectGuidePoint({ x: rightX, y: bottomY, z: bounds.maxZ });
  const depthRefB = projectGuidePoint({ x: rightX, y: bottomY, z: bounds.minZ });
  const depthEdgeA = projectGuidePoint({ x: bounds.maxX, y: bottomY, z: bounds.maxZ });
  const depthEdgeB = projectGuidePoint({ x: bounds.maxX, y: bottomY, z: bounds.minZ });

  drawLineSegment(ctx, widthEdgeA, widthDimA, color, 1);
  drawLineSegment(ctx, widthEdgeB, widthDimB, color, 1);
  drawDimensionLine(ctx, widthDimA, widthDimB, `X ${dimensions.width} mm`, color);

  drawLineSegment(ctx, heightRefA, heightEdgeA, color, 1);
  drawLineSegment(ctx, heightRefB, heightEdgeB, color, 1);
  drawDimensionLine(ctx, heightEdgeA, heightEdgeB, `Y ${dimensions.height} mm`, color);

  drawLineSegment(ctx, depthEdgeA, depthRefA, color, 1);
  drawLineSegment(ctx, depthEdgeB, depthRefB, color, 1);
  drawDimensionLine(ctx, depthRefA, depthRefB, `Z ${dimensions.depth} mm`, color);
}

function hexToRgb(hex) {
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

function shadeColor(color, intensity) {
  const { r, g, b } = hexToRgb(color);
  const blend = Math.max(0.2, Math.min(1.05, intensity));
  const highlight = 28;
  return `rgb(${Math.round(r * blend + highlight)}, ${Math.round(g * blend + highlight)}, ${Math.round(
    b * blend + highlight,
  )})`;
}

function getMaterialBaseColor(preset) {
  if (preset === "ウォルナット") return "#8b6039";
  if (preset === "ブラックスチール") return "#5c6675";
  if (preset === "マットホワイト") return "#d9d4cc";
  return "#c9935b";
}

function renderObjMesh(ctx, mesh, width, height, rotationX, rotationY, zoom, mode, preset, palette) {
  const transformedVertices = mesh.vertices.map((vertex) =>
    rotatePoint(vertex, rotationX, rotationY),
  );
  const projectedVertices = transformedVertices.map((vertex) =>
    projectPoint(vertex, width, height, zoom),
  );
  const lightDirection = normalize({ x: 0.35, y: -0.4, z: 1 });

  const triangles = mesh.faces
    .map((face, faceIndex) => {
      const a = transformedVertices[face[0]];
      const b = transformedVertices[face[1]];
      const c = transformedVertices[face[2]];
      const normal = normalize(cross(subtract(b, a), subtract(c, a)));
      if (normal.z <= 0) return null;

      const dot =
        normal.x * lightDirection.x +
        normal.y * lightDirection.y +
        normal.z * lightDirection.z;
      const intensity = Math.max(0.28, dot);
      const baseColor =
        mode === "parts"
          ? palette[Math.floor(faceIndex / 2) % palette.length]
          : getMaterialBaseColor(preset);

      return {
        color: shadeColor(baseColor, intensity),
        depth: (a.z + b.z + c.z) / 3,
        points: [
          projectedVertices[face[0]],
          projectedVertices[face[1]],
          projectedVertices[face[2]],
        ],
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.depth - right.depth);

  ctx.clearRect(0, 0, width, height);

  triangles.forEach((triangle) => {
    ctx.beginPath();
    ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
    ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
    ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
    ctx.closePath();
    ctx.fillStyle = triangle.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.stroke();
  });
}

const staticCubeMesh = parseObjMesh(cubeObjSource);
let currentStaticViewerDraw = null;
let staticViewerResizeBound = false;
let staticWoodTexture = null;

const woodTextureImage = new Image();
woodTextureImage.onload = () => {
  staticWoodTexture = woodTextureImage;
  if (typeof currentStaticViewerDraw === "function") {
    currentStaticViewerDraw();
  }
};
woodTextureImage.src = "./public/textures/oak-grain.png";

function drawBackgroundEnhanced(ctx, width, height) {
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

function drawGroundPlaneEnhanced(ctx, width, height, rotationX, rotationY, zoom, panX, panY) {
  const planeY = -1.18;
  const extent = 4.2;
  const rotatedCorners = [
    { x: -extent, y: planeY, z: -extent },
    { x: extent, y: planeY, z: -extent },
    { x: extent, y: planeY, z: extent },
    { x: -extent, y: planeY, z: extent },
  ].map((point) => rotatePoint(point, rotationX, rotationY));
  const clippedCorners = clipPolygonToNearPlane(rotatedCorners);

  if (clippedCorners.length >= 3) {
    const projectedCorners = clippedCorners.map((point) =>
      projectPoint(point, width, height, zoom, panX, panY),
    );

    ctx.beginPath();
    ctx.moveTo(projectedCorners[0].x, projectedCorners[0].y);
    projectedCorners.slice(1).forEach((corner) => ctx.lineTo(corner.x, corner.y));
    ctx.closePath();
    ctx.fillStyle = "rgba(243, 240, 233, 0.96)";
    ctx.fill();
  }

  for (let index = -8; index <= 8; index += 1) {
    const major = index === 0 || index % 4 === 0;
    const stroke = major ? "rgba(166, 160, 151, 0.38)" : "rgba(188, 183, 175, 0.22)";

    const lineA = clipSegmentToNearPlane(
      rotatePoint({ x: index * 0.5, y: planeY, z: -extent }, rotationX, rotationY),
      rotatePoint({ x: index * 0.5, y: planeY, z: extent }, rotationX, rotationY),
    );

    const lineB = clipSegmentToNearPlane(
      rotatePoint({ x: -extent, y: planeY, z: index * 0.5 }, rotationX, rotationY),
      rotatePoint({ x: extent, y: planeY, z: index * 0.5 }, rotationX, rotationY),
    );

    if (!lineA && !lineB) {
      continue;
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = major ? 1.35 : 1;

    if (lineA) {
      const projectedLineA = lineA.map((point) =>
        projectPoint(point, width, height, zoom, panX, panY),
      );
      ctx.beginPath();
      ctx.moveTo(projectedLineA[0].x, projectedLineA[0].y);
      ctx.lineTo(projectedLineA[1].x, projectedLineA[1].y);
      ctx.stroke();
    }

    if (lineB) {
      const projectedLineB = lineB.map((point) =>
        projectPoint(point, width, height, zoom, panX, panY),
      );
      ctx.beginPath();
      ctx.moveTo(projectedLineB[0].x, projectedLineB[0].y);
      ctx.lineTo(projectedLineB[1].x, projectedLineB[1].y);
      ctx.stroke();
    }
  }
}

function drawShadowEnhanced(ctx, width, height, rotationX, rotationY, zoom, panX, panY) {
  const rotatedShadowPoints = [
    { x: -1.05, y: -1.17, z: -0.9 },
    { x: 1.05, y: -1.17, z: -0.9 },
    { x: 1.05, y: -1.17, z: 0.9 },
    { x: -1.05, y: -1.17, z: 0.9 },
  ].map((point) => rotatePoint(point, rotationX, rotationY));
  const clippedShadowPoints = clipPolygonToNearPlane(rotatedShadowPoints);

  if (clippedShadowPoints.length < 3) {
    return;
  }

  const projectedShadowPoints = clippedShadowPoints.map((point) =>
    projectPoint(point, width, height, zoom, panX, panY),
  );

  ctx.beginPath();
  ctx.moveTo(projectedShadowPoints[0].x, projectedShadowPoints[0].y);
  projectedShadowPoints.slice(1).forEach((point) => ctx.lineTo(point.x, point.y));
  ctx.closePath();
  ctx.fillStyle = "rgba(60, 54, 45, 0.12)";
  ctx.fill();
}

function computeTriplanarUvEnhanced(vertex, normalObject) {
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
  const textureScale = 220;
  const projectionX = { u: vertex.z * textureScale, v: vertex.y * textureScale };
  const projectionY = { u: vertex.x * textureScale, v: vertex.z * textureScale };
  const projectionZ = { u: vertex.x * textureScale, v: vertex.y * textureScale };

  return {
    u: projectionX.u * blend.x + projectionY.u * blend.y + projectionZ.u * blend.z,
    v: projectionX.v * blend.x + projectionY.v * blend.y + projectionZ.v * blend.z,
  };
}

function computeAffineTransformEnhanced(uvPoints, screenPoints) {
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
    (p1.x * (uv2.v - uv3.v) + p2.x * (uv3.v - uv1.v) + p3.x * (uv1.v - uv2.v)) /
    denominator;
  const b =
    (p1.y * (uv2.v - uv3.v) + p2.y * (uv3.v - uv1.v) + p3.y * (uv1.v - uv2.v)) /
    denominator;
  const c =
    (p1.x * (uv3.u - uv2.u) + p2.x * (uv1.u - uv3.u) + p3.x * (uv2.u - uv1.u)) /
    denominator;
  const d =
    (p1.y * (uv3.u - uv2.u) + p2.y * (uv1.u - uv3.u) + p3.y * (uv2.u - uv1.u)) /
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

function renderTextureTriangleEnhanced(ctx, triangle, texture) {
  const uvPoints = triangle.vertices.map((vertex) =>
    computeTriplanarUvEnhanced(vertex, triangle.normalObject),
  );
  const transform = computeAffineTransformEnhanced(uvPoints, triangle.points);
  if (!transform) {
    return;
  }

  const pattern = ctx.createPattern(texture, "repeat");
  if (!pattern) {
    return;
  }

  const minU = Math.min(...uvPoints.map((point) => point.u));
  const minV = Math.min(...uvPoints.map((point) => point.v));
  const maxU = Math.max(...uvPoints.map((point) => point.u));
  const maxV = Math.max(...uvPoints.map((point) => point.v));
  const padding = 256;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
  ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
  ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
  ctx.fillStyle = pattern;
  ctx.fillRect(minU - padding, minV - padding, maxU - minU + padding * 2, maxV - minV + padding * 2);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
  ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
  ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
  ctx.closePath();
  ctx.fillStyle = `rgba(120, 92, 58, ${Math.max(0.1, 0.28 - triangle.intensity * 0.18)})`;
  ctx.fill();
  ctx.restore();
}

function renderObjMeshEnhanced(ctx, mesh, width, height, rotationX, rotationY, zoom, mode, preset, palette, texture, panX, panY, dimensions, showDimensions = true) {
  const bounds = getMeshBounds(mesh.vertices);
  const transformedVertices = mesh.vertices.map((vertex) =>
    rotatePoint(vertex, rotationX, rotationY),
  );
  const projectedVertices = transformedVertices.map((vertex) =>
    projectPoint(vertex, width, height, zoom, panX, panY),
  );
  const lightDirection = normalize({ x: 0.35, y: -0.4, z: 1 });

  const triangles = mesh.faces
    .map((face, faceIndex) => {
      const aObject = mesh.vertices[face[0]];
      const bObject = mesh.vertices[face[1]];
      const cObject = mesh.vertices[face[2]];
      const a = transformedVertices[face[0]];
      const b = transformedVertices[face[1]];
      const c = transformedVertices[face[2]];
      const normalObject = normalize(cross(subtract(bObject, aObject), subtract(cObject, aObject)));
      const normalCamera = normalize(cross(subtract(b, a), subtract(c, a)));
      if (normalCamera.z <= 0) return null;

      const dot =
        normalCamera.x * lightDirection.x +
        normalCamera.y * lightDirection.y +
        normalCamera.z * lightDirection.z;
      const intensity = Math.max(0.28, dot);
      const baseColor =
        mode === "parts"
          ? palette[Math.floor(faceIndex / 2) % palette.length]
          : getMaterialBaseColor(preset);

      return {
        color: shadeColor(baseColor, intensity),
        depth: (a.z + b.z + c.z) / 3,
        intensity,
        normalObject,
        points: [
          projectedVertices[face[0]],
          projectedVertices[face[1]],
          projectedVertices[face[2]],
        ],
        vertices: [aObject, bObject, cObject],
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.depth - right.depth);

  ctx.clearRect(0, 0, width, height);
  drawBackgroundEnhanced(ctx, width, height);
  drawGroundPlaneEnhanced(ctx, width, height, rotationX, rotationY, zoom, panX, panY);
  drawShadowEnhanced(ctx, width, height, rotationX, rotationY, zoom, panX, panY);

  triangles.forEach((triangle) => {
    if (mode === "finish" && texture) {
      renderTextureTriangleEnhanced(ctx, triangle, texture);
    } else {
      ctx.beginPath();
      ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
      ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
      ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
      ctx.closePath();
      ctx.fillStyle = triangle.color;
      ctx.fill();
    }

    ctx.strokeStyle = "rgba(120, 110, 98, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
    ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
    ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
    ctx.closePath();
    ctx.stroke();
  });

  if (showDimensions) {
    drawDimensionGuidesEnhanced(
      ctx,
      bounds,
      width,
      height,
      rotationX,
      rotationY,
      zoom,
      panX,
      panY,
      dimensions,
    );
  }
}

const materialPresets = ["オーク", "ウォルナット", "ブラックスチール", "マットホワイト"];
const viewerPositions = [
  { top: "18%", left: "12%", width: "58%", height: "18%", rotate: "-7deg" },
  { top: "36%", left: "12%", width: "13%", height: "42%", rotate: "2deg" },
  { top: "36%", left: "75%", width: "13%", height: "42%", rotate: "-2deg" },
  { top: "54%", left: "28%", width: "44%", height: "10%", rotate: "0deg" },
  { top: "28%", left: "30%", width: "40%", height: "8%", rotate: "0deg" },
];

const image1 = createArtworkDataUrl("案 01", "木天板と細身フレームのラック", ["#4d5f6f", "#222830", "#d49a59"]);
const image2 = createArtworkDataUrl("案 02", "中央棚を強めたワークシェルフ", ["#5d4e40", "#232224", "#d59e5d"]);
const image3 = createArtworkDataUrl("案 03", "画像修正ベースの軽量モデル", ["#3d5959", "#162226", "#d2b17d"]);

const model = {
  modelId: "model-2",
  versionNumber: 2,
  title: "収納ラック案 B",
  objUrl: "cube.obj",
  safetyStatus: "warning",
  summaryParams: { width: 1100, height: 470, depth: 420, concept: "中央棚を強めた構成" },
  parts: [
    {
      partId: "model-2-top",
      name: "天板",
      role: "上面の主要パーツ",
      materialType: "ウォルナット突板",
      colorCode: "#b6804b",
      dimensions: { width: 1100, height: 30, depth: 420 },
      notes: "木口方向を側面に揃えると見えが安定します。",
    },
    {
      partId: "model-2-left",
      name: "左フレーム",
      role: "左側支持フレーム",
      materialType: "ブラックスチール",
      colorCode: "#384656",
      dimensions: { width: 50, height: 700, depth: 50 },
      notes: "アジャスター分の高さを見込んで初期寸法を決めます。",
    },
    {
      partId: "model-2-right",
      name: "右フレーム",
      role: "右側支持フレーム",
      materialType: "ブラックスチール",
      colorCode: "#384656",
      dimensions: { width: 50, height: 700, depth: 50 },
      notes: "左フレームと同一治具で穴位置を揃えます。",
    },
    {
      partId: "model-2-center",
      name: "中央棚",
      role: "剛性を受ける補助棚",
      materialType: "オーク集成材",
      colorCode: "#ceb08a",
      dimensions: { width: 860, height: 24, depth: 300 },
      notes: "背面ブレースと 30mm 以上離して固定します。",
    },
    {
      partId: "model-2-back",
      name: "背面ブレース",
      role: "ねじれ抑制用パーツ",
      materialType: "スチールフラットバー",
      colorCode: "#8390a1",
      dimensions: { width: 980, height: 18, depth: 6 },
      notes: "中央棚とのクリアランスが不足しないか確認します。",
    },
  ],
};

const assembly = {
  purchaseItems: [
    {
      id: "item-1",
      name: "ウォルナット突板 30mm",
      shopName: "カインズ",
      productUrl: "https://www.cainz.com/",
      quantity: 1,
      imageUrl: createThumbDataUrl("天板", "#9c7755"),
      usage: "天板",
    },
    {
      id: "item-2",
      name: "ブラックスチールフレーム材",
      shopName: "カインズ",
      productUrl: "https://www.cainz.com/",
      quantity: 2,
      imageUrl: createThumbDataUrl("フレーム", "#364656"),
      usage: "左右フレーム",
    },
    {
      id: "item-3",
      name: "フラットバー 18mm",
      shopName: "カインズ",
      productUrl: "https://www.cainz.com/",
      quantity: 1,
      imageUrl: createThumbDataUrl("ブレース", "#7d8898"),
      usage: "背面ブレース",
    },
  ],
  steps: [
    {
      stepNumber: 1,
      title: "木部を加工して基準穴を決める",
      description: "天板と中央棚を先に加工して、フレーム固定位置の基準を作ります。",
      involvedParts: ["model-2-top", "model-2-center"],
      cautionNotes: "天板と中央棚の面方向を揃えてから穴位置を決めます。",
    },
    {
      stepNumber: 2,
      title: "左右フレームを立てて仮固定する",
      description: "左右フレームを先に立て、中央棚との納まりを見ながら固定位置を調整します。",
      involvedParts: ["model-2-left", "model-2-right", "model-2-center"],
      cautionNotes: "左右の高さ差と、中央棚の水平を同時に見ます。",
    },
    {
      stepNumber: 3,
      title: "背面ブレースを追加して剛性確認する",
      description: "最後に背面ブレースを付け、ねじれと横揺れを確認します。",
      involvedParts: ["model-2-back", "model-2-left", "model-2-right"],
      cautionNotes: "中央棚とのクリアランスを残したまま固定します。",
    },
  ],
};

const partBuildByPartId = Object.fromEntries(
  model.parts.map((part) => [
    part.partId,
    {
      title: `${part.name} の作成手順`,
      overview: `${part.role} として使う部品です。寸法確認から仮組みまでをこの場で確認できます。`,
      materials: [part.materialType, "固定用ビス", "面取り用サンドペーパー"],
      tools: ["スケール", "ドリルドライバー", "クランプ", "サンダー"],
      steps: [
        {
          title: "寸法を確認する",
          description: `${formatDimensions(part.dimensions)} を基準に切り出し寸法を確認します。`,
        },
        {
          title: "仮組みして干渉を見る",
          description: "周辺部品とのあたりを見ながら仮固定し、ズレがあればここで修正します。",
        },
        {
          title: "本固定して仕上げる",
          description: "位置が固まったら固定し、面取りと塗装前の下地を整えます。",
        },
      ],
      notes: [
        part.notes,
        "仕上げ表示は Tri-Planar を想定した質感確認用です。UV なしの仮表示として扱います。",
      ],
    },
  ]),
);

function createRunHistory(finalSummary) {
  return [
    {
      id: "run-1",
      label: "入力整理",
      agent: "会話エージェント",
      status: "success",
      startedAt: "13:10",
      endedAt: "13:11",
      summary: "テキストと画像の条件を整理",
      detail: "サイズ・用途・仕上げ条件を抽出",
    },
    {
      id: "run-2",
      label: "モデルイメージ生成",
      agent: "画像エージェント",
      status: "success",
      startedAt: "13:11",
      endedAt: "13:13",
      summary: "正面イメージを 1 案に集約",
      detail: "過去生成案も履歴として保持",
    },
    {
      id: "run-3",
      label: "3Dモデル確認",
      agent: "3Dエージェント",
      status: "success",
      startedAt: "13:13",
      endedAt: "13:15",
      summary: "OBJ 全体形状と寸法を更新",
      detail: "仕上げ表示と寸法表示の確認を反映",
    },
    {
      id: "run-4",
      label: "組み立て手順整理",
      agent: "手順エージェント",
      status: "running",
      startedAt: "13:15",
      endedAt: "",
      summary: finalSummary,
      detail: "購入部品一覧と工程の並び順を整理中",
    },
  ];
}

function formatRunTime(run) {
  return `${run.startedAt}${run.endedAt ? ` - ${run.endedAt}` : ""}`;
}

const initialRunHistory = createRunHistory("部品別手順を再構成中");

const state = {
  session: {
    title: "DIY アシストワークスペース",
    saveState: "自動保存済み",
    safetyStatus: model.safetyStatus,
  },
  currentRun: initialRunHistory[initialRunHistory.length - 1],
  runHistory: initialRunHistory,
  messages: [
    {
      id: "msg-1",
      role: "assistant",
      createdAt: "13:02",
      content: "モデルイメージの方向性とサイズ感を送ってください。画像のドラッグ & ドロップにも対応しています。",
    },
    {
      id: "msg-2",
      role: "user",
      createdAt: "13:03",
      content: "木天板で、中央棚を少し強めた構成にしたいです。",
    },
    {
      id: "msg-3",
      role: "assistant",
      createdAt: "13:05",
      content: "2 案生成しました。案 02 をベースに 3D モデル化を進めています。",
    },
  ],
  imageCandidates: [
    { id: "img-1", imageUrl: image1, promptSummary: "木天板と細身フレームの初期案", createdAt: "13:04" },
    { id: "img-2", imageUrl: image2, promptSummary: "中央棚を強めた案", createdAt: "13:05" },
    { id: "img-3", imageUrl: image3, promptSummary: "入力画像を補正した派生案", createdAt: "13:06" },
  ],
  selectedImageId: "img-2",
  selectedPartId: "model-2-top",
  selectedAssemblyStep: 1,
  mainViewerState: {
    mode: "finish",
    rotationX: initialViewerRotationX,
    rotationY: initialViewerRotationY,
    zoom: 1,
    panX: 0,
    panY: 0,
    showDimensions: true,
  },
  viewerMode: "finish",
  viewerRotationX: initialViewerRotationX,
  viewerRotationY: initialViewerRotationY,
  viewerZoom: 1,
  viewerPanX: 0,
  viewerPanY: 0,
  selectedMaterialPreset: "オーク",
  showDimensions: true,
  isRunTimelineOpen: false,
  isExportingPdf: false,
  workspaceTab: "image",
  composerText: "",
  uploadNames: [],
  dragActive: false,
  counters: {
    image: 4,
    message: 4,
  },
};

function getSelectedPart() {
  return model.parts.find((part) => part.partId === state.selectedPartId) ?? model.parts[0];
}

function getSelectedStep() {
  return (
    assembly.steps.find((step) => step.stepNumber === state.selectedAssemblyStep) ??
    assembly.steps[0]
  );
}

function renderHeader() {
  return `
    <header class="app-header panel">
      <div class="app-header-left">
        <div class="brand-mark">CM</div>
        <div>
          <div class="brand-kicker">yumegumi Agent</div>
          <h1 class="brand-title">${escapeHtml(state.session.title)}</h1>
        </div>
      </div>
      <div class="app-header-center">
        <div class="meta-chip">
          <span class="meta-chip-label">現在モデル</span>
          <strong>${escapeHtml(model.title)}</strong>
        </div>
        <div class="meta-chip ${state.session.safetyStatus === "warning" ? "meta-chip-warning" : "meta-chip-safe"}">
          <span class="meta-chip-label">安全メモ</span>
          <strong>${escapeHtml(renderSafetyLabel(state.session.safetyStatus))}</strong>
        </div>
        <div class="meta-chip">
          <span class="meta-chip-label">保存状態</span>
          <strong>${escapeHtml(state.session.saveState)}</strong>
        </div>
      </div>
      <div class="app-header-actions">
        <button type="button" class="button button-secondary">共有用 URL を発行</button>
        <button type="button" class="button button-primary">最新ドラフトを保存</button>
      </div>
    </header>
  `;
}

renderConversationPanel = function (embedded = false) {
  return `
    <section class="${embedded ? "chat-thread-card chat-thread-card-embedded" : "panel section-card chat-thread-card"}">
      ${
        embedded
          ? `
            <header class="section-header">
              <div>
                <h2 class="section-title">yumegumi Chat</h2>
                <p class="section-subtitle">LINE ライクな会話画面でテキスト指示と画像入力を進めます</p>
              </div>
              <div class="chat-thread-badge chat-thread-badge-line">
                <span class="chat-thread-badge-dot"></span>
                Online
              </div>
            </header>
          `
          : `
            <header class="section-header">
              <div>
                <h2 class="section-title">yumegumi Chat</h2>
                <p class="section-subtitle">LINE ライクな会話画面でテキスト指示と画像入力を進めます</p>
              </div>
              <div class="chat-thread-badge chat-thread-badge-line">
                <span class="chat-thread-badge-dot"></span>
                Online
              </div>
            </header>
          `
      }
      <div class="chat-line-roombar">
        <div class="chat-line-roombar-profile">
          <div class="chat-line-roombar-avatar">C</div>
          <div>
            <strong>yumegumi Agent</strong>
            <span>DIY image / 3D / assembly assistant</span>
          </div>
        </div>
        <div class="chat-line-roombar-meta">
          <span>${state.messages.length} messages</span>
          <span>Text + Image</span>
        </div>
      </div>
      <div class="message-list chat-message-list chat-line-window">
        ${state.messages
          .map((message) => {
            const isUser = message.role === "user";
            const roleLabel = formatRoleLabel(message.role);
            const initial = getMessageInitial(message.role);
            return `
              <article class="chat-message-row chat-message-row-${message.role}">
                ${
                  isUser
                    ? ""
                    : `<div class="chat-avatar chat-avatar-${message.role}">${initial}</div>`
                }
                <div class="chat-message-stack">
                  ${
                    isUser
                      ? ""
                      : `<div class="chat-message-author">${escapeHtml(roleLabel)}</div>`
                  }
                  <div class="message-bubble message-bubble-${message.role} chat-message-bubble">
                    <p>${escapeHtml(message.content)}</p>
                  </div>
                  <div class="message-meta chat-message-meta chat-message-meta-${message.role}">
                    <time>${escapeHtml(formatMessageTime(message.createdAt))}</time>
                  </div>
                </div>
                ${
                  isUser
                    ? `<div class="chat-avatar chat-avatar-${message.role}">${initial}</div>`
                    : ""
                }
              </article>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
};

renderComposer = function (embedded = false) {
  return `
    <section class="${embedded ? "chat-composer-card chat-composer-card-embedded" : "panel section-card chat-composer-card"}">
      ${
        embedded
          ? `
            <div class="chat-composer-inline-head">
              <div>
                <strong>Message</strong>
                <span>画像は入力欄へそのままドラッグ & ドロップできます</span>
              </div>
            </div>
          `
          : `
            <header class="section-header">
              <div>
                <h2 class="section-title">Message</h2>
                <p class="section-subtitle">テキストと画像を同じ入力欄から送ります</p>
              </div>
              <button type="button" class="button button-primary chat-send-button" id="send-prompt-button">Send</button>
            </header>
          `
      }
      <div class="chat-input-surface ${state.dragActive ? "chat-input-surface-active" : ""}" id="prompt-input-surface">
        <textarea
          id="prompt-textarea"
          class="prompt-textarea chat-prompt-textarea"
          rows="3"
          placeholder="メッセージを入力... 画像はこの欄に D&D できます。例: 天板は木目を残したまま、中央棚を少し上げてください。"
        >${escapeHtml(state.composerText)}</textarea>
        <div class="chat-input-surface-meta">
          <span class="helper-text">画像は入力欄に D&D、または右のボタンから追加</span>
          <div class="toolbar-inline">
            <input id="image-file-input" type="file" accept="image/*" multiple hidden />
            <button type="button" class="button button-ghost" id="select-image-button">画像を選択</button>
          </div>
        </div>
      </div>
      ${
        state.uploadNames.length > 0
          ? `<div class="file-pill-row">${state.uploadNames.map((name) => `<span class="file-pill">${escapeHtml(name)}</span>`).join("")}</div>`
          : ""
      }
      <div class="composer-actions chat-composer-footer">
        <span class="helper-text">テキストだけでも送れます。画像を追加した場合はそのまま補正案の生成に使います。</span>
        ${
          embedded
            ? `<button type="button" class="button button-primary chat-send-button" id="send-prompt-button">Send</button>`
            : ""
        }
      </div>
    </section>
  `;
}

function renderImageAssist() {
  const selectedImage =
    state.imageCandidates.find((candidate) => candidate.id === state.selectedImageId) ??
    state.imageCandidates[0] ??
    null;
  const historyImages = state.imageCandidates.filter((candidate) => candidate.id !== selectedImage?.id);

  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">モデルイメージ作成</h2>
          <p class="section-subtitle">現在案を大きく表示し、右側の縦履歴から過去案を選択できます</p>
        </div>
      </header>
      ${
        selectedImage
          ? `
            <div class="image-assist-layout">
              <article class="image-selected-card image-selected-card-hero">
                <img src="${selectedImage.imageUrl}" alt="${escapeHtml(selectedImage.promptSummary)}" />
                <div class="image-selected-meta">
                  <strong>${escapeHtml(selectedImage.promptSummary)}</strong>
                  <p class="helper-text">${escapeHtml(selectedImage.createdAt)} に生成</p>
                </div>
              </article>
              <aside class="image-history-rail">
                <div class="image-history-rail-header">
                  <strong>履歴</strong>
                  <span>${state.imageCandidates.length} items</span>
                </div>
                <div class="image-history-rail-list">
                  <button type="button" class="image-rail-item image-rail-item-current" data-select-image="${selectedImage.id}">
                    <img src="${selectedImage.imageUrl}" alt="${escapeHtml(selectedImage.promptSummary)}" />
                    <div class="image-rail-copy">
                      <strong>現在案</strong>
                      <span>${escapeHtml(selectedImage.createdAt)}</span>
                    </div>
                  </button>
                  ${historyImages
                    .map(
                      (image) => `
                        <button type="button" class="image-rail-item" data-select-image="${image.id}">
                          <img src="${image.imageUrl}" alt="${escapeHtml(image.promptSummary)}" />
                          <div class="image-rail-copy">
                            <strong>${escapeHtml(image.promptSummary)}</strong>
                            <span>${escapeHtml(image.createdAt)}</span>
                          </div>
                        </button>
                      `,
                    )
                    .join("")}
                </div>
              </aside>
            </div>
          `
          : `<div class="empty-state"><strong>画像がありません</strong><p>左のチャットから指示を送ると候補がここに出ます。</p></div>`
      }
    </section>
  `;
}

function renderStatusStrip() {
  return `
    <section class="model-status-strip">
      <div class="model-status-main">
        <span class="status-pill status-pill-${state.currentRun.status}">${escapeHtml(renderRunStatusLabel(state.currentRun.status))}</span>
        <div>
          <strong>${escapeHtml(state.currentRun.label)}</strong>
          <p>${escapeHtml(state.currentRun.summary)}</p>
        </div>
      </div>
      <div class="model-status-meta">
        <span>${escapeHtml(state.currentRun.agent)}</span>
        <span>${escapeHtml(state.currentRun.startedAt)}${state.currentRun.endedAt ? ` - ${escapeHtml(state.currentRun.endedAt)}` : ""}</span>
      </div>
    </section>
  `;
}

function renderViewerControls() {
  return `
    <div class="obj-viewer-controls">
      <button
        type="button"
        class="obj-viewer-toggle-button ${state.viewerMode === "finish" ? "obj-viewer-toggle-button-active" : ""}"
        data-toggle-finish="true"
      >
        ${state.viewerMode === "finish" ? "Finish: ON" : "Finish: OFF"}
      </button>
      <button
        type="button"
        class="obj-viewer-toggle-button ${state.showDimensions ? "obj-viewer-toggle-button-active" : ""}"
        data-toggle-dimensions="true"
      >
        ${state.showDimensions ? "Dimensions: ON" : "Dimensions: OFF"}
      </button>
    </div>
  `;
}

function renderModelViewer() {
  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">3D モデル確認</h2>
          <p class="section-subtitle">OBJ を読み込んで、まずは Cube ベースの表示を行います</p>
        </div>
        <div class="toolbar-inline">
          <button type="button" class="button button-small ${state.viewerMode === "parts" ? "button-secondary" : "button-ghost"}" data-viewer-mode="parts">部品色分け</button>
          <button type="button" class="button button-small ${state.viewerMode === "finish" ? "button-secondary" : "button-ghost"}" data-viewer-mode="finish">仕上げ表示</button>
        </div>
      </header>
      <div class="viewer-toolbar">
        <div class="viewer-hint">
          <strong>Interactive OBJ Preview</strong>
          <span>正面寄り初期視点 / ドラッグで回転、Shift + ドラッグで移動、ホイールでズーム</span>
        </div>
        <div class="toolbar-inline">
          ${materialPresets
            .map(
              (preset) => `
                <button
                  type="button"
                  class="button button-small ${state.selectedMaterialPreset === preset ? "button-secondary" : "button-ghost"}"
                  data-material-preset="${preset}"
                >
                  ${escapeHtml(preset)}
                </button>
              `,
            )
            .join("")}
        </div>
      </div>
      <div class="viewer-stage ${state.viewerMode === "finish" ? "viewer-stage-finish" : ""} obj-viewer-stage">
        ${renderViewerControls()}
        <canvas id="model-obj-canvas" class="obj-viewer-canvas"></canvas>
        <div class="viewer-badge">${state.viewerMode === "parts" ? "Part-colored preview" : "Tri-Planar finish preview"}</div>
        <div class="obj-viewer-overlay">
          <strong>${escapeHtml(model.objUrl)}</strong>
          <span>X/Y/Z 寸法表示つき / Shift + ドラッグで移動</span>
        </div>
      </div>
      <div class="viewer-summary-grid">
        <div class="viewer-summary viewer-summary-emphasis">
          <span class="meta-label">コンセプト</span>
          <strong>${escapeHtml(model.summaryParams.concept)}</strong>
        </div>
        <div class="viewer-summary viewer-summary-emphasis">
          <span class="meta-label">サイズ</span>
          <strong>${model.summaryParams.width} x ${model.summaryParams.height} x ${model.summaryParams.depth} mm</strong>
        </div>
        <div class="viewer-summary viewer-summary-emphasis">
          <span class="meta-label">OBJ Source</span>
          <strong>embedded Cube OBJ</strong>
        </div>
      </div>
    </section>
  `;
}

function getFallbackStepCameraPosition(stepNumber = 1) {
  if (stepNumber === 2) {
    return { x: 60, y: 150, z: 380 };
  }

  if (stepNumber === 3) {
    return { x: -40, y: 170, z: 360 };
  }

  return { x: 0, y: 180, z: 430 };
}

function resolveStepPreviewCamera(cameraPosition, large = false) {
  const resolvedPosition = cameraPosition ?? getFallbackStepCameraPosition();
  const horizontalDistance = Math.max(1, Math.hypot(resolvedPosition.x, resolvedPosition.z));
  const distance = Math.max(
    220,
    Math.hypot(resolvedPosition.x, resolvedPosition.y, resolvedPosition.z),
  );

  return {
    rotationX: Math.max(
      -1.05,
      Math.min(0.12, -Math.atan2(resolvedPosition.y, horizontalDistance)),
    ),
    rotationY: Math.atan2(resolvedPosition.x, Math.max(1, resolvedPosition.z)),
    zoom: Math.max(0.78, Math.min(1.16, (large ? 520 : 470) / distance)),
  };
}

let currentAssemblyPreviewDrawers = [];
let assemblyPreviewResizeBound = false;

function mountAssemblyStepPreviews() {
  const canvases = Array.from(document.querySelectorAll("[data-step-preview-canvas]"));
  currentAssemblyPreviewDrawers = [];

  canvases.forEach((canvas) => {
    const stepNumber = Number(canvas.getAttribute("data-step-preview-canvas"));
    const step = assembly.steps.find((item) => item.stepNumber === stepNumber);
    const stage = canvas.parentElement;
    const context = canvas.getContext("2d");
    if (!step || !stage || !context) {
      return;
    }

    const large = canvas.getAttribute("data-step-preview-size") === "large";
    const camera = resolveStepPreviewCamera(
      step.visualState?.cameraPosition ?? getFallbackStepCameraPosition(step.stepNumber),
      large,
    );

    const draw = () => {
      const devicePixelRatio = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.floor(stage.clientWidth * devicePixelRatio));
      const height = Math.max(1, Math.floor(stage.clientHeight * devicePixelRatio));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      context.setTransform(1, 0, 0, 1, 0, 0);
      context.scale(devicePixelRatio, devicePixelRatio);
      renderObjMeshEnhanced(
        context,
        staticCubeMesh,
        stage.clientWidth,
        stage.clientHeight,
        camera.rotationX,
        camera.rotationY,
        camera.zoom,
        "parts",
        state.selectedMaterialPreset,
        model.parts.map((part) => part.colorCode),
        null,
        0,
        0,
        model.summaryParams,
        false,
      );
    };

    currentAssemblyPreviewDrawers.push(draw);
    draw();
    requestAnimationFrame(draw);
  });

  if (!assemblyPreviewResizeBound) {
    window.addEventListener("resize", () => {
      currentAssemblyPreviewDrawers.forEach((draw) => draw());
    });
    assemblyPreviewResizeBound = true;
  }
}

function renderStepPreview(step, large = false) {
  return `
    <div class="assembly-step-preview ${large ? "assembly-step-preview-large" : ""}">
      <canvas class="assembly-step-canvas" data-step-preview-canvas="${step.stepNumber}" data-step-preview-size="${large ? "large" : "small"}"></canvas>
      <div class="assembly-step-preview-meta">${large ? `${step.involvedParts.length} 部品を表示` : `Step ${step.stepNumber}`}</div>
    </div>
  `;
}

function renderAssemblyPanel() {
  const selectedStep = getSelectedStep();
  const selectedPart = getSelectedPart();
  const buildData = selectedPart ? partBuildByPartId[selectedPart.partId] : null;

  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">手順確認</h2>
          <p class="section-subtitle">各ステップの状態を 3D 表示つきで確認できます</p>
        </div>
      </header>
      <div class="assembly-section">
        <h3>購入部品一覧</h3>
        <div class="purchase-grid">
          ${assembly.purchaseItems
            .map(
              (item) => `
                <a class="purchase-card" href="${item.productUrl}" target="_blank" rel="noreferrer">
                  <img src="${item.imageUrl}" alt="${escapeHtml(item.name)}" />
                  <div>
                    <strong>${escapeHtml(item.name)}</strong>
                    <p>${escapeHtml(item.shopName)} / ${item.quantity} 点</p>
                    <span>${escapeHtml(item.usage)}</span>
                  </div>
                </a>
              `,
            )
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <h3>選択中ステップの 3D 状態</h3>
        <article class="step-hero-card">
          <div class="step-hero-copy">
            <div class="step-index">Step ${selectedStep.stepNumber}</div>
            <strong>${escapeHtml(selectedStep.title)}</strong>
            <p>${escapeHtml(selectedStep.description)}</p>
            ${
              selectedStep.cautionNotes
                ? `<div class="notice-box">注意: ${escapeHtml(selectedStep.cautionNotes)}</div>`
                : ""
            }
          </div>
          ${renderStepPreview(selectedStep, true)}
        </article>
      </div>

      <div class="assembly-section">
        <h3>全体手順</h3>
        <div class="step-flow-list">
          ${assembly.steps
            .map(
              (step) => `
                <article class="step-card step-card-visual ${state.selectedAssemblyStep === step.stepNumber ? "step-card-selected" : ""}">
                  <button
                    type="button"
                    class="step-card-button"
                    data-select-step="${step.stepNumber}"
                    data-select-step-part="${step.involvedParts[0] ?? ""}"
                  >
                    ${renderStepPreview(step, false)}
                    <div class="step-card-copy">
                      <div class="step-index">Step ${step.stepNumber}</div>
                      <strong>${escapeHtml(step.title)}</strong>
                      <p>${escapeHtml(step.description)}</p>
                    </div>
                  </button>
                  <div class="step-part-links">
                    ${step.involvedParts
                      .map((partId) => {
                        const part = model.parts.find((item) => item.partId === partId);
                        return `
                          <button
                            type="button"
                            class="chip ${state.selectedPartId === partId ? "chip-active" : ""}"
                            data-select-part="${partId}"
                          >
                            ${escapeHtml(part?.name ?? partId)}
                          </button>
                        `;
                      })
                      .join("")}
                  </div>
                </article>
              `,
            )
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <h3>選択部品の作成手順</h3>
        ${
          buildData
            ? `
              <div class="part-build-card">
                <strong>${escapeHtml(buildData.title)}</strong>
                <p>${escapeHtml(buildData.overview)}</p>
                <div class="part-build-meta">
                  <div>
                    <span class="meta-label">材料</span>
                    <ul>${buildData.materials.map((material) => `<li>${escapeHtml(material)}</li>`).join("")}</ul>
                  </div>
                  <div>
                    <span class="meta-label">工具</span>
                    <ul>${buildData.tools.map((tool) => `<li>${escapeHtml(tool)}</li>`).join("")}</ul>
                  </div>
                </div>
                <ol class="build-step-list">
                  ${buildData.steps
                    .map(
                      (step) => `
                        <li>
                          <strong>${escapeHtml(step.title)}</strong>
                          <p>${escapeHtml(step.description)}</p>
                        </li>
                      `,
                    )
                    .join("")}
                </ol>
                <div class="notice-box">
                  ${buildData.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}
                </div>
              </div>
            `
            : `<div class="empty-state"><strong>部品を選択してください</strong><p>全体手順の部品リンクから選ぶと、その部品の作成手順がここに表示されます。</p></div>`
        }
      </div>
    </section>
  `;
}

const assemblyViewerStateByStep = new Map();

function getAssemblyViewerState(stepNumber) {
  const existing = assemblyViewerStateByStep.get(stepNumber);
  if (existing) {
    return existing;
  }

  const nextState = {
    mode: "finish",
    rotationX: initialViewerRotationX,
    rotationY: initialViewerRotationY,
    zoom: 1,
    panX: 0,
    panY: 0,
    showDimensions: true,
  };
  assemblyViewerStateByStep.set(stepNumber, nextState);
  return nextState;
}

function getViewerStateByKey(viewerKey) {
  if (viewerKey === "model") {
    return state.mainViewerState;
  }

  if (typeof viewerKey === "string" && viewerKey.startsWith("step-")) {
    return getAssemblyViewerState(Number(viewerKey.slice(5)));
  }

  return null;
}

function bindInteractiveAssemblyViewer(canvas, draw, viewerState) {
  const dragState = {
    active: false,
    mode: "rotate",
    pointerId: null,
    startX: 0,
    startY: 0,
    startRotationX: viewerState.rotationX,
    startRotationY: viewerState.rotationY,
    startPanX: viewerState.panX,
    startPanY: viewerState.panY,
  };

  canvas.addEventListener("pointerdown", (event) => {
    dragState.active = true;
    dragState.mode = event.shiftKey ? "pan" : "rotate";
    dragState.pointerId = event.pointerId;
    dragState.startX = event.clientX;
    dragState.startY = event.clientY;
    dragState.startRotationX = viewerState.rotationX;
    dragState.startRotationY = viewerState.rotationY;
    dragState.startPanX = viewerState.panX;
    dragState.startPanY = viewerState.panY;
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!dragState.active || dragState.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - dragState.startX;
    const deltaY = event.clientY - dragState.startY;

    if (dragState.mode === "pan") {
      viewerState.panX = dragState.startPanX + deltaX;
      viewerState.panY = dragState.startPanY + deltaY;
      draw();
      return;
    }

    viewerState.rotationY = dragState.startRotationY + deltaX * 0.01;
    viewerState.rotationX = Math.max(
      -1.4,
      Math.min(1.4, dragState.startRotationX + deltaY * 0.01),
    );
    draw();
  });

  const releasePointer = (event) => {
    if (dragState.pointerId !== event.pointerId) {
      return;
    }

    dragState.active = false;
    dragState.pointerId = null;
    canvas.releasePointerCapture(event.pointerId);
  };

  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointerleave", releasePointer);

  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      viewerState.zoom = Math.max(0.72, Math.min(1.65, viewerState.zoom - event.deltaY * 0.001));
      draw();
    },
    { passive: false },
  );
}

mountAssemblyStepPreviews = function () {
  const canvases = Array.from(document.querySelectorAll("[data-step-preview-canvas]"));
  currentAssemblyPreviewDrawers = [];

  canvases.forEach((canvas) => {
    const stepNumber = Number(canvas.getAttribute("data-step-preview-canvas"));
    const stage = canvas.parentElement;
    const context = canvas.getContext("2d");
    if (!stage || !context) {
      return;
    }

    const viewerState = getAssemblyViewerState(stepNumber);

    const draw = () => {
      const devicePixelRatio = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.floor(stage.clientWidth * devicePixelRatio));
      const height = Math.max(1, Math.floor(stage.clientHeight * devicePixelRatio));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      context.setTransform(1, 0, 0, 1, 0, 0);
      context.scale(devicePixelRatio, devicePixelRatio);
      renderObjMeshEnhanced(
        context,
        staticCubeMesh,
        stage.clientWidth,
        stage.clientHeight,
        viewerState.rotationX,
        viewerState.rotationY,
        viewerState.zoom,
        viewerState.mode,
        state.selectedMaterialPreset,
        model.parts.map((part) => part.colorCode),
        staticWoodTexture,
        viewerState.panX,
        viewerState.panY,
        model.summaryParams,
        viewerState.showDimensions,
      );
    };

    currentAssemblyPreviewDrawers.push(draw);
    draw();
    requestAnimationFrame(draw);
    bindInteractiveAssemblyViewer(canvas, draw, viewerState);
  });

  if (!assemblyPreviewResizeBound) {
    window.addEventListener("resize", () => {
      currentAssemblyPreviewDrawers.forEach((draw) => draw());
    });
    assemblyPreviewResizeBound = true;
  }
};

renderStepPreview = function (step) {
  return `
    <div class="viewer-stage ${state.viewerMode === "finish" ? "viewer-stage-finish" : ""} obj-viewer-stage assembly-step-viewer">
      ${renderViewerControls()}
      <canvas class="obj-viewer-canvas" data-step-preview-canvas="${step.stepNumber}"></canvas>
      <div class="obj-viewer-overlay">
        <strong>Step ${step.stepNumber}</strong>
        <span>${state.viewerMode === "finish" ? "X/Y/Z 寸法表示つき / ドラッグで回転 / Shift + ドラッグで移動 / ホイールでズーム / Tri-Planar wood finish" : "X/Y/Z 寸法表示つき / ドラッグで回転 / Shift + ドラッグで移動 / ホイールでズーム"}</span>
      </div>
    </div>
  `;
};

renderAssemblyPanel = function () {
  const selectedPart = getSelectedPart();
  const buildData = selectedPart ? partBuildByPartId[selectedPart.partId] : null;

  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">手順確認</h2>
          <p class="section-subtitle">各ステップの 3D 表示と部品別の作成手順を確認できます</p>
        </div>
      </header>

      <div class="assembly-section">
        <h3>購入部品一覧</h3>
        <div class="purchase-grid">
          ${assembly.purchaseItems
            .map(
              (item) => `
                <a class="purchase-card" href="${item.productUrl}" target="_blank" rel="noreferrer">
                  <img src="${item.imageUrl}" alt="${escapeHtml(item.name)}" />
                  <div>
                    <strong>${escapeHtml(item.name)}</strong>
                    <p>${escapeHtml(item.shopName)} / ${item.quantity} 点</p>
                    <span>${escapeHtml(item.usage)}</span>
                  </div>
                </a>
              `,
            )
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <div class="viewer-toolbar">
          <div class="viewer-hint">
            <strong>Step 3D Viewer</strong>
            <span>各ステップで同じ操作系を使えます。ドラッグで回転、Shift + ドラッグで移動、ホイールでズーム。</span>
          </div>
          <div class="toolbar-inline">
            <button type="button" class="button button-small ${state.viewerMode === "parts" ? "button-secondary" : "button-ghost"}" data-viewer-mode="parts">部品色分け</button>
            <button type="button" class="button button-small ${state.viewerMode === "finish" ? "button-secondary" : "button-ghost"}" data-viewer-mode="finish">仕上げ表示</button>
            ${materialPresets
              .map(
                (preset) => `
                  <button
                    type="button"
                    class="button button-small ${state.selectedMaterialPreset === preset ? "button-secondary" : "button-ghost"}"
                    data-material-preset="${preset}"
                  >
                    ${escapeHtml(preset)}
                  </button>
                `,
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="assembly-section">
        <h3>全体手順</h3>
        <div class="step-flow-list">
          ${assembly.steps
            .map((step) => {
              const selected = state.selectedAssemblyStep === step.stepNumber;
              return `
                <article class="step-card step-card-visual assembly-step-card ${selected ? "step-card-selected" : ""}">
                  <div class="assembly-step-head">
                    <div>
                      <div class="step-index">Step ${step.stepNumber}</div>
                      <strong>${escapeHtml(step.title)}</strong>
                    </div>
                    <button
                      type="button"
                      class="button button-small ${selected ? "button-secondary" : "button-ghost"}"
                      data-select-step="${step.stepNumber}"
                      data-select-step-part="${step.involvedParts[0] ?? ""}"
                    >
                      ${selected ? "選択中" : "この手順を選択"}
                    </button>
                  </div>

                  <div class="assembly-step-layout">
                    ${renderStepPreview(step)}
                    <div class="assembly-step-copy">
                      <p>${escapeHtml(step.description)}</p>
                      ${
                        step.cautionNotes
                          ? `<div class="notice-box">注意: ${escapeHtml(step.cautionNotes)}</div>`
                          : ""
                      }
                      <div class="step-part-links">
                        ${step.involvedParts
                          .map((partId) => {
                            const part = model.parts.find((item) => item.partId === partId);
                            return `
                              <button
                                type="button"
                                class="chip ${state.selectedPartId === partId ? "chip-active" : ""}"
                                data-select-part="${partId}"
                              >
                                ${escapeHtml(part?.name ?? partId)}
                              </button>
                            `;
                          })
                          .join("")}
                      </div>
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <h3>選択部品の作成手順</h3>
        ${
          buildData
            ? `
              <div class="part-build-card">
                <strong>${escapeHtml(buildData.title)}</strong>
                <p>${escapeHtml(buildData.overview)}</p>
                <div class="part-build-meta">
                  <div>
                    <span class="meta-label">材料</span>
                    <ul>${buildData.materials.map((material) => `<li>${escapeHtml(material)}</li>`).join("")}</ul>
                  </div>
                  <div>
                    <span class="meta-label">工具</span>
                    <ul>${buildData.tools.map((tool) => `<li>${escapeHtml(tool)}</li>`).join("")}</ul>
                  </div>
                </div>
                <ol class="build-step-list">
                  ${buildData.steps
                    .map(
                      (step) => `
                        <li>
                          <strong>${escapeHtml(step.title)}</strong>
                          <p>${escapeHtml(step.description)}</p>
                        </li>
                      `,
                    )
                    .join("")}
                </ol>
                <div class="notice-box">
                  ${buildData.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}
                </div>
              </div>
            `
            : `<div class="empty-state"><strong>部品を選択してください</strong><p>各ステップ内の部品チップを選ぶと、その部品の作成手順がここに表示されます。</p></div>`
        }
      </div>
    </section>
  `;
};

function mountStaticObjViewer() {
  const canvas = document.getElementById("model-obj-canvas");
  if (!canvas) {
    currentStaticViewerDraw = null;
    return;
  }

  const stage = canvas.parentElement;
  const context = canvas.getContext("2d");
  if (!stage || !context) {
    currentStaticViewerDraw = null;
    return;
  }

  const viewerState = state.mainViewerState;

  const draw = () => {
    const devicePixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(stage.clientWidth * devicePixelRatio));
    const height = Math.max(1, Math.floor(stage.clientHeight * devicePixelRatio));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.scale(devicePixelRatio, devicePixelRatio);
    renderObjMeshEnhanced(
      context,
      staticCubeMesh,
      stage.clientWidth,
      stage.clientHeight,
      viewerState.rotationX,
      viewerState.rotationY,
      viewerState.zoom,
      viewerState.mode,
      state.selectedMaterialPreset,
      model.parts.map((part) => part.colorCode),
      staticWoodTexture,
      viewerState.panX,
      viewerState.panY,
      model.summaryParams,
      viewerState.showDimensions,
    );
  };

  currentStaticViewerDraw = draw;
  draw();

  if (!staticViewerResizeBound) {
    window.addEventListener("resize", () => {
      if (typeof currentStaticViewerDraw === "function") {
        currentStaticViewerDraw();
      }
    });
    staticViewerResizeBound = true;
  }

  const dragState = {
    active: false,
    mode: "rotate",
    pointerId: null,
    startX: 0,
    startY: 0,
    startRotationX: viewerState.rotationX,
    startRotationY: viewerState.rotationY,
    startPanX: viewerState.panX,
    startPanY: viewerState.panY,
  };

  canvas.addEventListener("pointerdown", (event) => {
    dragState.active = true;
    dragState.mode = event.shiftKey ? "pan" : "rotate";
    dragState.pointerId = event.pointerId;
    dragState.startX = event.clientX;
    dragState.startY = event.clientY;
    dragState.startRotationX = viewerState.rotationX;
    dragState.startRotationY = viewerState.rotationY;
    dragState.startPanX = viewerState.panX;
    dragState.startPanY = viewerState.panY;
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!dragState.active || dragState.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - dragState.startX;
    const deltaY = event.clientY - dragState.startY;
    if (dragState.mode === "pan") {
      viewerState.panX = dragState.startPanX + deltaX;
      viewerState.panY = dragState.startPanY + deltaY;
      draw();
      return;
    }

    viewerState.rotationY = dragState.startRotationY + deltaX * 0.01;
    viewerState.rotationX = Math.max(
      -1.4,
      Math.min(1.4, dragState.startRotationX + deltaY * 0.01),
    );
    draw();
  });

  const releasePointer = (event) => {
    if (dragState.pointerId !== event.pointerId) {
      return;
    }

    dragState.active = false;
    dragState.pointerId = null;
    canvas.releasePointerCapture(event.pointerId);
  };

  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointerleave", releasePointer);

  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      viewerState.zoom = Math.max(0.72, Math.min(1.65, viewerState.zoom - event.deltaY * 0.001));
      draw();
    },
    { passive: false },
  );
}

function renderApp() {
  const tabContent =
    state.workspaceTab === "image"
      ? renderImageAssist()
      : state.workspaceTab === "model"
        ? `${renderStatusStrip()}${renderModelViewer()}`
        : renderAssemblyPanel();

  const root = document.getElementById("root");
  if (!root) return;

  root.innerHTML = `
    <div class="app-shell">
      ${renderHeader()}
      <main class="page-body">
        <div class="workspace-shell">
          <aside class="workspace-chat-sidebar">
            <div class="chat-sidebar-intro panel">
              <div class="chat-sidebar-kicker">Creative Co-Pilot</div>
              <h2 class="chat-sidebar-title">Text / Image / 3D を一つの会話で進める</h2>
              <p class="chat-sidebar-description">左のチャットから指示を出し、右の各タブで結果を確認します。</p>
            </div>
            <section class="panel chat-shell-card">
              ${renderConversationPanel(true)}
              ${renderComposer(true)}
            </section>
          </aside>
          <section class="panel workspace-tabs-shell">
            <div class="workspace-tabbar">
              <button type="button" class="workspace-tab-button ${state.workspaceTab === "image" ? "workspace-tab-button-active" : ""}" data-workspace-tab="image">モデルイメージ作成</button>
              <button type="button" class="workspace-tab-button ${state.workspaceTab === "model" ? "workspace-tab-button-active" : ""}" data-workspace-tab="model">3D モデル確認</button>
              <button type="button" class="workspace-tab-button ${state.workspaceTab === "steps" ? "workspace-tab-button-active" : ""}" data-workspace-tab="steps">手順確認</button>
            </div>
            <div class="workspace-tabbody">
              <div class="stack">
                ${tabContent}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  `;

  bindDomEvents();
  mountStaticObjViewer();
  mountAssemblyStepPreviews();
}

let globalFileDropGuardBound = false;

function bindGlobalFileDropGuard() {
  if (globalFileDropGuardBound) {
    return;
  }

  const preventFileDropNavigation = (event) => {
    const transfer = event.dataTransfer;
    if (!transfer) {
      return;
    }

    const hasFiles =
      transfer.files.length > 0 || Array.from(transfer.types ?? []).includes("Files");
    if (!hasFiles) {
      return;
    }

    event.preventDefault();
  };

  window.addEventListener("dragover", preventFileDropNavigation);
  window.addEventListener("drop", preventFileDropNavigation);
  globalFileDropGuardBound = true;
}

function bindDomEvents() {
  bindGlobalFileDropGuard();

  const textarea = document.getElementById("prompt-textarea");
  if (textarea) {
    textarea.addEventListener("input", (event) => {
      state.composerText = event.target.value;
    });
  }

  const selectImageButton = document.getElementById("select-image-button");
  const fileInput = document.getElementById("image-file-input");
  if (selectImageButton && fileInput) {
    selectImageButton.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", (event) => {
      state.uploadNames = Array.from(event.target.files ?? []).map((file) => file.name);
      renderApp();
    });
  }

  const inputSurface = document.getElementById("prompt-input-surface");
  if (inputSurface) {
    inputSurface.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (!state.dragActive) {
        state.dragActive = true;
        renderApp();
      }
    });

    inputSurface.addEventListener("dragleave", (event) => {
      if (event.relatedTarget instanceof Node && inputSurface.contains(event.relatedTarget)) {
        return;
      }
      if (state.dragActive) {
        state.dragActive = false;
        renderApp();
      }
    });

    inputSurface.addEventListener("drop", (event) => {
      event.preventDefault();
      state.dragActive = false;
      state.uploadNames = Array.from(event.dataTransfer?.files ?? []).map((file) => file.name);
      renderApp();
    });
  }

  const sendPromptButton = document.getElementById("send-prompt-button");
  if (sendPromptButton) {
    sendPromptButton.addEventListener("click", () => {
      const text = state.composerText.trim();
      if (!text && state.uploadNames.length === 0) {
        return;
      }

      const summary =
        text || `画像入力 ${state.uploadNames.length} 件を反映した派生案`;
      const newImage = {
        id: `img-${state.counters.image++}`,
        imageUrl: createArtworkDataUrl(
          `案 ${String(state.counters.image - 1).padStart(2, "0")}`,
          summary,
          ["#51463e", "#1d1e21", "#c9955c"],
        ),
        promptSummary:
          state.uploadNames.length > 0
            ? `${summary} / ${state.uploadNames.join(", ")}`
            : summary,
        createdAt: "14:01",
      };

      state.messages = [
        ...state.messages,
        {
          id: `msg-${state.counters.message++}`,
          role: "user",
          createdAt: "14:00",
          content: text || `画像 ${state.uploadNames.join(", ")} を添付しました。`,
        },
        {
          id: `msg-${state.counters.message++}`,
          role: "assistant",
          createdAt: "14:01",
          content: "新しいイメージ案を生成しました。必要ならこのまま 3D モデル化へ進めます。",
        },
      ];
      const nextRunHistory = createRunHistory(summary);
      nextRunHistory[nextRunHistory.length - 1] = {
        ...nextRunHistory[nextRunHistory.length - 1],
        id: `run-${Date.now()}`,
        label: "イメージ再生成",
        agent: "画像エージェント",
        status: "success",
        startedAt: "14:00",
        endedAt: "14:01",
        summary,
        detail: "最新の生成イメージを右側に反映",
      };
      state.runHistory = nextRunHistory;
      state.currentRun = nextRunHistory[nextRunHistory.length - 1];
      state.imageCandidates = [newImage, ...state.imageCandidates];
      state.selectedImageId = newImage.id;
      state.workspaceTab = "image";
      state.composerText = "";
      state.uploadNames = [];
      renderApp();
    });
  }

  document.querySelectorAll("[data-select-image]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedImageId = button.getAttribute("data-select-image");
      renderApp();
    });
  });

  document.querySelectorAll("[data-workspace-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.workspaceTab = button.getAttribute("data-workspace-tab");
      renderApp();
    });
  });

  document.querySelectorAll("[data-viewer-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      state.viewerMode = button.getAttribute("data-viewer-mode");
      renderApp();
    });
  });

  document.querySelectorAll("[data-toggle-finish]").forEach((button) => {
    button.addEventListener("click", () => {
      const viewerKey = button.getAttribute("data-viewer-key") ?? "model";
      const viewerState = getViewerStateByKey(viewerKey);
      if (!viewerState) {
        return;
      }

      viewerState.mode = viewerState.mode === "finish" ? "parts" : "finish";
      renderApp();
    });
  });

  document.querySelectorAll("[data-toggle-dimensions]").forEach((button) => {
    button.addEventListener("click", () => {
      const viewerKey = button.getAttribute("data-viewer-key") ?? "model";
      const viewerState = getViewerStateByKey(viewerKey);
      if (!viewerState) {
        return;
      }

      viewerState.showDimensions = !viewerState.showDimensions;
      renderApp();
    });
  });

  document.querySelectorAll("[data-toggle-run-flow]").forEach((button) => {
    button.addEventListener("click", () => {
      state.isRunTimelineOpen = !state.isRunTimelineOpen;
      renderApp();
    });
  });

  document.querySelectorAll("[data-select-step]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedAssemblyStep = Number(button.getAttribute("data-select-step"));
      const partId = button.getAttribute("data-select-step-part");
      if (partId) {
        state.selectedPartId = partId;
      }
      renderApp();
    });
  });

  document.querySelectorAll("[data-select-part]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedPartId = button.getAttribute("data-select-part");
      renderApp();
    });
  });

  document.querySelectorAll("[data-export-pdf]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (state.isExportingPdf) {
        return;
      }

      state.isExportingPdf = true;
      state.session.saveState = "PDF出力中";
      renderApp();

      try {
        await exportAssemblyManualPdfForStaticApp();
        state.session.saveState = "PDF出力済み";
      } catch (error) {
        state.session.saveState = "PDF出力失敗";
        window.alert(error instanceof Error ? error.message : "PDF出力に失敗しました。");
      } finally {
        state.isExportingPdf = false;
        renderApp();
      }
    });
  });
}

// Deferred until the final overrides below are applied.

formatRoleLabel = function (role) {
  if (role === "user") return "あなた";
  if (role === "system") return "システム";
  return "アシスタント";
};

getMessageInitial = function (role) {
  if (role === "user") return "あ";
  if (role === "system") return "管";
  return "AI";
};

renderSafetyLabel = function (status) {
  if (status === "safe") return "安全";
  if (status === "warning") return "注意";
  return "未判定";
};

renderRunStatusLabel = function (status) {
  if (status === "success") return "完了";
  if (status === "running") return "実行中";
  if (status === "warning") return "注意";
  if (status === "error") return "エラー";
  if (status === "retrying") return "再試行中";
  return "待機";
};

const PDF_PAGE_WIDTH = 1240;
const PDF_PAGE_HEIGHT = 1754;
const PDF_PAGE_WIDTH_PT = 595.28;
const PDF_PAGE_HEIGHT_PT = 841.89;
const PDF_MARGIN_X = 88;
const PDF_MARGIN_TOP = 96;
const PDF_MARGIN_BOTTOM = 88;
const PDF_CONTENT_BOTTOM = PDF_PAGE_HEIGHT - PDF_MARGIN_BOTTOM;
const PDF_CONTENT_WIDTH = PDF_PAGE_WIDTH - PDF_MARGIN_X * 2;
const PDF_FONT_FAMILY = '"Yu Gothic", "Hiragino Sans", sans-serif';
const PDF_SECTION_GAP = 28;
const PDF_CARD_GAP = 18;
const PDF_TEXT_COLOR = "#1b2a3a";
const PDF_MUTED_COLOR = "#66768a";
const PDF_ACCENT_COLOR = "#2f67c7";
const PDF_BORDER_COLOR = "#d7e0ea";
const PDF_SURFACE_COLOR = "#f5f8fc";
const PDF_WARNING_COLOR = "#fef2e8";
const PDF_WARNING_BORDER_COLOR = "#efc089";
const PDF_STEP_VIEW_CARD_GAP = 12;
const PDF_STEP_VIEW_CARD_HEIGHT = 308;
const PDF_STEP_VIEW_IMAGE_TOP = 56;
const PDF_STEP_VIEW_IMAGE_HEIGHT = 228;
const PDF_STEP_VIEW_IMAGE_PADDING_X = 10;
const PDF_STEP_VIEW_SECTION_GAP = 20;

function setPdfFont(ctx, fontSize, fontWeight = 400) {
  ctx.font = `${fontWeight} ${fontSize}px ${PDF_FONT_FAMILY}`;
}

function wrapPdfText(ctx, text, maxWidth, fontSize, fontWeight = 400) {
  setPdfFont(ctx, fontSize, fontWeight);

  const paragraphs = String(text).split(/\r?\n/);
  const lines = [];

  paragraphs.forEach((paragraph) => {
    if (!paragraph) {
      lines.push("");
      return;
    }

    let current = "";
    for (const char of paragraph) {
      const next = current + char;
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current);
        current = char;
      } else {
        current = next;
      }
    }

    if (current) {
      lines.push(current);
    }
  });

  return lines;
}

function measurePdfTextHeight(ctx, text, maxWidth, fontSize, lineHeight, fontWeight = 400) {
  return wrapPdfText(ctx, text, maxWidth, fontSize, fontWeight).length * lineHeight;
}

function drawPdfTextBlock(ctx, text, x, y, maxWidth, style) {
  const {
    fontSize,
    lineHeight,
    color = PDF_TEXT_COLOR,
    fontWeight = 400,
  } = style;
  const lines = wrapPdfText(ctx, text, maxWidth, fontSize, fontWeight);

  ctx.fillStyle = color;
  setPdfFont(ctx, fontSize, fontWeight);
  ctx.textBaseline = "top";

  let cursorY = y;
  lines.forEach((line) => {
    ctx.fillText(line, x, cursorY);
    cursorY += lineHeight;
  });

  return cursorY;
}

function fillPdfRoundedRect(ctx, x, y, width, height, radius, fillStyle, strokeStyle) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fillStyle;
  ctx.fill();

  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function formatPdfDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatPdfDimensions(dimensions) {
  return `${dimensions.width} x ${dimensions.height} x ${dimensions.depth} mm`;
}

function drawPdfLineSegment(ctx, start, end, color, lineWidth) {
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawPdfArrowCap(ctx, from, to, color) {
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

function drawPdfDimensionLine(ctx, start, end, label, color) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const length = Math.hypot(deltaX, deltaY);
  if (length < 18) {
    return;
  }

  drawPdfLineSegment(ctx, start, end, color, 1.4);
  drawPdfArrowCap(ctx, end, start, color);
  drawPdfArrowCap(ctx, start, end, color);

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
  ctx.font = `600 13px ${PDF_FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
  ctx.lineWidth = 4;
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(label, 0, 0);
  ctx.restore();
}

function projectPdfOrthographicPoint(point, width, height, zoom, panX = 0, panY = 0) {
  const scale = Math.min(width, height) * 0.4 * zoom;

  return {
    x: width / 2 + panX + point.x * scale,
    y: height / 2 + panY - point.y * scale,
    z: point.z,
  };
}

function drawPdfTechnicalBackground(ctx, width, height) {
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
}

function drawPdfDimensionGuides(ctx, bounds, width, height, rotationX, rotationY, zoom, dimensions) {
  const color = "#5f8cff";
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const spanZ = bounds.maxZ - bounds.minZ;
  const offsetX = Math.max(spanX * 0.18, 0.16);
  const offsetY = Math.max(spanY * 0.2, 0.16);
  const offsetZ = Math.max(spanZ * 0.16, 0.14);
  const frontZ = bounds.maxZ + offsetZ;
  const rightX = bounds.maxX + offsetX;
  const bottomY = bounds.minY - offsetY;

  const projectGuidePoint = (point) =>
    projectPdfOrthographicPoint(rotatePoint(point, rotationX, rotationY), width, height, zoom);

  const widthEdgeA = projectGuidePoint({ x: bounds.minX, y: bounds.minY, z: frontZ });
  const widthEdgeB = projectGuidePoint({ x: bounds.maxX, y: bounds.minY, z: frontZ });
  const widthDimA = projectGuidePoint({ x: bounds.minX, y: bottomY, z: frontZ });
  const widthDimB = projectGuidePoint({ x: bounds.maxX, y: bottomY, z: frontZ });

  const heightEdgeA = projectGuidePoint({ x: rightX, y: bounds.minY, z: frontZ });
  const heightEdgeB = projectGuidePoint({ x: rightX, y: bounds.maxY, z: frontZ });
  const heightRefA = projectGuidePoint({ x: bounds.maxX, y: bounds.minY, z: frontZ });
  const heightRefB = projectGuidePoint({ x: bounds.maxX, y: bounds.maxY, z: frontZ });

  const depthRefA = projectGuidePoint({ x: rightX, y: bottomY, z: bounds.maxZ });
  const depthRefB = projectGuidePoint({ x: rightX, y: bottomY, z: bounds.minZ });
  const depthEdgeA = projectGuidePoint({ x: bounds.maxX, y: bottomY, z: bounds.maxZ });
  const depthEdgeB = projectGuidePoint({ x: bounds.maxX, y: bottomY, z: bounds.minZ });

  drawPdfLineSegment(ctx, widthEdgeA, widthDimA, color, 1);
  drawPdfLineSegment(ctx, widthEdgeB, widthDimB, color, 1);
  drawPdfDimensionLine(ctx, widthDimA, widthDimB, `X ${dimensions.width} mm`, color);

  drawPdfLineSegment(ctx, heightRefA, heightEdgeA, color, 1);
  drawPdfLineSegment(ctx, heightRefB, heightEdgeB, color, 1);
  drawPdfDimensionLine(ctx, heightEdgeA, heightEdgeB, `Y ${dimensions.height} mm`, color);

  drawPdfLineSegment(ctx, depthEdgeA, depthRefA, color, 1);
  drawPdfLineSegment(ctx, depthEdgeB, depthRefB, color, 1);
  drawPdfDimensionLine(ctx, depthRefA, depthRefB, `Z ${dimensions.depth} mm`, color);
}

function renderPdfOrthographicMesh(ctx, mesh, options) {
  const {
    width,
    height,
    rotationX,
    rotationY,
    zoom,
    dimensions,
    partColors,
  } = options;
  const bounds = getMeshBounds(mesh.vertices);
  const transformedVertices = mesh.vertices.map((vertex) =>
    rotatePoint(vertex, rotationX, rotationY),
  );
  const projectedVertices = transformedVertices.map((vertex) =>
    projectPdfOrthographicPoint(vertex, width, height, zoom),
  );
  const lightDirection = normalize({ x: 0.35, y: -0.4, z: 1 });
  const palette = partColors.length > 0 ? partColors : ["#d49a59", "#7f8a99", "#ceb08a"];

  const triangles = mesh.faces
    .map((face, faceIndex) => {
      const a = transformedVertices[face[0]];
      const b = transformedVertices[face[1]];
      const c = transformedVertices[face[2]];
      const normalCamera = normalize(cross(subtract(b, a), subtract(c, a)));
      if (normalCamera.z <= 0) {
        return null;
      }

      const dot =
        normalCamera.x * lightDirection.x +
        normalCamera.y * lightDirection.y +
        normalCamera.z * lightDirection.z;
      const intensity = Math.max(0.32, dot);
      const baseColor = palette[Math.floor(faceIndex / 2) % palette.length];

      return {
        color: shadeColor(baseColor, intensity),
        depth: (a.z + b.z + c.z) / 3,
        points: [
          projectedVertices[face[0]],
          projectedVertices[face[1]],
          projectedVertices[face[2]],
        ],
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.depth - right.depth);

  ctx.clearRect(0, 0, width, height);
  drawPdfTechnicalBackground(ctx, width, height);

  triangles.forEach((triangle) => {
    ctx.beginPath();
    ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
    ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
    ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
    ctx.closePath();
    ctx.fillStyle = triangle.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(120, 110, 98, 0.2)";
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  drawPdfDimensionGuides(ctx, bounds, width, height, rotationX, rotationY, zoom, dimensions);
}

function createPdfThreeViewCanvases() {
  const configs = [
    { label: "X方向図", subtitle: "右側面から投影", rotationX: 0, rotationY: -Math.PI / 2 },
    { label: "Y方向図", subtitle: "上面から投影", rotationX: -Math.PI / 2, rotationY: 0 },
    { label: "Z方向図", subtitle: "正面から投影", rotationX: 0, rotationY: 0 },
  ];

  return configs.map((config) => {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 520;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("三面図レンダリング用のCanvasを初期化できませんでした。");
    }

    renderPdfOrthographicMesh(ctx, staticCubeMesh, {
      width: canvas.width,
      height: canvas.height,
      rotationX: config.rotationX,
      rotationY: config.rotationY,
      zoom: 0.95,
      dimensions: model.summaryParams,
      partColors: model.parts.map((part) => part.colorCode),
    });

    return {
      label: config.label,
      subtitle: config.subtitle,
      canvas,
    };
  });
}

function createPdfPage(builder) {
  const canvas = document.createElement("canvas");
  canvas.width = PDF_PAGE_WIDTH;
  canvas.height = PDF_PAGE_HEIGHT;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("PDFページ描画用のCanvasを初期化できませんでした。");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PDF_PAGE_WIDTH, PDF_PAGE_HEIGHT);

  ctx.fillStyle = PDF_ACCENT_COLOR;
  ctx.fillRect(0, 0, PDF_PAGE_WIDTH, 22);

  ctx.strokeStyle = PDF_BORDER_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PDF_MARGIN_X, PDF_PAGE_HEIGHT - 66);
  ctx.lineTo(PDF_PAGE_WIDTH - PDF_MARGIN_X, PDF_PAGE_HEIGHT - 66);
  ctx.stroke();

  ctx.fillStyle = PDF_MUTED_COLOR;
  setPdfFont(ctx, 15, 600);
  ctx.textBaseline = "top";
  ctx.fillText("yumegumi Agent Assembly Manual", PDF_MARGIN_X, 38);

  const pageNumber = builder.pages.length + 1;
  const footerLabel = `Page ${pageNumber} / v${model.versionNumber}`;
  const footerWidth = ctx.measureText(footerLabel).width;
  ctx.fillText(footerLabel, PDF_PAGE_WIDTH - PDF_MARGIN_X - footerWidth, PDF_PAGE_HEIGHT - 50);

  const page = {
    canvas,
    ctx,
    cursorY: PDF_MARGIN_TOP,
  };

  builder.pages.push(page);
  return page;
}

function getCurrentPdfPage(builder) {
  return builder.pages[builder.pages.length - 1] ?? createPdfPage(builder);
}

function ensurePdfSpace(builder, requiredHeight) {
  const current = getCurrentPdfPage(builder);
  if (current.cursorY + requiredHeight <= PDF_CONTENT_BOTTOM) {
    return current;
  }

  return createPdfPage(builder);
}

function drawPdfSectionHeading(builder, title, subtitle) {
  const page = ensurePdfSpace(builder, 92);
  const { ctx } = page;

  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 28, 700);
  ctx.textBaseline = "top";
  ctx.fillText(title, PDF_MARGIN_X, page.cursorY);

  page.cursorY = drawPdfTextBlock(ctx, subtitle, PDF_MARGIN_X, page.cursorY + 38, PDF_CONTENT_WIDTH, {
    fontSize: 16,
    lineHeight: 24,
    color: PDF_MUTED_COLOR,
  });
  page.cursorY += 20;
}

function drawPdfHero(builder, threeViews) {
  const page = getCurrentPdfPage(builder);
  const { ctx } = page;

  ctx.fillStyle = "#5674ab";
  setPdfFont(ctx, 18, 700);
  ctx.textBaseline = "top";
  ctx.fillText("DIY BUILD PACKAGE", PDF_MARGIN_X, page.cursorY);

  page.cursorY += 34;
  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 44, 700);
  ctx.fillText(`${state.session.title} 手順書`, PDF_MARGIN_X, page.cursorY);
  page.cursorY += 62;

  page.cursorY = drawPdfTextBlock(
    ctx,
    `モデル v${model.versionNumber} / PDF出力 ${builder.exportDateLabel}`,
    PDF_MARGIN_X,
    page.cursorY,
    PDF_CONTENT_WIDTH,
    {
      fontSize: 18,
      lineHeight: 28,
      color: PDF_MUTED_COLOR,
      fontWeight: 500,
    },
  );
  page.cursorY += 18;

  const chips = [
    "状態: Draft",
    `安全性: ${renderSafetyLabel(state.session.safetyStatus)}`,
    `サイズ: ${formatPdfDimensions(model.summaryParams)}`,
    `コンセプト: ${model.summaryParams.concept}`,
  ];

  let chipX = PDF_MARGIN_X;
  let chipY = page.cursorY;
  chips.forEach((chip) => {
    setPdfFont(ctx, 16, 600);
    const chipWidth = ctx.measureText(chip).width + 28;
    if (chipX + chipWidth > PDF_PAGE_WIDTH - PDF_MARGIN_X) {
      chipX = PDF_MARGIN_X;
      chipY += 52;
    }

    fillPdfRoundedRect(ctx, chipX, chipY, chipWidth, 38, 19, PDF_SURFACE_COLOR, PDF_BORDER_COLOR);
    ctx.fillStyle = PDF_TEXT_COLOR;
    ctx.fillText(chip, chipX + 14, chipY + 10);
    chipX += chipWidth + 10;
  });

  page.cursorY = chipY + 58;

  if (state.session.safetyStatus === "warning") {
    fillPdfRoundedRect(
      ctx,
      PDF_MARGIN_X,
      page.cursorY,
      PDF_CONTENT_WIDTH,
      88,
      22,
      PDF_WARNING_COLOR,
      PDF_WARNING_BORDER_COLOR,
    );
    ctx.fillStyle = "#9d5a18";
    setPdfFont(ctx, 18, 700);
    ctx.fillText("安全上の注意", PDF_MARGIN_X + 20, page.cursorY + 16);
    drawPdfTextBlock(
      ctx,
      "このモデルには注意点が含まれます。組み立て前に各工程の注意書きと部材の固定条件を必ず確認してください。",
      PDF_MARGIN_X + 20,
      page.cursorY + 44,
      PDF_CONTENT_WIDTH - 40,
      {
        fontSize: 16,
        lineHeight: 24,
        color: "#8a5c2a",
      },
    );
    page.cursorY += 106;
  }

  drawPdfSectionHeading(builder, "3Dモデル三面図", "XYZ 各方向から確認できる三面図を配置しています。");

  const viewCardHeight = 334;
  const viewPage = ensurePdfSpace(builder, viewCardHeight + 24);
  drawPdfThreeViewRow(viewPage.ctx, threeViews, {
    x: PDF_MARGIN_X,
    y: viewPage.cursorY,
    totalWidth: PDF_CONTENT_WIDTH,
    gap: PDF_CARD_GAP,
    cardHeight: viewCardHeight,
    imageTop: 78,
    imageHeight: 228,
    imagePaddingX: 14,
    titleFontSize: 20,
    subtitleFontSize: 14,
  });

  viewPage.cursorY += viewCardHeight + PDF_SECTION_GAP;
}

drawPdfThreeViewRow = function (ctx, threeViews, options) {
  if (threeViews.length === 0) {
    return;
  }

  const viewWidth =
    (options.totalWidth - options.gap * (threeViews.length - 1)) / threeViews.length;

  threeViews.forEach((view, index) => {
    const x = options.x + index * (viewWidth + options.gap);
    const y = options.y;

    fillPdfRoundedRect(ctx, x, y, viewWidth, options.cardHeight, 24, "#ffffff", PDF_BORDER_COLOR);
    ctx.fillStyle = PDF_TEXT_COLOR;
    setPdfFont(ctx, options.titleFontSize, 700);
    ctx.fillText(view.label, x + 18, y + 16);
    ctx.fillStyle = PDF_MUTED_COLOR;
    setPdfFont(ctx, options.subtitleFontSize, 500);
    ctx.fillText(view.subtitle, x + 18, y + 46);
    ctx.drawImage(
      view.canvas,
      x + options.imagePaddingX,
      y + options.imageTop,
      viewWidth - options.imagePaddingX * 2,
      options.imageHeight,
    );
  });
}

function drawPdfPartCard(builder, part) {
  const page = getCurrentPdfPage(builder);
  const noteHeight = measurePdfTextHeight(page.ctx, part.notes, PDF_CONTENT_WIDTH - 64, 16, 24);
  const height = 138 + noteHeight;
  const targetPage = ensurePdfSpace(builder, height + 10);
  const { ctx } = targetPage;
  const y = targetPage.cursorY;

  fillPdfRoundedRect(ctx, PDF_MARGIN_X, y, PDF_CONTENT_WIDTH, height, 22, PDF_SURFACE_COLOR, PDF_BORDER_COLOR);
  ctx.fillStyle = part.colorCode;
  ctx.beginPath();
  ctx.arc(PDF_MARGIN_X + 28, y + 28, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 24, 700);
  ctx.fillText(part.name, PDF_MARGIN_X + 48, y + 14);

  ctx.fillStyle = PDF_MUTED_COLOR;
  setPdfFont(ctx, 16, 600);
  ctx.fillText(part.role, PDF_MARGIN_X + 48, y + 50);

  fillPdfRoundedRect(ctx, PDF_MARGIN_X + 24, y + 82, 240, 34, 17, "#ffffff", PDF_BORDER_COLOR);
  fillPdfRoundedRect(ctx, PDF_MARGIN_X + 276, y + 82, 252, 34, 17, "#ffffff", PDF_BORDER_COLOR);
  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 15, 600);
  ctx.fillText(part.materialType, PDF_MARGIN_X + 38, y + 92);
  ctx.fillText(formatPdfDimensions(part.dimensions), PDF_MARGIN_X + 290, y + 92);

  drawPdfTextBlock(ctx, part.notes, PDF_MARGIN_X + 24, y + 128, PDF_CONTENT_WIDTH - 48, {
    fontSize: 16,
    lineHeight: 24,
    color: PDF_MUTED_COLOR,
  });

  targetPage.cursorY += height + 12;
}

function drawPdfPurchaseCard(builder, item) {
  const page = getCurrentPdfPage(builder);
  const description = `${item.shopName} / 数量 ${item.quantity} / 用途 ${item.usage}`;
  const descriptionHeight = measurePdfTextHeight(page.ctx, description, PDF_CONTENT_WIDTH - 172, 16, 24);
  const urlHeight = measurePdfTextHeight(page.ctx, item.productUrl, PDF_CONTENT_WIDTH - 172, 13, 18);
  const height = 118 + descriptionHeight + urlHeight;
  const targetPage = ensurePdfSpace(builder, height + 10);
  const { ctx } = targetPage;
  const y = targetPage.cursorY;

  fillPdfRoundedRect(ctx, PDF_MARGIN_X, y, PDF_CONTENT_WIDTH, height, 22, "#ffffff", PDF_BORDER_COLOR);
  fillPdfRoundedRect(ctx, PDF_MARGIN_X + 18, y + 18, 116, 116, 24, "#eef3fb", PDF_BORDER_COLOR);
  ctx.fillStyle = PDF_ACCENT_COLOR;
  setPdfFont(ctx, 16, 700);
  ctx.fillText("ITEM", PDF_MARGIN_X + 46, y + 44);
  ctx.fillStyle = PDF_MUTED_COLOR;
  setPdfFont(ctx, 13, 600);
  ctx.fillText(item.usage, PDF_MARGIN_X + 34, y + 74);
  ctx.fillText(`x${item.quantity}`, PDF_MARGIN_X + 48, y + 96);

  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 22, 700);
  ctx.fillText(item.name, PDF_MARGIN_X + 154, y + 18);

  drawPdfTextBlock(ctx, description, PDF_MARGIN_X + 154, y + 56, PDF_CONTENT_WIDTH - 172, {
    fontSize: 16,
    lineHeight: 24,
    color: PDF_MUTED_COLOR,
    fontWeight: 500,
  });
  drawPdfTextBlock(ctx, item.productUrl, PDF_MARGIN_X + 154, y + 92, PDF_CONTENT_WIDTH - 172, {
    fontSize: 13,
    lineHeight: 18,
    color: "#5578b2",
    fontWeight: 500,
  });

  targetPage.cursorY += height + 12;
}

function drawPdfAssemblyStepCard(builder, step, threeViews) {
  const page = getCurrentPdfPage(builder);
  const partsLabel = step.involvedParts
    .map((partId) => model.parts.find((part) => part.partId === partId)?.name ?? partId)
    .join(" / ");
  const bodyHeight = measurePdfTextHeight(page.ctx, step.description, PDF_CONTENT_WIDTH - 48, 16, 24);
  const cautionHeight = step.cautionNotes
    ? measurePdfTextHeight(page.ctx, step.cautionNotes, PDF_CONTENT_WIDTH - 80, 15, 22, 600)
    : 0;
  const partsHeight = measurePdfTextHeight(page.ctx, partsLabel, PDF_CONTENT_WIDTH - 48, 15, 22, 600);
  const height =
    110 +
    bodyHeight +
    partsHeight +
    (step.cautionNotes ? cautionHeight + 24 : 0) +
    PDF_STEP_VIEW_SECTION_GAP +
    PDF_STEP_VIEW_CARD_HEIGHT;
  const targetPage = ensurePdfSpace(builder, height + 10);
  const { ctx } = targetPage;
  const y = targetPage.cursorY;

  fillPdfRoundedRect(ctx, PDF_MARGIN_X, y, PDF_CONTENT_WIDTH, height, 22, PDF_SURFACE_COLOR, PDF_BORDER_COLOR);
  fillPdfRoundedRect(ctx, PDF_MARGIN_X + 20, y + 18, 90, 34, 17, "#eaf1ff", "#bfd3ff");
  ctx.fillStyle = PDF_ACCENT_COLOR;
  setPdfFont(ctx, 15, 700);
  ctx.fillText(`手順 ${step.stepNumber}`, PDF_MARGIN_X + 36, y + 28);

  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 24, 700);
  ctx.fillText(step.title, PDF_MARGIN_X + 132, y + 20);

  let cursorY = drawPdfTextBlock(ctx, step.description, PDF_MARGIN_X + 24, y + 64, PDF_CONTENT_WIDTH - 48, {
    fontSize: 16,
    lineHeight: 24,
    color: PDF_MUTED_COLOR,
  });

  if (step.cautionNotes) {
    fillPdfRoundedRect(
      ctx,
      PDF_MARGIN_X + 24,
      cursorY + 8,
      PDF_CONTENT_WIDTH - 48,
      cautionHeight + 24,
      18,
      PDF_WARNING_COLOR,
      PDF_WARNING_BORDER_COLOR,
    );
    cursorY = drawPdfTextBlock(ctx, `注意: ${step.cautionNotes}`, PDF_MARGIN_X + 40, cursorY + 20, PDF_CONTENT_WIDTH - 80, {
      fontSize: 15,
      lineHeight: 22,
      color: "#8a5c2a",
      fontWeight: 600,
    });
  }

  drawPdfTextBlock(ctx, `対象部材: ${partsLabel}`, PDF_MARGIN_X + 24, cursorY + 18, PDF_CONTENT_WIDTH - 48, {
    fontSize: 15,
    lineHeight: 22,
    color: PDF_TEXT_COLOR,
    fontWeight: 600,
  });

  const partsBottom =
    cursorY + 18 + measurePdfTextHeight(ctx, partsLabel, PDF_CONTENT_WIDTH - 48, 15, 22, 600);
  drawPdfThreeViewRow(ctx, threeViews, {
    x: PDF_MARGIN_X + 24,
    y: partsBottom + PDF_STEP_VIEW_SECTION_GAP,
    totalWidth: PDF_CONTENT_WIDTH - 48,
    gap: PDF_STEP_VIEW_CARD_GAP,
    cardHeight: PDF_STEP_VIEW_CARD_HEIGHT,
    imageTop: PDF_STEP_VIEW_IMAGE_TOP,
    imageHeight: PDF_STEP_VIEW_IMAGE_HEIGHT,
    imagePaddingX: PDF_STEP_VIEW_IMAGE_PADDING_X,
    titleFontSize: 16,
    subtitleFontSize: 11,
  });

  targetPage.cursorY += height + 12;
}

function drawPdfPartBuildCard(builder, buildData) {
  const page = getCurrentPdfPage(builder);
  const overviewHeight = measurePdfTextHeight(page.ctx, buildData.overview, PDF_CONTENT_WIDTH - 48, 16, 24);
  const materialsHeight = measurePdfTextHeight(page.ctx, `材料: ${buildData.materials.join(" / ")}`, PDF_CONTENT_WIDTH - 48, 15, 22);
  const toolsHeight = measurePdfTextHeight(page.ctx, `工具: ${buildData.tools.join(" / ")}`, PDF_CONTENT_WIDTH - 48, 15, 22);
  const stepsHeight = buildData.steps.reduce((total, step) => {
    return (
      total +
      Math.max(
        38,
        measurePdfTextHeight(
          page.ctx,
          `${step.title}: ${step.description}`,
          PDF_CONTENT_WIDTH - 102,
          15,
          22,
        ) + 8,
      ) +
      10
    );
  }, 0);
  const notesText = `補足: ${buildData.notes.join(" / ")}`;
  const notesHeight = measurePdfTextHeight(page.ctx, notesText, PDF_CONTENT_WIDTH - 76, 14, 20, 600);
  const height = 176 + overviewHeight + materialsHeight + toolsHeight + stepsHeight + notesHeight;
  const targetPage = ensurePdfSpace(builder, height + 10);
  const { ctx } = targetPage;
  const y = targetPage.cursorY;

  fillPdfRoundedRect(ctx, PDF_MARGIN_X, y, PDF_CONTENT_WIDTH, height, 24, "#ffffff", PDF_BORDER_COLOR);
  ctx.fillStyle = PDF_TEXT_COLOR;
  setPdfFont(ctx, 24, 700);
  ctx.fillText(buildData.title, PDF_MARGIN_X + 24, y + 18);

  let cursorY = drawPdfTextBlock(ctx, buildData.overview, PDF_MARGIN_X + 24, y + 58, PDF_CONTENT_WIDTH - 48, {
    fontSize: 16,
    lineHeight: 24,
    color: PDF_MUTED_COLOR,
  });

  cursorY = drawPdfTextBlock(ctx, `材料: ${buildData.materials.join(" / ")}`, PDF_MARGIN_X + 24, cursorY + 16, PDF_CONTENT_WIDTH - 48, {
    fontSize: 15,
    lineHeight: 22,
    color: PDF_TEXT_COLOR,
    fontWeight: 600,
  });

  cursorY = drawPdfTextBlock(ctx, `工具: ${buildData.tools.join(" / ")}`, PDF_MARGIN_X + 24, cursorY + 10, PDF_CONTENT_WIDTH - 48, {
    fontSize: 15,
    lineHeight: 22,
    color: PDF_TEXT_COLOR,
    fontWeight: 600,
  });

  cursorY += 14;
  buildData.steps.forEach((step, index) => {
    fillPdfRoundedRect(ctx, PDF_MARGIN_X + 24, cursorY, 38, 38, 19, "#eaf1ff", "#bfd3ff");
    ctx.fillStyle = PDF_ACCENT_COLOR;
    setPdfFont(ctx, 16, 700);
    ctx.fillText(String(index + 1), PDF_MARGIN_X + 38, cursorY + 10);
    cursorY = drawPdfTextBlock(ctx, `${step.title}: ${step.description}`, PDF_MARGIN_X + 78, cursorY + 4, PDF_CONTENT_WIDTH - 102, {
      fontSize: 15,
      lineHeight: 22,
      color: PDF_MUTED_COLOR,
    });
    cursorY += 10;
  });

  fillPdfRoundedRect(ctx, PDF_MARGIN_X + 24, cursorY + 4, PDF_CONTENT_WIDTH - 48, notesHeight + 24, 18, PDF_WARNING_COLOR, PDF_WARNING_BORDER_COLOR);
  drawPdfTextBlock(ctx, notesText, PDF_MARGIN_X + 38, cursorY + 18, PDF_CONTENT_WIDTH - 76, {
    fontSize: 14,
    lineHeight: 20,
    color: "#8a5c2a",
    fontWeight: 600,
  });

  targetPage.cursorY += height + 12;
};

buildPdfPagesForStaticApp = function () {
  const builder = {
    pages: [],
    exportDateLabel: formatPdfDateLabel(),
  };
  const threeViews = createPdfThreeViewCanvases();

  createPdfPage(builder);
  drawPdfHero(builder, threeViews);

  drawPdfSectionHeading(builder, "部材一覧", "部材ごとの役割、材種、寸法、および仕上げ時の注意点をまとめています。");
  model.parts.forEach((part) => drawPdfPartCard(builder, part));

  drawPdfSectionHeading(builder, "購入部材", "ホームセンターやECで手配する想定の購入部材リストです。");
  assembly.purchaseItems.forEach((item) => drawPdfPurchaseCard(builder, item));

  drawPdfSectionHeading(builder, "組み立て手順", "工程順に必要な注意事項と対象部材を並べています。");
  assembly.steps.forEach((step) => drawPdfAssemblyStepCard(builder, step, threeViews));

  drawPdfSectionHeading(builder, "部材別の詳細作成手順", "各部材の切り出しから仮組み確認までを個別に確認できます。");
  Object.values(partBuildByPartId).forEach((buildData) => drawPdfPartBuildCard(builder, buildData));

  return builder.pages.map((page) => page.canvas);
};

function dataUrlToPdfBytes(dataUrl) {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function encodePdfText(text) {
  return new TextEncoder().encode(text);
}

function concatPdfBytes(chunks) {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(totalLength);
  let offset = 0;

  chunks.forEach((chunk) => {
    bytes.set(chunk, offset);
    offset += chunk.length;
  });

  return bytes;
}

function clonePdfArrayBuffer(chunk) {
  const buffer = new ArrayBuffer(chunk.byteLength);
  new Uint8Array(buffer).set(chunk);
  return buffer;
}

function createPdfBlobFromCanvases(canvases) {
  const pageCount = canvases.length;
  const totalObjects = 2 + pageCount * 3;
  const objectBodies = new Array(totalObjects + 1);
  const pageObjectIds = [];

  for (let index = 0; index < pageCount; index += 1) {
    const canvas = canvases[index];
    const jpegBytes = dataUrlToPdfBytes(canvas.toDataURL("image/jpeg", 0.94));
    const imageObjectId = 3 + index * 3;
    const contentObjectId = imageObjectId + 1;
    const pageObjectId = imageObjectId + 2;
    pageObjectIds.push(pageObjectId);

    objectBodies[imageObjectId] = concatPdfBytes([
      encodePdfText(
        `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
      ),
      jpegBytes,
      encodePdfText("\nendstream"),
    ]);

    const contentStream = encodePdfText(
      `q\n${PDF_PAGE_WIDTH_PT} 0 0 ${PDF_PAGE_HEIGHT_PT} 0 0 cm\n/Im${index} Do\nQ\n`,
    );
    objectBodies[contentObjectId] = concatPdfBytes([
      encodePdfText(`<< /Length ${contentStream.length} >>\nstream\n`),
      contentStream,
      encodePdfText("endstream"),
    ]);

    objectBodies[pageObjectId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_WIDTH_PT} ${PDF_PAGE_HEIGHT_PT}] /Resources << /XObject << /Im${index} ${imageObjectId} 0 R >> >> /Contents ${contentObjectId} 0 R >>`;
  }

  objectBodies[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objectBodies[2] = `<< /Type /Pages /Count ${pageCount} /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] >>`;

  const header = concatPdfBytes([
    encodePdfText("%PDF-1.4\n%"),
    new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]),
    encodePdfText("\n"),
  ]);
  const chunks = [header];
  const offsets = new Array(totalObjects + 1).fill(0);
  let currentOffset = header.length;

  for (let objectId = 1; objectId <= totalObjects; objectId += 1) {
    const body = objectBodies[objectId];
    if (!body) {
      continue;
    }

    offsets[objectId] = currentOffset;
    const bodyBytes = typeof body === "string" ? encodePdfText(body) : body;
    const objectBytes = concatPdfBytes([
      encodePdfText(`${objectId} 0 obj\n`),
      bodyBytes,
      encodePdfText("\nendobj\n"),
    ]);
    chunks.push(objectBytes);
    currentOffset += objectBytes.length;
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let objectId = 1; objectId <= totalObjects; objectId += 1) {
    xref += `${String(offsets[objectId]).padStart(10, "0")} 00000 n \n`;
  }

  chunks.push(
    encodePdfText(
      `${xref}trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`,
    ),
  );

  return new Blob(chunks.map(clonePdfArrayBuffer), { type: "application/pdf" });
}

function sanitizePdfFileName(value) {
  return String(value).replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_");
}

function downloadPdfBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportAssemblyManualPdfForStaticApp() {
  const pages = buildPdfPagesForStaticApp();
  const pdfBlob = createPdfBlobFromCanvases(pages);
  const fileName = `${sanitizePdfFileName(state.session.title)}_v${model.versionNumber}_manual.pdf`;
  downloadPdfBlob(pdfBlob, fileName);
}

renderHeader = function () {
  return `
    <header class="app-header panel">
      <div class="app-header-left">
        <div class="brand-mark">CM</div>
        <div>
          <div class="brand-kicker">yumegumi Agent</div>
          <h1 class="brand-title">${escapeHtml(state.session.title)}</h1>
        </div>
      </div>
      <div class="app-header-center">
        <div class="meta-chip">
          <span class="meta-chip-label">モデル</span>
          <strong>${escapeHtml(model.title)}</strong>
        </div>
        <div class="meta-chip ${state.session.safetyStatus === "warning" ? "meta-chip-warning" : "meta-chip-safe"}">
          <span class="meta-chip-label">安全性</span>
          <strong>${escapeHtml(renderSafetyLabel(state.session.safetyStatus))}</strong>
        </div>
        <div class="meta-chip">
          <span class="meta-chip-label">保存状態</span>
          <strong>${escapeHtml(state.session.saveState)}</strong>
        </div>
      </div>
      <div class="app-header-actions">
        <button type="button" class="button button-ghost">履歴を開く</button>
        <button type="button" class="button button-secondary">共有リンク</button>
        <button
          type="button"
          class="button button-primary"
          data-export-pdf="true"
          ${state.isExportingPdf ? "disabled" : ""}
        >
          ${state.isExportingPdf ? "PDF出力中..." : "手順書PDF出力"}
        </button>
      </div>
    </header>
  `;
};

renderImageAssist = function () {
  const selectedImage = state.imageCandidates.find((candidate) => candidate.id === state.selectedImageId);
  const historyImages = state.imageCandidates.filter((candidate) => candidate.id !== selectedImage?.id);

  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">モデルイメージ作成</h2>
          <p class="section-subtitle">現在の生成画像を大きく表示し、右側の履歴から過去案へ切り替えできます。</p>
        </div>
      </header>
      ${
        selectedImage
          ? `
            <div class="image-assist-layout">
              <article class="image-selected-card image-selected-card-hero">
                <img src="${selectedImage.imageUrl}" alt="${escapeHtml(selectedImage.promptSummary)}" />
                <div class="image-selected-meta">
                  <strong>${escapeHtml(selectedImage.promptSummary)}</strong>
                  <p class="helper-text">${escapeHtml(selectedImage.createdAt)}</p>
                </div>
              </article>
              <aside class="image-history-rail">
                <div class="image-history-rail-header">
                  <strong>履歴</strong>
                  <span>${state.imageCandidates.length}件</span>
                </div>
                <div class="image-history-rail-list">
                  <button type="button" class="image-rail-item image-rail-item-current" data-select-image="${selectedImage.id}">
                    <img src="${selectedImage.imageUrl}" alt="${escapeHtml(selectedImage.promptSummary)}" />
                    <div class="image-rail-copy">
                      <strong>現在の案</strong>
                      <span>${escapeHtml(selectedImage.createdAt)}</span>
                    </div>
                  </button>
                  ${historyImages
                    .map(
                      (image) => `
                        <button type="button" class="image-rail-item" data-select-image="${image.id}">
                          <img src="${image.imageUrl}" alt="${escapeHtml(image.promptSummary)}" />
                          <div class="image-rail-copy">
                            <strong>${escapeHtml(image.promptSummary)}</strong>
                            <span>${escapeHtml(image.createdAt)}</span>
                          </div>
                        </button>
                      `,
                    )
                    .join("")}
                </div>
              </aside>
            </div>
          `
          : `<div class="empty-state"><strong>画像がありません</strong><p>チャットから指示を送ると生成画像がここに表示されます。</p></div>`
      }
    </section>
  `;
};

renderStatusStrip = function () {
  const flowMarkup = state.runHistory
    .map((run, index) => {
      return `
        <article class="model-status-flow-item">
          <div class="model-status-flow-marker">
            <span class="model-status-flow-dot model-status-flow-dot-${run.status}"></span>
            ${index < state.runHistory.length - 1 ? `<span class="model-status-flow-line"></span>` : ""}
          </div>
          <div class="model-status-flow-body">
            <div class="model-status-flow-row">
              <strong>${escapeHtml(run.label)}</strong>
              <span class="status-pill status-pill-${run.status}">${escapeHtml(renderRunStatusLabel(run.status))}</span>
            </div>
            <div class="model-status-flow-meta">
              <span>${escapeHtml(run.agent)}</span>
              <span>${escapeHtml(formatRunTime(run))}</span>
            </div>
            <p>${escapeHtml(run.summary)}</p>
            ${run.detail ? `<span class="model-status-flow-detail">${escapeHtml(run.detail)}</span>` : ""}
          </div>
        </article>
      `;
    })
    .join("");

  return `
    <section class="model-status-strip ${state.isRunTimelineOpen ? "model-status-strip-open" : ""}">
      <div class="model-status-head">
        <div class="model-status-main">
          <span class="status-pill status-pill-${state.currentRun.status}">${escapeHtml(renderRunStatusLabel(state.currentRun.status))}</span>
          <div>
            <strong>${escapeHtml(state.currentRun.label)}</strong>
            <p>${escapeHtml(state.currentRun.summary)}</p>
          </div>
        </div>
        <div class="model-status-meta">
          <span>${escapeHtml(state.currentRun.agent)}</span>
          <span>${escapeHtml(formatRunTime(state.currentRun))}</span>
        </div>
        <button
          type="button"
          class="model-status-toggle ${state.isRunTimelineOpen ? "model-status-toggle-open" : ""}"
          data-toggle-run-flow="true"
          aria-expanded="${state.isRunTimelineOpen ? "true" : "false"}"
          aria-label="${state.isRunTimelineOpen ? "進捗一覧を閉じる" : "進捗一覧を開く"}"
        >
          ▽
        </button>
      </div>
      ${state.isRunTimelineOpen ? `<div class="model-status-flow">${flowMarkup}</div>` : ""}
    </section>
  `;
};

renderViewerControls = function (viewerKey, viewerState) {
  return `
    <div class="obj-viewer-controls">
      <button
        type="button"
        class="obj-viewer-toggle-button ${viewerState.mode === "finish" ? "obj-viewer-toggle-button-active" : ""}"
        data-toggle-finish="true"
        data-viewer-key="${viewerKey}"
      >
        ${viewerState.mode === "finish" ? "仕上げ表示: ON" : "仕上げ表示: OFF"}
      </button>
      <button
        type="button"
        class="obj-viewer-toggle-button ${viewerState.showDimensions ? "obj-viewer-toggle-button-active" : ""}"
        data-toggle-dimensions="true"
        data-viewer-key="${viewerKey}"
      >
        ${viewerState.showDimensions ? "寸法表示: ON" : "寸法表示: OFF"}
      </button>
    </div>
  `;
};

renderModelViewer = function () {
  const viewerState = state.mainViewerState;

  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">3Dモデル確認</h2>
          <p class="section-subtitle">仕上げ表示と寸法表示を切り替えて確認できます。</p>
        </div>
      </header>
      <div class="viewer-stage ${viewerState.mode === "finish" ? "viewer-stage-finish" : ""} obj-viewer-stage">
        ${renderViewerControls("model", viewerState)}
        <canvas id="model-obj-canvas" class="obj-viewer-canvas"></canvas>
        <div class="obj-viewer-overlay">
          <strong>${escapeHtml(model.objUrl)}</strong>
          <span>ドラッグで回転 / Shift+ドラッグで移動 / ホイールでズーム${viewerState.mode === "finish" ? " / Tri-Planar仕上げ" : ""}</span>
        </div>
      </div>
      <div class="viewer-summary-grid">
        <div class="viewer-summary viewer-summary-emphasis">
          <span class="meta-label">コンセプト</span>
          <strong>${escapeHtml(model.summaryParams.concept)}</strong>
        </div>
        <div class="viewer-summary viewer-summary-emphasis">
          <span class="meta-label">サイズ</span>
          <strong>${model.summaryParams.width} x ${model.summaryParams.height} x ${model.summaryParams.depth} mm</strong>
        </div>
        <div class="viewer-summary viewer-summary-emphasis">
          <span class="meta-label">OBJソース</span>
          <strong>埋め込みキューブOBJ</strong>
        </div>
      </div>
    </section>
  `;
};

renderStepPreview = function (step) {
  const viewerState = getAssemblyViewerState(step.stepNumber);
  const viewerKey = `step-${step.stepNumber}`;

  return `
    <div class="viewer-stage ${viewerState.mode === "finish" ? "viewer-stage-finish" : ""} obj-viewer-stage assembly-step-viewer">
      ${renderViewerControls(viewerKey, viewerState)}
      <canvas class="obj-viewer-canvas" data-step-preview-canvas="${step.stepNumber}"></canvas>
      <div class="obj-viewer-overlay">
        <strong>手順 ${step.stepNumber}</strong>
        <span>ドラッグで回転 / Shift+ドラッグで移動 / ホイールでズーム${viewerState.mode === "finish" ? " / Tri-Planar仕上げ" : ""}</span>
      </div>
    </div>
  `;
};

renderAssemblyPanel = function () {
  const selectedPart = getSelectedPart();
  const buildData = selectedPart ? partBuildByPartId[selectedPart.partId] : null;

  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">手順確認</h2>
          <p class="section-subtitle">各手順で3Dモデルを確認しながら作業できます。</p>
        </div>
      </header>

      <div class="assembly-section">
        <h3>購入部材一覧</h3>
        <div class="purchase-grid">
          ${assembly.purchaseItems
            .map(
              (item) => `
                <a class="purchase-card" href="${item.productUrl}" target="_blank" rel="noreferrer">
                  <img src="${item.imageUrl}" alt="${escapeHtml(item.name)}" />
                  <div>
                    <strong>${escapeHtml(item.name)}</strong>
                    <p>${escapeHtml(item.shopName)} / ${item.quantity}個</p>
                    <span>${escapeHtml(item.usage)}</span>
                  </div>
                </a>
              `,
            )
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <h3>手順一覧</h3>
        <div class="step-flow-list">
          ${assembly.steps
            .map((step) => {
              const selected = state.selectedAssemblyStep === step.stepNumber;
              return `
                <article class="step-card step-card-visual assembly-step-card ${selected ? "step-card-selected" : ""}">
                  <div class="assembly-step-head">
                    <div>
                      <div class="step-index">手順 ${step.stepNumber}</div>
                      <strong>${escapeHtml(step.title)}</strong>
                    </div>
                    <button
                      type="button"
                      class="button button-small ${selected ? "button-secondary" : "button-ghost"}"
                      data-select-step="${step.stepNumber}"
                      data-select-step-part="${step.involvedParts[0] ?? ""}"
                    >
                      ${selected ? "選択中" : "選択"}
                    </button>
                  </div>

                  <div class="assembly-step-layout">
                    ${renderStepPreview(step)}
                    <div class="assembly-step-copy">
                      <p>${escapeHtml(step.description)}</p>
                      ${
                        step.cautionNotes
                          ? `<div class="notice-box">注意: ${escapeHtml(step.cautionNotes)}</div>`
                          : ""
                      }
                      <div class="step-part-links">
                        ${step.involvedParts
                          .map((partId) => {
                            const part = model.parts.find((item) => item.partId === partId);
                            return `
                              <button
                                type="button"
                                class="chip ${state.selectedPartId === partId ? "chip-active" : ""}"
                                data-select-part="${partId}"
                              >
                                ${escapeHtml(part?.name ?? partId)}
                              </button>
                            `;
                          })
                          .join("")}
                      </div>
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <h3>選択中パーツの作成手順</h3>
        ${
          buildData
            ? `
              <div class="part-build-card">
                <strong>${escapeHtml(buildData.title)}</strong>
                <p>${escapeHtml(buildData.overview)}</p>
                <div class="part-build-meta">
                  <div>
                    <span class="meta-label">材料</span>
                    <ul>${buildData.materials.map((material) => `<li>${escapeHtml(material)}</li>`).join("")}</ul>
                  </div>
                  <div>
                    <span class="meta-label">工具</span>
                    <ul>${buildData.tools.map((tool) => `<li>${escapeHtml(tool)}</li>`).join("")}</ul>
                  </div>
                </div>
                <ol class="build-step-list">
                  ${buildData.steps
                    .map(
                      (step) => `
                        <li>
                          <strong>${escapeHtml(step.title)}</strong>
                          <p>${escapeHtml(step.description)}</p>
                        </li>
                      `,
                    )
                    .join("")}
                </ol>
                <div class="notice-box">
                  ${buildData.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}
                </div>
              </div>
            `
            : `<div class="empty-state"><strong>パーツを選択してください</strong><p>各手順のパーツチップを選ぶと、そのパーツの作成手順をここに表示します。</p></div>`
        }
      </div>
    </section>
  `;
};

renderConversationPanel = function (embedded = false) {
  return `
    <section class="${embedded ? "chat-thread-card chat-thread-card-embedded" : "panel section-card chat-thread-card"}">
      <div class="message-list chat-message-list chat-line-window">
        ${state.messages
          .map((message) => {
            const isUser = message.role === "user";
            const roleLabel = formatRoleLabel(message.role);
            const initial = getMessageInitial(message.role);
            return `
              <article class="chat-message-row chat-message-row-${message.role}">
                ${isUser ? "" : `<div class="chat-avatar chat-avatar-${message.role}">${initial}</div>`}
                <div class="chat-message-stack">
                  ${isUser ? "" : `<div class="chat-message-author">${escapeHtml(roleLabel)}</div>`}
                  <div class="message-bubble message-bubble-${message.role} chat-message-bubble">
                    <p>${escapeHtml(message.content)}</p>
                  </div>
                  <div class="message-meta chat-message-meta chat-message-meta-${message.role}">
                    <time>${escapeHtml(formatMessageTime(message.createdAt))}</time>
                  </div>
                </div>
                ${isUser ? `<div class="chat-avatar chat-avatar-${message.role}">${initial}</div>` : ""}
              </article>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
};

renderComposer = function (embedded = false) {
  return `
    <section class="${embedded ? "chat-composer-card chat-composer-card-embedded" : "panel section-card chat-composer-card"}">
      <div class="chat-input-surface ${state.dragActive ? "chat-input-surface-active" : ""}" id="prompt-input-surface">
        <textarea
          id="prompt-textarea"
          class="prompt-textarea chat-prompt-textarea"
          rows="2"
          placeholder="ここに指示を書いてください。画像はこの入力欄へドラッグ&ドロップできます。"
        >${escapeHtml(state.composerText)}</textarea>
      </div>
      <input id="image-file-input" type="file" accept="image/*" multiple hidden />
      ${
        state.uploadNames.length > 0
          ? `<div class="file-pill-row">${state.uploadNames.map((name) => `<span class="file-pill">${escapeHtml(name)}</span>`).join("")}</div>`
          : ""
      }
      <div class="composer-actions chat-composer-footer">
        <div class="chat-action-row">
          <button type="button" class="button chat-image-button" id="select-image-button" aria-label="画像を追加" title="画像を追加">
            <svg class="chat-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M5 7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path>
              <circle cx="9" cy="10" r="1.4" fill="currentColor"></circle>
              <path d="m8 16 3.1-3.1a1.2 1.2 0 0 1 1.7 0L16 16m-2.25-2.25 1.1-1.1a1.2 1.2 0 0 1 1.7 0L19 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path>
            </svg>
          </button>
          <button type="button" class="button button-primary chat-send-button" id="send-prompt-button" aria-label="送信" title="送信"><span class="chat-send-glyph" aria-hidden="true"></span></button>
        </div>
      </div>
    </section>
  `;
};

renderApp = function () {
  const tabContent =
    state.workspaceTab === "image"
      ? renderImageAssist()
      : state.workspaceTab === "model"
        ? `${renderStatusStrip()}${renderModelViewer()}`
        : renderAssemblyPanel();

  const root = document.getElementById("root");
  if (!root) return;

  root.innerHTML = `
    <div class="app-shell">
      ${renderHeader()}
      <main class="page-body">
        <div class="workspace-shell">
          <aside class="workspace-chat-sidebar">
            <section class="panel chat-shell-card">
              ${renderConversationPanel(true)}
              ${renderComposer(true)}
            </section>
          </aside>
          <section class="panel workspace-tabs-shell">
            <div class="workspace-tabbar">
              <button type="button" class="workspace-tab-button ${state.workspaceTab === "image" ? "workspace-tab-button-active" : ""}" data-workspace-tab="image">モデルイメージ作成</button>
              <button type="button" class="workspace-tab-button ${state.workspaceTab === "model" ? "workspace-tab-button-active" : ""}" data-workspace-tab="model">3Dモデル確認</button>
              <button type="button" class="workspace-tab-button ${state.workspaceTab === "steps" ? "workspace-tab-button-active" : ""}" data-workspace-tab="steps">手順確認</button>
            </div>
            <div class="workspace-tabbody">
              <div class="stack">
                ${tabContent}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  `;

  bindDomEvents();
  mountStaticObjViewer();
  mountAssemblyStepPreviews();
};

function drawPdfContainedImage(ctx, source, x, y, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / source.width, maxHeight / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  const offsetX = x + (maxWidth - width) / 2;
  const offsetY = y + (maxHeight - height) / 2;

  ctx.drawImage(source, offsetX, offsetY, width, height);
}

function drawPdfThreeViewRow(ctx, threeViews, options) {
  if (threeViews.length === 0) {
    return;
  }

  const viewWidth =
    (options.totalWidth - options.gap * (threeViews.length - 1)) / threeViews.length;

  threeViews.forEach((view, index) => {
    const x = options.x + index * (viewWidth + options.gap);
    const y = options.y;

    fillPdfRoundedRect(ctx, x, y, viewWidth, options.cardHeight, 24, "#ffffff", PDF_BORDER_COLOR);
    ctx.fillStyle = PDF_TEXT_COLOR;
    setPdfFont(ctx, options.titleFontSize, 700);
    ctx.fillText(view.label, x + 18, y + 16);
    ctx.fillStyle = PDF_MUTED_COLOR;
    setPdfFont(ctx, options.subtitleFontSize, 500);
    ctx.fillText(view.subtitle, x + 18, y + 46);
    drawPdfContainedImage(
      ctx,
      view.canvas,
      x + options.imagePaddingX,
      y + options.imageTop,
      viewWidth - options.imagePaddingX * 2,
      options.imageHeight,
    );
  });
}

function buildPdfPagesForStaticApp() {
  const builder = {
    pages: [],
    exportDateLabel: formatPdfDateLabel(),
  };
  const threeViews = createPdfThreeViewCanvases();

  createPdfPage(builder);
  drawPdfHero(builder, threeViews);

  drawPdfSectionHeading(builder, "部品一覧", "部品ごとの役割、材質、寸法を一覧で確認できます。");
  model.parts.forEach((part) => drawPdfPartCard(builder, part));

  drawPdfSectionHeading(builder, "購入部材", "ホームセンターなどで購入する材料と用途をまとめています。");
  assembly.purchaseItems.forEach((item) => drawPdfPurchaseCard(builder, item));

  drawPdfSectionHeading(builder, "組み立て手順", "工程順に必要な注意事項と対象部材を並べています。");
  assembly.steps.forEach((step) => drawPdfAssemblyStepCard(builder, step, threeViews));

  return builder.pages.map((page) => page.canvas);
}

renderAssemblyPanel = function () {
  return `
    <section class="panel section-card">
      <header class="section-header">
        <div>
          <h2 class="section-title">手順確認</h2>
          <p class="section-subtitle">工程ごとの3D表示と組み立て手順を確認できます</p>
        </div>
      </header>

      <div class="assembly-section">
        <h3>購入部材一覧</h3>
        <div class="purchase-grid">
          ${assembly.purchaseItems
            .map(
              (item) => `
                <a class="purchase-card" href="${item.productUrl}" target="_blank" rel="noreferrer">
                  <img src="${item.imageUrl}" alt="${escapeHtml(item.name)}" />
                  <div>
                    <strong>${escapeHtml(item.name)}</strong>
                    <p>${escapeHtml(item.shopName)} / ${item.quantity}点</p>
                    <span>${escapeHtml(item.usage)}</span>
                  </div>
                </a>
              `,
            )
            .join("")}
        </div>
      </div>

      <div class="assembly-section">
        <h3>組み立て手順</h3>
        <div class="step-flow-list">
          ${assembly.steps
            .map((step) => {
              const selected = state.selectedAssemblyStep === step.stepNumber;
              return `
                <article class="step-card step-card-visual assembly-step-card ${selected ? "step-card-selected" : ""}">
                  <div class="assembly-step-head">
                    <div>
                      <div class="step-index">手順 ${step.stepNumber}</div>
                      <strong>${escapeHtml(step.title)}</strong>
                    </div>
                    <button
                      type="button"
                      class="button button-small ${selected ? "button-secondary" : "button-ghost"}"
                      data-select-step="${step.stepNumber}"
                      data-select-step-part="${step.involvedParts[0] ?? ""}"
                    >
                      ${selected ? "選択中" : "選択"}
                    </button>
                  </div>

                  <div class="assembly-step-layout">
                    ${renderStepPreview(step)}
                    <div class="assembly-step-copy">
                      <p>${escapeHtml(step.description)}</p>
                      ${
                        step.cautionNotes
                          ? `<div class="notice-box">注意: ${escapeHtml(step.cautionNotes)}</div>`
                          : ""
                      }
                      <div class="step-part-links">
                        ${step.involvedParts
                          .map((partId) => {
                            const part = model.parts.find((item) => item.partId === partId);
                            return `
                              <button
                                type="button"
                                class="chip ${state.selectedPartId === partId ? "chip-active" : ""}"
                                data-select-part="${partId}"
                              >
                                ${escapeHtml(part?.name ?? partId)}
                              </button>
                            `;
                          })
                          .join("")}
                      </div>
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
      </div>
    </section>
  `;
};

drawPdfThreeViewRow = function (ctx, threeViews, options) {
  if (threeViews.length === 0) {
    return;
  }

  const viewWidth =
    (options.totalWidth - options.gap * (threeViews.length - 1)) / threeViews.length;

  threeViews.forEach((view, index) => {
    const x = options.x + index * (viewWidth + options.gap);
    const y = options.y;

    fillPdfRoundedRect(ctx, x, y, viewWidth, options.cardHeight, 24, "#ffffff", PDF_BORDER_COLOR);
    ctx.fillStyle = PDF_TEXT_COLOR;
    setPdfFont(ctx, options.titleFontSize, 700);
    ctx.fillText(view.label, x + 18, y + 16);
    ctx.fillStyle = PDF_MUTED_COLOR;
    setPdfFont(ctx, options.subtitleFontSize, 500);
    ctx.fillText(view.subtitle, x + 18, y + 46);
    drawPdfContainedImage(
      ctx,
      view.canvas,
      x + options.imagePaddingX,
      y + options.imageTop,
      viewWidth - options.imagePaddingX * 2,
      options.imageHeight,
    );
  });
};

buildPdfPagesForStaticApp = function () {
  const builder = {
    pages: [],
    exportDateLabel: formatPdfDateLabel(),
  };
  const threeViews = createPdfThreeViewCanvases();

  createPdfPage(builder);
  drawPdfHero(builder, threeViews);

  drawPdfSectionHeading(builder, "部品一覧", "部品ごとの役割、材質、寸法を一覧で確認できます。");
  model.parts.forEach((part) => drawPdfPartCard(builder, part));

  drawPdfSectionHeading(builder, "購入部材", "ホームセンターなどで購入する材料と用途をまとめています。");
  assembly.purchaseItems.forEach((item) => drawPdfPurchaseCard(builder, item));

  drawPdfSectionHeading(builder, "組み立て手順", "工程順に必要な注意事項と対象部材を並べています。");
  assembly.steps.forEach((step) => drawPdfAssemblyStepCard(builder, step, threeViews));

  return builder.pages.map((page) => page.canvas);
};

renderApp();
