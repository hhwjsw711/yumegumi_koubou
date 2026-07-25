import {
  buildPartMaterialAssignments,
  type MaterialPreset,
} from "../../domain/model/materialPresets";
import { resolveAssemblyStepPartEntries } from "../../domain/assembly/resolveAssemblyStepParts";
import { buildPartColorAssignments } from "../../domain/model/partColors";
import { formatMaterialLabel } from "../../domain/parts/formatMaterialLabel";
import type {
  AssemblyData,
  ModelDetail,
  Part,
  Session,
} from "../../types/api";
import {
  loadMaterialTextures,
  loadObjMeshFromUrl,
  type MaterialTextureMap,
} from "../model-viewer/objRenderAssets";
import {
  filterObjMeshByPartLabels,
  renderObjMesh,
  type ParsedObjMesh,
} from "../model-viewer/objViewerCore";

const PAGE_WIDTH = 1240;
const PAGE_HEIGHT = 1754;
const PAGE_WIDTH_PT = 595.28;
const PAGE_HEIGHT_PT = 841.89;
const MARGIN_X = 88;
const MARGIN_TOP = 96;
const MARGIN_BOTTOM = 88;
const CONTENT_BOTTOM = PAGE_HEIGHT - MARGIN_BOTTOM;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const FONT_FAMILY = "\"Microsoft YaHei\", \"PingFang SC\", \"Noto Sans SC\", \"Yu Gothic\", \"Hiragino Sans\", sans-serif";
const SECTION_GAP = 28;
const CARD_GAP = 18;
const TEXT_COLOR = "#1b2a3a";
const MUTED_COLOR = "#66768a";
const ACCENT_COLOR = "#2f67c7";
const BORDER_COLOR = "#d7e0ea";
const SURFACE_COLOR = "#f5f8fc";
const WARNING_COLOR = "#fef2e8";
const WARNING_BORDER_COLOR = "#efc089";
const STEP_VIEW_CARD_GAP = 12;
const STEP_PERSPECTIVE_CARD_HEIGHT = 310;
const STEP_PERSPECTIVE_IMAGE_TOP = 64;
const STEP_PERSPECTIVE_IMAGE_HEIGHT = 214;
const STEP_PERSPECTIVE_IMAGE_PADDING_X = 18;
const STEP_THREE_VIEW_CARD_HEIGHT = 248;
const STEP_THREE_VIEW_IMAGE_TOP = 56;
const STEP_THREE_VIEW_IMAGE_HEIGHT = 156;
const STEP_THREE_VIEW_IMAGE_PADDING_X = 10;
const STEP_VIEW_SECTION_GAP = 20;
const PART_CARD_COLUMN_GAP = 20;
const PART_CARD_ROW_GAP = 12;

type AssemblyManualPdfInput = {
  session: Session;
  model: ModelDetail;
  assemblyData: AssemblyData;
  selectedMaterialPreset: MaterialPreset;
};

type PageState = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cursorY: number;
  pageNumber: number;
};

type BuilderState = {
  pages: PageState[];
  session: Session;
  model: ModelDetail;
  exportDateLabel: string;
};

type ViewCanvas = {
  label: string;
  subtitle: string;
  canvas: HTMLCanvasElement;
};

type ThreeViewRenderAssets = {
  mesh: ParsedObjMesh;
  materialTextures: MaterialTextureMap;
  partMaterialAssignments: ReturnType<typeof buildPartMaterialAssignments>;
};

type TextStyle = {
  fontSize: number;
  lineHeight: number;
  color?: string;
  fontWeight?: number;
};

function setFont(
  ctx: CanvasRenderingContext2D,
  fontSize: number,
  fontWeight = 400,
) {
  ctx.font = `${fontWeight} ${fontSize}px ${FONT_FAMILY}`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  fontWeight = 400,
) {
  setFont(ctx, fontSize, fontWeight);

  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    if (!paragraph) {
      lines.push("");
      continue;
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
  }

  return lines;
}

function measureTextHeight(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
  fontWeight = 400,
) {
  return wrapText(ctx, text, maxWidth, fontSize, fontWeight).length * lineHeight;
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  style: TextStyle,
) {
  const {
    fontSize,
    lineHeight,
    color = TEXT_COLOR,
    fontWeight = 400,
  } = style;
  const lines = wrapText(ctx, text, maxWidth, fontSize, fontWeight);

  ctx.fillStyle = color;
  setFont(ctx, fontSize, fontWeight);
  ctx.textBaseline = "top";

  let cursorY = y;
  for (const line of lines) {
    ctx.fillText(line, x, cursorY);
    cursorY += lineHeight;
  }

  return cursorY;
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fillStyle: string,
  strokeStyle?: string,
) {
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

function drawContainedImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  x: number,
  y: number,
  maxWidth: number,
  maxHeight: number,
) {
  const scale = Math.min(maxWidth / source.width, maxHeight / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  const offsetX = x + (maxWidth - width) / 2;
  const offsetY = y + (maxHeight - height) / 2;

  ctx.drawImage(source, offsetX, offsetY, width, height);
}

function formatDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatDimensions(dimensions: Part["dimensions"]) {
  return `${dimensions.width} x ${dimensions.height} x ${dimensions.depth} mm`;
}

function createPage(builder: BuilderState) {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_WIDTH;
  canvas.height = PAGE_HEIGHT;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Failed to initialize PDF page canvas.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);

  ctx.fillStyle = ACCENT_COLOR;
  ctx.fillRect(0, 0, PAGE_WIDTH, 22);

  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, PAGE_HEIGHT - 66);
  ctx.lineTo(PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 66);
  ctx.stroke();

  ctx.fillStyle = MUTED_COLOR;
  setFont(ctx, 15, 600);
  ctx.textBaseline = "top";
  ctx.fillText("梦组工坊 组装说明书", MARGIN_X, 38);

  const pageNumber = builder.pages.length + 1;
  const versionLabel = `v${builder.model.versionNumber}`;
  const footerLabel = `Page ${pageNumber} / ${versionLabel}`;
  const footerWidth = ctx.measureText(footerLabel).width;
  ctx.fillText(footerLabel, PAGE_WIDTH - MARGIN_X - footerWidth, PAGE_HEIGHT - 50);

  const page = {
    canvas,
    ctx,
    cursorY: MARGIN_TOP,
    pageNumber,
  };

  builder.pages.push(page);
  return page;
}

function getCurrentPage(builder: BuilderState) {
  return builder.pages[builder.pages.length - 1] ?? createPage(builder);
}

function ensureSpace(builder: BuilderState, requiredHeight: number) {
  const current = getCurrentPage(builder);
  if (current.cursorY + requiredHeight <= CONTENT_BOTTOM) {
    return current;
  }

  return createPage(builder);
}

function measureSectionHeadingHeight(
  ctx: CanvasRenderingContext2D,
  subtitle: string,
) {
  return 38 + measureTextHeight(ctx, subtitle, CONTENT_WIDTH, 16, 24) + 20;
}

function drawSectionHeading(
  builder: BuilderState,
  title: string,
  subtitle: string,
  keepWithNextHeight = 0,
) {
  const currentPage = getCurrentPage(builder);
  const headingHeight = measureSectionHeadingHeight(currentPage.ctx, subtitle);
  const page = ensureSpace(builder, headingHeight + keepWithNextHeight);
  const { ctx } = page;

  ctx.fillStyle = TEXT_COLOR;
  setFont(ctx, 28, 700);
  ctx.textBaseline = "top";
  ctx.fillText(title, MARGIN_X, page.cursorY);

  page.cursorY = drawTextBlock(ctx, subtitle, MARGIN_X, page.cursorY + 38, CONTENT_WIDTH, {
    fontSize: 16,
    lineHeight: 24,
    color: MUTED_COLOR,
    fontWeight: 400,
  });
  page.cursorY += 20;
}

function drawHero(
  builder: BuilderState,
  completionViews: ViewCanvas[],
  threeViews: ViewCanvas[],
) {
  const page = getCurrentPage(builder);
  const { ctx } = page;
  const title = `${builder.session.title} 说明书`;

  ctx.fillStyle = "#5674ab";
  setFont(ctx, 18, 700);
  ctx.textBaseline = "top";
  ctx.fillText("yumegumi PDF", MARGIN_X, page.cursorY);

  page.cursorY += 34;
  ctx.fillStyle = TEXT_COLOR;
  setFont(ctx, 44, 700);
  ctx.fillText(title, MARGIN_X, page.cursorY);
  page.cursorY += 62;

  page.cursorY = drawTextBlock(
    ctx,
    `3D模型 v${builder.model.versionNumber} / PDF导出 ${builder.exportDateLabel}`,
    MARGIN_X,
    page.cursorY,
    CONTENT_WIDTH,
    {
      fontSize: 18,
      lineHeight: 28,
      color: MUTED_COLOR,
      fontWeight: 500,
    },
  );
  page.cursorY += 18;

  const chips = [
    `尺寸: ${builder.model.summaryParams.width} x ${builder.model.summaryParams.height} x ${builder.model.summaryParams.depth} mm`,
    `模型ID: ${builder.model.modelId}`,
  ];

  let chipX = MARGIN_X;
  let chipY = page.cursorY;
  for (const chip of chips) {
    setFont(ctx, 16, 600);
    const chipWidth = ctx.measureText(chip).width + 28;
    if (chipX + chipWidth > PAGE_WIDTH - MARGIN_X) {
      chipX = MARGIN_X;
      chipY += 52;
    }

    fillRoundedRect(ctx, chipX, chipY, chipWidth, 38, 19, SURFACE_COLOR, BORDER_COLOR);
    ctx.fillStyle = TEXT_COLOR;
    ctx.fillText(chip, chipX + 14, chipY + 10);
    chipX += chipWidth + 10;
  }

  page.cursorY = chipY + 58;

  drawSectionHeading(
    builder,
    "完成图像",
    "可从侧面 / 顶部 / 正面查看完成效果。",
  );

  const completionCardHeight = 342;
  const completionPage = ensureSpace(builder, completionCardHeight + 24);
  drawThreeViewRow(completionPage.ctx, completionViews, {
    x: MARGIN_X,
    y: completionPage.cursorY,
    totalWidth: CONTENT_WIDTH,
    gap: CARD_GAP,
    cardHeight: completionCardHeight,
    imageTop: 78,
    imageHeight: 232,
    imagePaddingX: 16,
    titleFontSize: 20,
    subtitleFontSize: 14,
  });

  completionPage.cursorY += completionCardHeight + SECTION_GAP;

  drawSectionHeading(builder, "三视图", "从侧面 / 顶部 / 正面查看的带尺寸图纸。");

  const viewCardHeight = 334;
  const viewPage = ensureSpace(builder, viewCardHeight + 24);
  drawThreeViewRow(viewPage.ctx, threeViews, {
    x: MARGIN_X,
    y: viewPage.cursorY,
    totalWidth: CONTENT_WIDTH,
    gap: CARD_GAP,
    cardHeight: viewCardHeight,
    imageTop: 78,
    imageHeight: 228,
    imagePaddingX: 14,
    titleFontSize: 20,
    subtitleFontSize: 14,
  });

  viewPage.cursorY += viewCardHeight + SECTION_GAP;
}

function drawSingleViewCard(
  ctx: CanvasRenderingContext2D,
  view: ViewCanvas,
  options: {
    x: number;
    y: number;
    width: number;
    cardHeight: number;
    imageTop: number;
    imageHeight: number;
    imagePaddingX: number;
    titleFontSize: number;
    subtitleFontSize: number;
  },
) {
  fillRoundedRect(
    ctx,
    options.x,
    options.y,
    options.width,
    options.cardHeight,
    24,
    "#ffffff",
    BORDER_COLOR,
  );
  ctx.fillStyle = TEXT_COLOR;
  setFont(ctx, options.titleFontSize, 700);
  ctx.fillText(view.label, options.x + 20, options.y + 16);
  ctx.fillStyle = MUTED_COLOR;
  setFont(ctx, options.subtitleFontSize, 500);
  ctx.fillText(view.subtitle, options.x + 20, options.y + 50);
  drawContainedImage(
    ctx,
    view.canvas,
    options.x + options.imagePaddingX,
    options.y + options.imageTop,
    options.width - options.imagePaddingX * 2,
    options.imageHeight,
  );
}

function drawThreeViewRow(
  ctx: CanvasRenderingContext2D,
  threeViews: ViewCanvas[],
  options: {
    x: number;
    y: number;
    totalWidth: number;
    gap: number;
    cardHeight: number;
    imageTop: number;
    imageHeight: number;
    imagePaddingX: number;
    titleFontSize: number;
    subtitleFontSize: number;
  },
) {
  if (threeViews.length === 0) {
    return;
  }

  const viewWidth =
    (options.totalWidth - options.gap * (threeViews.length - 1)) / threeViews.length;

  threeViews.forEach((view, index) => {
    const x = options.x + index * (viewWidth + options.gap);
    const y = options.y;

    fillRoundedRect(ctx, x, y, viewWidth, options.cardHeight, 24, "#ffffff", BORDER_COLOR);
    ctx.fillStyle = TEXT_COLOR;
    setFont(ctx, options.titleFontSize, 700);
    ctx.fillText(view.label, x + 18, y + 16);
    ctx.fillStyle = MUTED_COLOR;
    setFont(ctx, options.subtitleFontSize, 500);
    ctx.fillText(view.subtitle, x + 18, y + 46);
    drawContainedImage(
      ctx,
      view.canvas,
      x + options.imagePaddingX,
      y + options.imageTop,
      viewWidth - options.imagePaddingX * 2,
      options.imageHeight,
    );
  });
}

function measurePartCardHeight(
  ctx: CanvasRenderingContext2D,
  part: Part,
  cardWidth: number,
) {
  const nameHeight = measureTextHeight(
    ctx,
    part.name,
    cardWidth - 92,
    22,
    28,
    700,
  );
  const dimensionsHeight = measureTextHeight(
    ctx,
    formatDimensions(part.dimensions),
    cardWidth - 48,
    15,
    22,
    600,
  );
  const metaHeight = measureTextHeight(
    ctx,
    `材质 ${formatMaterialLabel(part.materialType)} / 数量 ${part.quantity ?? 1}`,
    cardWidth - 48,
    15,
    22,
    500,
  );

  return 20 + nameHeight + 12 + dimensionsHeight + 6 + metaHeight + 20;
}

function drawPartCard(
  ctx: CanvasRenderingContext2D,
  part: Part,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  fillRoundedRect(ctx, x, y, width, height, 22, SURFACE_COLOR, BORDER_COLOR);
  ctx.fillStyle = part.colorCode;
  ctx.beginPath();
  ctx.arc(x + 26, y + 28, 9, 0, Math.PI * 2);
  ctx.fill();

  const nameBottom = drawTextBlock(ctx, part.name, x + 46, y + 16, width - 72, {
    fontSize: 22,
    lineHeight: 28,
    color: TEXT_COLOR,
    fontWeight: 700,
  });

  const dimensionsBottom = drawTextBlock(
    ctx,
    formatDimensions(part.dimensions),
    x + 24,
    nameBottom + 12,
    width - 48,
    {
      fontSize: 15,
      lineHeight: 22,
      color: TEXT_COLOR,
      fontWeight: 600,
    },
  );

  drawTextBlock(
    ctx,
    `材质 ${formatMaterialLabel(part.materialType)} / 数量 ${part.quantity ?? 1}`,
    x + 24,
    dimensionsBottom + 6,
    width - 48,
    {
      fontSize: 15,
      lineHeight: 22,
      color: MUTED_COLOR,
      fontWeight: 500,
    },
  );
}

function drawPartGrid(builder: BuilderState, parts: Part[]) {
  const cardWidth = (CONTENT_WIDTH - PART_CARD_COLUMN_GAP) / 2;

  for (let index = 0; index < parts.length; index += 2) {
    const rowParts = parts.slice(index, index + 2);
    const page = getCurrentPage(builder);
    const rowHeight = Math.max(
      ...rowParts.map((part) => measurePartCardHeight(page.ctx, part, cardWidth)),
    );
    const targetPage = ensureSpace(builder, rowHeight + PART_CARD_ROW_GAP);
    const y = targetPage.cursorY;

    rowParts.forEach((part, columnIndex) => {
      const x = MARGIN_X + columnIndex * (cardWidth + PART_CARD_COLUMN_GAP);
      drawPartCard(targetPage.ctx, part, x, y, cardWidth, rowHeight);
    });

    targetPage.cursorY += rowHeight + PART_CARD_ROW_GAP;
  }
}

function normalizeFastenerSize(size: string | undefined) {
  if (!size) {
    return null;
  }

  const normalized = size.trim().toLowerCase();
  if (normalized === "indoor" || normalized === "water-resistant") {
    return null;
  }

  return size;
}

function formatFastenerMeta(fastener: { size?: string; quantity: number }) {
  return [
    normalizeFastenerSize(fastener.size),
    `数量 ${fastener.quantity}`,
  ]
    .filter(Boolean)
    .join(" / ");
}

function measureFastenerCardHeight(
  ctx: CanvasRenderingContext2D,
  fastener: {
    name: string;
    size?: string;
    quantity: number;
    purpose?: string;
    note?: string;
  },
  cardWidth: number,
) {
  const bodyWidth = cardWidth - 48;
  const nameHeight = measureTextHeight(ctx, fastener.name, bodyWidth, 22, 28, 700);
  const metaHeight = measureTextHeight(ctx, formatFastenerMeta(fastener), bodyWidth, 15, 22, 600);
  const purposeHeight = fastener.purpose
    ? measureTextHeight(ctx, fastener.purpose, bodyWidth, 15, 22, 600)
    : 0;
  const noteHeight = fastener.note
    ? measureTextHeight(ctx, fastener.note, bodyWidth, 15, 22, 500)
    : 0;

  return (
    16 +
    nameHeight +
    8 +
    metaHeight +
    (fastener.purpose ? 8 + purposeHeight : 0) +
    (fastener.note ? 8 + noteHeight : 0) +
    16
  );
}

function drawFastenerCard(
  ctx: CanvasRenderingContext2D,
  fastener: {
    name: string;
    size?: string;
    quantity: number;
    purpose?: string;
    note?: string;
  },
  x: number,
  y: number,
  width: number,
  height: number,
) {
  fillRoundedRect(ctx, x, y, width, height, 22, SURFACE_COLOR, BORDER_COLOR);

  let cursorY = drawTextBlock(ctx, fastener.name, x + 24, y + 16, width - 48, {
    fontSize: 22,
    lineHeight: 28,
    color: TEXT_COLOR,
    fontWeight: 700,
  });

  cursorY = drawTextBlock(
    ctx,
    formatFastenerMeta(fastener),
    x + 24,
    cursorY + 8,
    width - 48,
    {
      fontSize: 15,
      lineHeight: 22,
      color: TEXT_COLOR,
      fontWeight: 600,
    },
  );

  if (fastener.purpose) {
    cursorY = drawTextBlock(ctx, fastener.purpose, x + 24, cursorY + 8, width - 48, {
      fontSize: 15,
      lineHeight: 22,
      color: TEXT_COLOR,
      fontWeight: 600,
    });
  }

  if (fastener.note) {
    drawTextBlock(ctx, fastener.note, x + 24, cursorY + 8, width - 48, {
      fontSize: 15,
      lineHeight: 22,
      color: MUTED_COLOR,
      fontWeight: 500,
    });
  }
}

function drawFastenerSummaryGrid(
  builder: BuilderState,
  fastenerSummary: NonNullable<AssemblyData["fastenerSummary"]>,
) {
  const cardWidth = (CONTENT_WIDTH - PART_CARD_COLUMN_GAP) / 2;

  for (let index = 0; index < fastenerSummary.length; index += 2) {
    const rowFasteners = fastenerSummary.slice(index, index + 2);
    const page = getCurrentPage(builder);
    const rowHeight = Math.max(
      ...rowFasteners.map((fastener) => measureFastenerCardHeight(page.ctx, fastener, cardWidth)),
    );
    const targetPage = ensureSpace(builder, rowHeight + PART_CARD_ROW_GAP);
    const y = targetPage.cursorY;

    rowFasteners.forEach((fastener, columnIndex) => {
      const x = MARGIN_X + columnIndex * (cardWidth + PART_CARD_COLUMN_GAP);
      drawFastenerCard(targetPage.ctx, fastener, x, y, cardWidth, rowHeight);
    });

    targetPage.cursorY += rowHeight + PART_CARD_ROW_GAP;
  }
}

function measureFirstPartGridRowHeight(
  ctx: CanvasRenderingContext2D,
  parts: Part[],
) {
  if (parts.length === 0) {
    return 0;
  }

  const cardWidth = (CONTENT_WIDTH - PART_CARD_COLUMN_GAP) / 2;
  const rowParts = parts.slice(0, 2);

  return (
    Math.max(...rowParts.map((part) => measurePartCardHeight(ctx, part, cardWidth))) +
    PART_CARD_ROW_GAP
  );
}

function measureFirstFastenerSummaryRowHeight(
  ctx: CanvasRenderingContext2D,
  fastenerSummary: NonNullable<AssemblyData["fastenerSummary"]>,
) {
  if (fastenerSummary.length === 0) {
    return 0;
  }

  const cardWidth = (CONTENT_WIDTH - PART_CARD_COLUMN_GAP) / 2;
  const rowFasteners = fastenerSummary.slice(0, 2);

  return (
    Math.max(
      ...rowFasteners.map((fastener) => measureFastenerCardHeight(ctx, fastener, cardWidth)),
    ) + PART_CARD_ROW_GAP
  );
}

function measureStepCardHeight(
  ctx: CanvasRenderingContext2D,
  body: string,
  caution: string | undefined,
  partsLabel: string,
  fasteners: AssemblyData["steps"][number]["fasteners"],
) {
  const bodyHeight = measureTextHeight(ctx, body, CONTENT_WIDTH - 48, 16, 24);
  const cautionHeight = caution
    ? measureTextHeight(ctx, caution, CONTENT_WIDTH - 80, 15, 22, 600)
    : 0;
  const partsText = `使用部件 ${partsLabel || "-"}`;
  const partsHeight = measureTextHeight(ctx, partsText, CONTENT_WIDTH - 48, 15, 22, 600);
  const fastenerCardWidth = CONTENT_WIDTH - 48;
  const fastenerBlockHeight =
    fasteners && fasteners.length > 0
      ? 30 +
        fasteners.reduce(
          (sum, fastener, index) =>
            sum +
            measureFastenerCardHeight(ctx, fastener, fastenerCardWidth) +
            (index < fasteners.length - 1 ? 10 : 0),
          0,
        )
      : 0;

  return (
    110 +
    bodyHeight +
    partsHeight +
    (caution ? cautionHeight + 24 : 0) +
    fastenerBlockHeight +
    STEP_VIEW_SECTION_GAP +
    STEP_PERSPECTIVE_CARD_HEIGHT +
    16 +
    STEP_THREE_VIEW_CARD_HEIGHT
  );
}

function drawAssemblyStepCard(
  builder: BuilderState,
  step: AssemblyData["steps"][number],
  model: ModelDetail,
  perspectiveView: ViewCanvas,
  threeViews: ViewCanvas[],
) {
  const page = getCurrentPage(builder);
  const partsLabel = resolveAssemblyStepPartEntries(step, model.parts)
    .map((entry) => entry.label)
    .join(" / ");
  const height = measureStepCardHeight(
    page.ctx,
    step.description,
    step.cautionNotes,
    partsLabel,
    step.fasteners,
  );
  const targetPage = ensureSpace(builder, height + 10);
  const { ctx } = targetPage;
  const y = targetPage.cursorY;

  fillRoundedRect(ctx, MARGIN_X, y, CONTENT_WIDTH, height, 22, SURFACE_COLOR, BORDER_COLOR);
  fillRoundedRect(ctx, MARGIN_X + 20, y + 18, 90, 34, 17, "#eaf1ff", "#bfd3ff");
  ctx.fillStyle = ACCENT_COLOR;
  setFont(ctx, 15, 700);
  ctx.fillText(`步骤 ${step.stepNumber}`, MARGIN_X + 36, y + 28);

  ctx.fillStyle = TEXT_COLOR;
  setFont(ctx, 24, 700);
  ctx.fillText(step.title, MARGIN_X + 132, y + 20);

  let cursorY = drawTextBlock(ctx, step.description, MARGIN_X + 24, y + 64, CONTENT_WIDTH - 48, {
    fontSize: 16,
    lineHeight: 24,
    color: MUTED_COLOR,
  });

  if (step.cautionNotes) {
    fillRoundedRect(
      ctx,
      MARGIN_X + 24,
      cursorY + 8,
      CONTENT_WIDTH - 48,
      measureTextHeight(ctx, step.cautionNotes, CONTENT_WIDTH - 80, 15, 22, 600) + 24,
      18,
      WARNING_COLOR,
      WARNING_BORDER_COLOR,
    );
    cursorY = drawTextBlock(
      ctx,
      `注意 ${step.cautionNotes}`,
      MARGIN_X + 40,
      cursorY + 20,
      CONTENT_WIDTH - 80,
      {
        fontSize: 15,
        lineHeight: 22,
        color: "#8a5c2a",
        fontWeight: 600,
      },
    );
  }

  drawTextBlock(
    ctx,
    `使用部件 ${partsLabel || "-"}`,
    MARGIN_X + 24,
    cursorY + 18,
    CONTENT_WIDTH - 48,
    {
      fontSize: 15,
      lineHeight: 22,
      color: TEXT_COLOR,
      fontWeight: 600,
    },
  );

  let contentBottom =
    cursorY +
    18 +
    measureTextHeight(
      ctx,
      `使用部件 ${partsLabel || "-"}`,
      CONTENT_WIDTH - 48,
      15,
      22,
      600,
    );

  if (step.fasteners && step.fasteners.length > 0) {
    ctx.fillStyle = TEXT_COLOR;
    setFont(ctx, 16, 700);
    ctx.fillText("连接部件", MARGIN_X + 24, contentBottom + 18);

    let fastenerY = contentBottom + 48;
    step.fasteners.forEach((fastener) => {
      const fastenerHeight = measureFastenerCardHeight(ctx, fastener, CONTENT_WIDTH - 48);
      drawFastenerCard(
        ctx,
        fastener,
        MARGIN_X + 24,
        fastenerY,
        CONTENT_WIDTH - 48,
        fastenerHeight,
      );
      fastenerY += fastenerHeight + 10;
    });

    contentBottom = fastenerY - 10;
  }

  drawSingleViewCard(ctx, perspectiveView, {
    x: MARGIN_X + 24,
    y: contentBottom + STEP_VIEW_SECTION_GAP,
    width: CONTENT_WIDTH - 48,
    cardHeight: STEP_PERSPECTIVE_CARD_HEIGHT,
    imageTop: STEP_PERSPECTIVE_IMAGE_TOP,
    imageHeight: STEP_PERSPECTIVE_IMAGE_HEIGHT,
    imagePaddingX: STEP_PERSPECTIVE_IMAGE_PADDING_X,
    titleFontSize: 18,
    subtitleFontSize: 12,
  });
  drawThreeViewRow(ctx, threeViews, {
    x: MARGIN_X + 24,
    y: contentBottom + STEP_VIEW_SECTION_GAP + STEP_PERSPECTIVE_CARD_HEIGHT + 16,
    totalWidth: CONTENT_WIDTH - 48,
    gap: STEP_VIEW_CARD_GAP,
    cardHeight: STEP_THREE_VIEW_CARD_HEIGHT,
    imageTop: STEP_THREE_VIEW_IMAGE_TOP,
    imageHeight: STEP_THREE_VIEW_IMAGE_HEIGHT,
    imagePaddingX: STEP_THREE_VIEW_IMAGE_PADDING_X,
    titleFontSize: 15,
    subtitleFontSize: 10,
  });

  targetPage.cursorY += height + 12;
}

function measureAssemblyStepBlockHeight(
  ctx: CanvasRenderingContext2D,
  step: AssemblyData["steps"][number],
  model: ModelDetail,
) {
  const partsLabel = resolveAssemblyStepPartEntries(step, model.parts)
    .map((entry) => entry.label)
    .join(" / ");

  return (
    measureStepCardHeight(ctx, step.description, step.cautionNotes, partsLabel, step.fasteners) +
    10
  );
}

async function loadThreeViewRenderAssets(model: ModelDetail): Promise<ThreeViewRenderAssets> {
  const [{ mesh }, materialTextures] = await Promise.all([
    loadObjMeshFromUrl(model.objUrl),
    loadMaterialTextures(),
  ]);

  return {
    mesh,
    materialTextures,
    partMaterialAssignments: buildPartMaterialAssignments(model.parts),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

const PDF_CAMERA_DISTANCE = 4.2;
const PDF_NEAR_CLIP_PADDING = 0.35;

function rotatePdfPoint(
  point: ParsedObjMesh["vertices"][number],
  rotationX: number,
  rotationY: number,
) {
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

function projectPdfPoint(
  point: ReturnType<typeof rotatePdfPoint>,
  width: number,
  height: number,
  zoom: number,
  projectionMode: "orthographic" | "perspective",
) {
  if (projectionMode === "orthographic") {
    const scale = Math.min(width, height) * 0.4 * zoom;
    return {
      x: width / 2 + point.x * scale,
      y: height / 2 - point.z * scale,
    };
  }

  const perspective =
    (Math.min(width, height) * 0.72 * zoom) /
    Math.max(PDF_NEAR_CLIP_PADDING, PDF_CAMERA_DISTANCE - point.y);

  return {
    x: width / 2 + point.x * perspective,
    y: height / 2 - point.z * perspective,
  };
}

function resolveProjectedSpan(
  mesh: ParsedObjMesh,
  width: number,
  height: number,
  rotationX: number,
  rotationY: number,
  projectionMode: "orthographic" | "perspective",
) {
  if (mesh.vertices.length === 0) {
    return 0;
  }

  const projected = mesh.vertices.map((vertex) =>
    projectPdfPoint(
      rotatePdfPoint(vertex, rotationX, rotationY),
      width,
      height,
      1,
      projectionMode,
    ),
  );
  const bounds = projected.reduce(
    (current, point) => ({
      minX: Math.min(current.minX, point.x),
      maxX: Math.max(current.maxX, point.x),
      minY: Math.min(current.minY, point.y),
      maxY: Math.max(current.maxY, point.y),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
    },
  );

  return Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 0);
}

function resolvePdfViewZoom(
  mesh: ParsedObjMesh,
  width: number,
  height: number,
  options: {
    rotationX: number;
    rotationY: number;
    projectionMode: "orthographic" | "perspective";
    targetFillRatio: number;
    minZoom: number;
    maxZoom: number;
  },
) {
  const projectedSpan = resolveProjectedSpan(
    mesh,
    width,
    height,
    options.rotationX,
    options.rotationY,
    options.projectionMode,
  );

  if (projectedSpan <= 0) {
    return options.minZoom;
  }

  const targetSpan = Math.min(width, height) * options.targetFillRatio;
  return clamp(targetSpan / projectedSpan, options.minZoom, options.maxZoom);
}

function createPerspectiveViewCanvas(
  model: ModelDetail,
  selectedMaterialPreset: MaterialPreset,
  renderAssets: ThreeViewRenderAssets,
  options: {
    label: string;
    subtitle: string;
    visibleMeshIds?: string[];
    mode: "parts" | "finish";
  },
) {
  const partColorAssignments = buildPartColorAssignments(
    model.parts,
    model.parts.map((part) => part.colorCode),
  );
  const mesh =
    options.visibleMeshIds && options.visibleMeshIds.length > 0
      ? filterObjMeshByPartLabels(renderAssets.mesh, options.visibleMeshIds)
      : renderAssets.mesh;
  const canvas = document.createElement("canvas");
  canvas.width = 1120;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Failed to initialize perspective render canvas.");
  }

  const rotationX = -0.72;
  const rotationY = 0.74;
  const zoom = resolvePdfViewZoom(mesh, canvas.width, canvas.height, {
    rotationX,
    rotationY,
    projectionMode: "perspective",
    targetFillRatio: 0.9,
    minZoom: 2.6,
    maxZoom: 10,
  });

  renderObjMesh(ctx, mesh, {
    width: canvas.width,
    height: canvas.height,
    rotationX,
    rotationY,
    zoom,
    panX: 0,
    panY: 0,
    projectionMode: "perspective",
    dimensions: model.summaryParams,
    showDimensions: false,
    showEnvironment: true,
    backgroundVariant: "studio",
    shadeMode: "lit",
    mode: options.mode,
    materialPreset: selectedMaterialPreset,
    partMaterialPresets: renderAssets.partMaterialAssignments.byIndex,
    partMaterialLabelMap: renderAssets.partMaterialAssignments.byLabel,
    partMaterialSourceByIndex: renderAssets.partMaterialAssignments.sourceByIndex,
    partMaterialSourceLabelMap: renderAssets.partMaterialAssignments.sourceByLabel,
    materialTextures: renderAssets.materialTextures,
    partColors: partColorAssignments.byIndex,
    partColorLabelMap: partColorAssignments.byLabel,
  });

  return {
    label: options.label,
    subtitle: options.subtitle,
    canvas,
  };
}

function createCompletionViewCanvases(
  model: ModelDetail,
  selectedMaterialPreset: MaterialPreset,
  renderAssets: ThreeViewRenderAssets,
  visibleMeshIds: string[] = [],
) {
  const partColorAssignments = buildPartColorAssignments(
    model.parts,
    model.parts.map((part) => part.colorCode),
  );
  const mesh =
    visibleMeshIds.length > 0
      ? filterObjMeshByPartLabels(renderAssets.mesh, visibleMeshIds)
      : renderAssets.mesh;

  const configs = [
    {
      label: "侧面",
      subtitle: "完成效果",
      rotationX: -0.2,
      rotationY: -1.3,
      zoom: resolvePdfViewZoom(mesh, 720, 520, {
        rotationX: -0.2,
        rotationY: -1.3,
        projectionMode: "perspective",
        targetFillRatio: 0.98,
        minZoom: 3.2,
        maxZoom: 10,
      }),
    },
    {
      label: "顶部",
      subtitle: "完成效果",
      rotationX: -1.12,
      rotationY: 0.2,
      zoom: resolvePdfViewZoom(mesh, 720, 520, {
        rotationX: -1.12,
        rotationY: 0.2,
        projectionMode: "perspective",
        targetFillRatio: 0.98,
        minZoom: 3.2,
        maxZoom: 10,
      }),
    },
    {
      label: "正面",
      subtitle: "完成效果",
      rotationX: -0.16,
      rotationY: 0.18,
      zoom: resolvePdfViewZoom(mesh, 720, 520, {
        rotationX: -0.16,
        rotationY: 0.18,
        projectionMode: "perspective",
        targetFillRatio: 0.98,
        minZoom: 3.2,
        maxZoom: 10,
      }),
    },
  ];

  return configs.map((config) => {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 520;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Failed to initialize completion preview render canvas.");
    }

    renderObjMesh(ctx, mesh, {
      width: canvas.width,
      height: canvas.height,
      rotationX: config.rotationX,
      rotationY: config.rotationY,
      zoom: config.zoom,
      panX: 0,
      panY: 0,
      projectionMode: "perspective",
      dimensions: model.summaryParams,
      showDimensions: false,
      showEnvironment: true,
      backgroundVariant: "studio",
      shadeMode: "lit",
      mode: "finish",
      materialPreset: selectedMaterialPreset,
      partMaterialPresets: renderAssets.partMaterialAssignments.byIndex,
      partMaterialLabelMap: renderAssets.partMaterialAssignments.byLabel,
      partMaterialSourceByIndex: renderAssets.partMaterialAssignments.sourceByIndex,
      partMaterialSourceLabelMap: renderAssets.partMaterialAssignments.sourceByLabel,
      materialTextures: renderAssets.materialTextures,
      partColors: partColorAssignments.byIndex,
      partColorLabelMap: partColorAssignments.byLabel,
    });

    return {
      label: config.label,
      subtitle: config.subtitle,
      canvas,
    };
  });
}

function createThreeViewCanvases(
  model: ModelDetail,
  selectedMaterialPreset: MaterialPreset,
  renderAssets: ThreeViewRenderAssets,
  visibleMeshIds: string[] = [],
) {
  const partColorAssignments = buildPartColorAssignments(
    model.parts,
    model.parts.map((part) => part.colorCode),
  );
  const mesh =
    visibleMeshIds.length > 0
      ? filterObjMeshByPartLabels(renderAssets.mesh, visibleMeshIds)
      : renderAssets.mesh;

  const configs = [
    {
      label: "侧面",
      subtitle: "侧视图",
      rotationX: 0,
      rotationY: -Math.PI / 2,
      projectionMode: "orthographic" as const,
      showDimensions: true,
      zoom: resolvePdfViewZoom(mesh, 720, 520, {
        rotationX: 0,
        rotationY: -Math.PI / 2,
        projectionMode: "orthographic",
        targetFillRatio: 0.86,
        minZoom: 1.9,
        maxZoom: 9,
      }),
    },
    {
      label: "顶部",
      subtitle: "俯视图",
      rotationX: -Math.PI / 2,
      rotationY: 0,
      projectionMode: "orthographic" as const,
      showDimensions: true,
      zoom: resolvePdfViewZoom(mesh, 720, 520, {
        rotationX: -Math.PI / 2,
        rotationY: 0,
        projectionMode: "orthographic",
        targetFillRatio: 0.86,
        minZoom: 1.9,
        maxZoom: 9,
      }),
    },
    {
      label: "正面",
      subtitle: "正视图",
      rotationX: 0,
      rotationY: 0,
      projectionMode: "orthographic" as const,
      showDimensions: true,
      zoom: resolvePdfViewZoom(mesh, 720, 520, {
        rotationX: 0,
        rotationY: 0,
        projectionMode: "orthographic",
        targetFillRatio: 0.86,
        minZoom: 1.9,
        maxZoom: 9,
      }),
    },
  ];

  return configs.map((config) => {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 520;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Failed to initialize three-view render canvas.");
    }

    renderObjMesh(ctx, mesh, {
      width: canvas.width,
      height: canvas.height,
      rotationX: config.rotationX,
      rotationY: config.rotationY,
      zoom: config.zoom,
      panX: 0,
      panY: 0,
      projectionMode: config.projectionMode,
      dimensions: model.summaryParams,
      showDimensions: config.showDimensions,
      showEnvironment: false,
      backgroundVariant: "technical",
      shadeMode: "flat",
      mode: "parts",
      materialPreset: selectedMaterialPreset,
      partMaterialPresets: renderAssets.partMaterialAssignments.byIndex,
      partMaterialLabelMap: renderAssets.partMaterialAssignments.byLabel,
      partMaterialSourceByIndex: renderAssets.partMaterialAssignments.sourceByIndex,
      partMaterialSourceLabelMap: renderAssets.partMaterialAssignments.sourceByLabel,
      materialTextures: renderAssets.materialTextures,
      partColors: partColorAssignments.byIndex,
      partColorLabelMap: partColorAssignments.byLabel,
    });

    return {
      label: config.label,
      subtitle: config.subtitle,
      canvas,
    };
  });
}

function buildManualPages(
  input: AssemblyManualPdfInput,
  completionViews: ViewCanvas[],
  heroThreeViews: ViewCanvas[],
  stepPerspectiveViewsByNumber: Map<number, ViewCanvas>,
  stepThreeViewsByNumber: Map<number, ViewCanvas[]>,
) {
  const builder: BuilderState = {
    pages: [],
    session: input.session,
    model: input.model,
    exportDateLabel: formatDateLabel(),
  };

  createPage(builder);
  drawHero(builder, completionViews, heroThreeViews);

  drawSectionHeading(
    builder,
    "部件清单",
    "汇总了各部件的尺寸、材质和数量。",
    measureFirstPartGridRowHeight(getCurrentPage(builder).ctx, input.model.parts),
  );
  drawPartGrid(builder, input.model.parts);

  if (input.assemblyData.fastenerSummary && input.assemblyData.fastenerSummary.length > 0) {
    drawSectionHeading(
      builder,
      "连接部件清单",
      "汇总了说明书全部步骤所需的连接部件及总数。",
      measureFirstFastenerSummaryRowHeight(
        getCurrentPage(builder).ctx,
        input.assemblyData.fastenerSummary,
      ),
    );
    drawFastenerSummaryGrid(builder, input.assemblyData.fastenerSummary);
  }

  drawSectionHeading(
    builder,
    "组装步骤",
    "可查看各步骤添加的部件及当时的模型显示。",
    input.assemblyData.steps[0]
      ? measureAssemblyStepBlockHeight(
          getCurrentPage(builder).ctx,
          input.assemblyData.steps[0],
          input.model,
        )
      : 0,
  );
  input.assemblyData.steps.forEach((step) =>
    drawAssemblyStepCard(
      builder,
      step,
      input.model,
      stepPerspectiveViewsByNumber.get(step.stepNumber) ?? completionViews[0] ?? heroThreeViews[0],
      stepThreeViewsByNumber.get(step.stepNumber) ?? heroThreeViews,
    ),
  );

  return builder.pages.map((page) => page.canvas);
}

function dataUrlToBytes(dataUrl: string) {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function encodeText(text: string) {
  return new TextEncoder().encode(text);
}

function concatBytes(chunks: Uint8Array[]) {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  return bytes;
}

function cloneAsArrayBuffer(chunk: Uint8Array) {
  const buffer = new ArrayBuffer(chunk.byteLength);
  new Uint8Array(buffer).set(chunk);
  return buffer;
}

function createPdfBlobFromCanvases(canvases: HTMLCanvasElement[]) {
  const pageCount = canvases.length;
  const totalObjects = 2 + pageCount * 3;
  const objectBodies = new Array<Uint8Array | string>(totalObjects + 1);
  const pageObjectIds: number[] = [];

  for (let index = 0; index < pageCount; index += 1) {
    const canvas = canvases[index];
    const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.94));
    const imageObjectId = 3 + index * 3;
    const contentObjectId = imageObjectId + 1;
    const pageObjectId = imageObjectId + 2;
    pageObjectIds.push(pageObjectId);

    objectBodies[imageObjectId] = concatBytes([
      encodeText(
        `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
      ),
      jpegBytes,
      encodeText("\nendstream"),
    ]);

    const contentStream = encodeText(
      `q\n${PAGE_WIDTH_PT} 0 0 ${PAGE_HEIGHT_PT} 0 0 cm\n/Im${index} Do\nQ\n`,
    );
    objectBodies[contentObjectId] = concatBytes([
      encodeText(`<< /Length ${contentStream.length} >>\nstream\n`),
      contentStream,
      encodeText("endstream"),
    ]);

    objectBodies[pageObjectId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH_PT} ${PAGE_HEIGHT_PT}] /Resources << /XObject << /Im${index} ${imageObjectId} 0 R >> >> /Contents ${contentObjectId} 0 R >>`;
  }

  objectBodies[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objectBodies[2] = `<< /Type /Pages /Count ${pageCount} /Kids [${pageObjectIds
    .map((id) => `${id} 0 R`)
    .join(" ")}] >>`;

  const header = concatBytes([
    encodeText("%PDF-1.4\n%"),
    new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]),
    encodeText("\n"),
  ]);
  const chunks: Uint8Array[] = [header];
  const offsets = new Array<number>(totalObjects + 1).fill(0);
  let currentOffset = header.length;

  for (let objectId = 1; objectId <= totalObjects; objectId += 1) {
    const body = objectBodies[objectId];
    if (!body) {
      continue;
    }

    offsets[objectId] = currentOffset;
    const bodyBytes = typeof body === "string" ? encodeText(body) : body;
    const objectBytes = concatBytes([
      encodeText(`${objectId} 0 obj\n`),
      bodyBytes,
      encodeText("\nendobj\n"),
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
    encodeText(
      `${xref}trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`,
    ),
  );

  return new Blob(chunks.map(cloneAsArrayBuffer), { type: "application/pdf" });
}

function sanitizeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_");
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportAssemblyManualPdf(input: AssemblyManualPdfInput) {
  const renderAssets = await loadThreeViewRenderAssets(input.model);
  const completionViews = createCompletionViewCanvases(
    input.model,
    input.selectedMaterialPreset,
    renderAssets,
  );
  const heroThreeViews = createThreeViewCanvases(
    input.model,
    input.selectedMaterialPreset,
    renderAssets,
  );
  const stepPerspectiveViewsByNumber = new Map(
    input.assemblyData.steps.map((step) => {
      const visibleMeshIds = step.visualState.activeMeshIds;

      return [
        step.stepNumber,
        createPerspectiveViewCanvas(input.model, input.selectedMaterialPreset, renderAssets, {
          label: "鸟瞰透视图",
          subtitle: "步骤全景",
          visibleMeshIds,
          mode: "parts",
        }),
      ] as const;
    }),
  );
  const stepThreeViewsByNumber = new Map(
    input.assemblyData.steps.map((step) => {
      const visibleMeshIds = step.visualState.activeMeshIds;

      return [
        step.stepNumber,
        createThreeViewCanvases(
          input.model,
          input.selectedMaterialPreset,
          renderAssets,
          visibleMeshIds,
        ),
      ] as const;
    }),
  );
  const pages = buildManualPages(
    input,
    completionViews,
    heroThreeViews,
    stepPerspectiveViewsByNumber,
    stepThreeViewsByNumber,
  );
  const pdfBlob = createPdfBlobFromCanvases(pages);
  const fileName = `${sanitizeFileName(input.session.title)}_v${input.model.versionNumber}_manual.pdf`;
  downloadBlob(pdfBlob, fileName);
}

export type { AssemblyManualPdfInput };

