import type { MaterialPreset } from "../../domain/model/materialPresets";

const textureSize = 320;
const tau = Math.PI * 2;

type GrainDirection = "vertical" | "horizontal";

function createSeededRandom(seed: number) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next ^= next + Math.imul(next ^ (next >>> 7), 61 | next);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function fillSolid(ctx: CanvasRenderingContext2D, size: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
}

function drawWrappedEllipse(
  ctx: CanvasRenderingContext2D,
  size: number,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  rotation: number,
  fillStyle: string,
) {
  ctx.fillStyle = fillStyle;

  for (const offsetX of [-size, 0, size]) {
    for (const offsetY of [-size, 0, size]) {
      ctx.beginPath();
      ctx.ellipse(
        x + offsetX,
        y + offsetY,
        radiusX,
        radiusY,
        rotation,
        0,
        tau,
      );
      ctx.fill();
    }
  }
}

function drawSpeckles(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  count: number,
  palette: string[],
  minRadius: number,
  maxRadius: number,
  alphaScale = 1,
) {
  const random = createSeededRandom(seed);

  for (let index = 0; index < count; index += 1) {
    const radius = minRadius + random() * (maxRadius - minRadius);
    const alpha = (0.08 + random() * 0.22) * alphaScale;
    const color = palette[Math.floor(random() * palette.length)] ?? palette[0];
    drawWrappedEllipse(
      ctx,
      size,
      random() * size,
      random() * size,
      radius,
      radius,
      0,
      color.replace("ALPHA", alpha.toFixed(3)),
    );
  }
}

function drawCloudPatches(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  count: number,
  palette: string[],
  minRadius: number,
  maxRadius: number,
) {
  const random = createSeededRandom(seed);

  for (let index = 0; index < count; index += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = minRadius + random() * (maxRadius - minRadius);
    drawWrappedEllipse(
      ctx,
      size,
      x,
      y,
      radius,
      radius * (0.55 + random() * 0.4),
      random() * tau,
      palette[Math.floor(random() * palette.length)] ?? palette[0],
    );
  }
}

function drawWoodGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  options: {
    seed: number;
    color: string;
    direction: GrainDirection;
    step: number;
    amplitude: number;
    secondaryAmplitude: number;
    minLineWidth: number;
    maxLineWidth: number;
    primaryFrequency: number;
    secondaryFrequency: number;
    alphaMultiplier?: number;
  },
) {
  const random = createSeededRandom(options.seed);
  const stripeCount = Math.ceil(size / options.step) + 6;
  const alphaMultiplier = options.alphaMultiplier ?? 1;

  ctx.strokeStyle = options.color;
  ctx.lineCap = "round";

  for (let index = -3; index < stripeCount; index += 1) {
    const anchor = index * options.step;
    const phaseA = random() * tau;
    const phaseB = random() * tau;
    ctx.lineWidth =
      options.minLineWidth + random() * (options.maxLineWidth - options.minLineWidth);
    ctx.globalAlpha = (0.35 + random() * 0.35) * alphaMultiplier;

    for (const offset of [-size, 0, size]) {
      ctx.beginPath();

      if (options.direction === "vertical") {
        ctx.moveTo(
          anchor +
            offset +
            Math.sin(phaseA) * options.amplitude +
            Math.sin(phaseB) * options.secondaryAmplitude,
          0,
        );

        for (let y = 0; y <= size; y += 8) {
          const normalized = y / size;
          const x =
            anchor +
            offset +
            Math.sin(normalized * tau * options.primaryFrequency + phaseA) *
              options.amplitude +
            Math.sin(normalized * tau * options.secondaryFrequency + phaseB) *
              options.secondaryAmplitude;
          ctx.lineTo(x, y);
        }
      } else {
        ctx.moveTo(
          0,
          anchor +
            offset +
            Math.sin(phaseA) * options.amplitude +
            Math.sin(phaseB) * options.secondaryAmplitude,
        );

        for (let x = 0; x <= size; x += 8) {
          const normalized = x / size;
          const y =
            anchor +
            offset +
            Math.sin(normalized * tau * options.primaryFrequency + phaseA) *
              options.amplitude +
            Math.sin(normalized * tau * options.secondaryFrequency + phaseB) *
              options.secondaryAmplitude;
          ctx.lineTo(x, y);
        }
      }

      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;
}

function drawWoodKnots(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  count: number,
  palette: {
    outer: string;
    inner: string;
    shadow: string;
  },
) {
  const random = createSeededRandom(seed);

  for (let index = 0; index < count; index += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = size * (0.05 + random() * 0.04);
    const aspect = 0.58 + random() * 0.28;
    const rotation = random() * tau;

    drawWrappedEllipse(
      ctx,
      size,
      x,
      y,
      radius * 1.15,
      radius * aspect * 1.15,
      rotation,
      palette.shadow,
    );
    drawWrappedEllipse(ctx, size, x, y, radius, radius * aspect, rotation, palette.outer);
    drawWrappedEllipse(
      ctx,
      size,
      x,
      y,
      radius * 0.42,
      radius * aspect * 0.42,
      rotation,
      palette.inner,
    );
  }
}

function drawMetalBrushing(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  lightStroke: string,
  darkStroke: string,
) {
  const random = createSeededRandom(seed);
  ctx.lineCap = "square";

  for (let x = 0; x <= size; x += 2) {
    ctx.strokeStyle = random() > 0.42 ? lightStroke : darkStroke;
    ctx.globalAlpha = 0.05 + random() * 0.15;
    ctx.lineWidth = random() > 0.88 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
}

function drawWeave(
  ctx: CanvasRenderingContext2D,
  size: number,
  options: {
    background: string;
    warp: string;
    weft: string;
    spacing: number;
    warpWidth: number;
    weftWidth: number;
  },
) {
  fillSolid(ctx, size, options.background);

  ctx.strokeStyle = options.warp;
  ctx.lineCap = "square";
  ctx.lineWidth = options.warpWidth;
  for (let x = 0; x <= size; x += options.spacing) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  ctx.strokeStyle = options.weft;
  ctx.lineWidth = options.weftWidth;
  for (let y = 0; y <= size; y += options.spacing) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
}

function drawDiagonalHighlights(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  palette: string[],
  step: number,
  wobble: number,
) {
  const random = createSeededRandom(seed);

  for (let index = -4; index < Math.ceil(size / step) + 6; index += 1) {
    const anchor = index * step;
    const phase = random() * tau;
    ctx.strokeStyle = palette[Math.floor(random() * palette.length)] ?? palette[0];
    ctx.globalAlpha = 0.18 + random() * 0.16;
    ctx.lineWidth = 1 + random() * 1.5;

    for (const offset of [-size, 0, size]) {
      ctx.beginPath();
      ctx.moveTo(anchor + offset, 0);
      for (let y = 0; y <= size; y += 8) {
        const normalized = y / size;
        const x = anchor + offset + y + Math.sin(normalized * tau * 2 + phase) * wobble;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;
}

function drawMarbleVeins(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  color: string,
  lineWidth: number,
) {
  const random = createSeededRandom(seed);
  ctx.strokeStyle = color;
  ctx.lineCap = "round";

  for (let index = -2; index < 8; index += 1) {
    const anchor = index * (size / 5);
    const phase = random() * tau;
    ctx.globalAlpha = 0.28 + random() * 0.18;
    ctx.lineWidth = lineWidth + random() * 1.8;

    for (const offsetX of [-size, 0, size]) {
      ctx.beginPath();
      ctx.moveTo(anchor + offsetX, 0);
      for (let y = 0; y <= size; y += 10) {
        const normalized = y / size;
        const x =
          anchor +
          offsetX +
          Math.sin(normalized * tau * 1.25 + phase) * 22 +
          Math.sin(normalized * tau * 4.6 + phase * 0.4) * 6;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;
}

function createGenericWoodTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#c89a62");
  drawWoodGrain(ctx, size, {
    seed: 1101,
    color: "rgba(112, 70, 38, 0.52)",
    direction: "vertical",
    step: 8,
    amplitude: 5.4,
    secondaryAmplitude: 2.3,
    minLineWidth: 0.9,
    maxLineWidth: 1.9,
    primaryFrequency: 2,
    secondaryFrequency: 5,
  });
  drawWoodGrain(ctx, size, {
    seed: 1102,
    color: "rgba(245, 220, 183, 0.22)",
    direction: "vertical",
    step: 18,
    amplitude: 7.2,
    secondaryAmplitude: 2.6,
    minLineWidth: 1.3,
    maxLineWidth: 2.4,
    primaryFrequency: 1,
    secondaryFrequency: 3,
    alphaMultiplier: 0.8,
  });
  drawWoodKnots(ctx, size, 1103, 1, {
    outer: "rgba(136, 84, 42, 0.42)",
    inner: "rgba(98, 59, 31, 0.58)",
    shadow: "rgba(68, 40, 19, 0.12)",
  });
}

function createPineWoodTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#e5d1aa");
  drawWoodGrain(ctx, size, {
    seed: 1201,
    color: "rgba(158, 124, 84, 0.34)",
    direction: "vertical",
    step: 10,
    amplitude: 4.4,
    secondaryAmplitude: 1.6,
    minLineWidth: 0.7,
    maxLineWidth: 1.5,
    primaryFrequency: 2,
    secondaryFrequency: 5,
  });
  drawWoodGrain(ctx, size, {
    seed: 1202,
    color: "rgba(255, 243, 220, 0.22)",
    direction: "vertical",
    step: 22,
    amplitude: 5.4,
    secondaryAmplitude: 2.2,
    minLineWidth: 1,
    maxLineWidth: 2,
    primaryFrequency: 1,
    secondaryFrequency: 3,
    alphaMultiplier: 0.75,
  });
  drawWoodKnots(ctx, size, 1203, 2, {
    outer: "rgba(169, 123, 73, 0.34)",
    inner: "rgba(134, 94, 53, 0.52)",
    shadow: "rgba(90, 61, 31, 0.12)",
  });
}

function createPlywoodTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#d7b388");
  drawWoodGrain(ctx, size, {
    seed: 1301,
    color: "rgba(140, 105, 64, 0.42)",
    direction: "vertical",
    step: 10,
    amplitude: 4.3,
    secondaryAmplitude: 1.6,
    minLineWidth: 0.8,
    maxLineWidth: 1.6,
    primaryFrequency: 2,
    secondaryFrequency: 5,
  });
  drawSpeckles(
    ctx,
    size,
    1302,
    220,
    ["rgba(106, 74, 38, ALPHA)", "rgba(255, 245, 228, ALPHA)"],
    0.45,
    1.15,
    0.42,
  );
}

function createMdfTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#b69a7b");
  drawSpeckles(
    ctx,
    size,
    1401,
    860,
    [
      "rgba(88, 64, 46, ALPHA)",
      "rgba(219, 194, 162, ALPHA)",
      "rgba(162, 132, 100, ALPHA)",
    ],
    0.28,
    0.9,
    0.55,
  );
  drawCloudPatches(
    ctx,
    size,
    1402,
    24,
    ["rgba(147, 120, 89, 0.12)", "rgba(232, 212, 183, 0.09)"],
    12,
    32,
  );
}

function createGenericMetalTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#9aa3ab");
  drawMetalBrushing(
    ctx,
    size,
    2101,
    "rgba(245, 248, 250, 0.18)",
    "rgba(46, 56, 66, 0.12)",
  );
  drawCloudPatches(
    ctx,
    size,
    2102,
    10,
    ["rgba(255, 255, 255, 0.05)", "rgba(40, 48, 58, 0.04)"],
    16,
    30,
  );
}

function createSteelTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#7d848c");
  drawMetalBrushing(
    ctx,
    size,
    2201,
    "rgba(239, 244, 248, 0.20)",
    "rgba(32, 39, 46, 0.18)",
  );
  drawCloudPatches(
    ctx,
    size,
    2202,
    12,
    ["rgba(255, 255, 255, 0.06)", "rgba(27, 31, 36, 0.05)"],
    14,
    30,
  );
}

function createAluminumTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#bcc4cc");
  drawMetalBrushing(
    ctx,
    size,
    2301,
    "rgba(255, 255, 255, 0.24)",
    "rgba(78, 93, 108, 0.14)",
  );
  drawCloudPatches(
    ctx,
    size,
    2302,
    14,
    ["rgba(255, 255, 255, 0.08)", "rgba(102, 120, 138, 0.05)"],
    12,
    24,
  );
}

function createPlasticTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#ecebe6");
  drawCloudPatches(
    ctx,
    size,
    3101,
    28,
    [
      "rgba(255, 255, 255, 0.15)",
      "rgba(194, 199, 193, 0.12)",
      "rgba(223, 224, 218, 0.11)",
    ],
    10,
    30,
  );
  drawSpeckles(
    ctx,
    size,
    3102,
    320,
    ["rgba(150, 156, 150, ALPHA)", "rgba(255, 255, 255, ALPHA)"],
    0.24,
    0.8,
    0.24,
  );
}

function createAcrylicTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#eef5f8");
  drawDiagonalHighlights(
    ctx,
    size,
    3201,
    ["rgba(255, 255, 255, 0.30)", "rgba(210, 235, 245, 0.20)"],
    20,
    5,
  );
  drawCloudPatches(
    ctx,
    size,
    3202,
    16,
    ["rgba(255, 255, 255, 0.18)", "rgba(189, 212, 222, 0.08)"],
    12,
    32,
  );
}

function createRubberTexture(
  ctx: CanvasRenderingContext2D,
  size: number,
  baseColor: string,
  fleckColor: string,
) {
  fillSolid(ctx, size, baseColor);
  drawCloudPatches(
    ctx,
    size,
    4101,
    22,
    ["rgba(255, 255, 255, 0.03)", "rgba(0, 0, 0, 0.08)"],
    10,
    26,
  );
  drawSpeckles(
    ctx,
    size,
    4102,
    420,
    [fleckColor, "rgba(255, 255, 255, ALPHA)"],
    0.2,
    0.7,
    0.28,
  );
}

function createFabricTexture(ctx: CanvasRenderingContext2D, size: number) {
  drawWeave(ctx, size, {
    background: "#b8b2a7",
    warp: "rgba(103, 99, 93, 0.52)",
    weft: "rgba(226, 220, 211, 0.46)",
    spacing: 9,
    warpWidth: 2,
    weftWidth: 1.6,
  });
  drawSpeckles(
    ctx,
    size,
    5101,
    180,
    ["rgba(82, 78, 73, ALPHA)", "rgba(244, 240, 234, ALPHA)"],
    0.2,
    0.55,
    0.2,
  );
}

function createCanvasTexture(ctx: CanvasRenderingContext2D, size: number) {
  drawWeave(ctx, size, {
    background: "#d9ceb6",
    warp: "rgba(123, 109, 86, 0.52)",
    weft: "rgba(240, 232, 214, 0.42)",
    spacing: 10,
    warpWidth: 2.2,
    weftWidth: 1.8,
  });
  drawSpeckles(
    ctx,
    size,
    5201,
    260,
    ["rgba(114, 97, 70, ALPHA)", "rgba(255, 246, 230, ALPHA)"],
    0.24,
    0.8,
    0.24,
  );
}

function createPaperTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#f0eadf");
  drawCloudPatches(
    ctx,
    size,
    6101,
    28,
    ["rgba(255, 255, 255, 0.18)", "rgba(216, 207, 190, 0.10)"],
    8,
    20,
  );
  drawSpeckles(
    ctx,
    size,
    6102,
    300,
    ["rgba(150, 138, 120, ALPHA)", "rgba(255, 255, 255, ALPHA)"],
    0.18,
    0.58,
    0.2,
  );
}

function createCardboardTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#c79b67");
  drawCloudPatches(
    ctx,
    size,
    6201,
    24,
    ["rgba(154, 110, 61, 0.10)", "rgba(233, 205, 167, 0.10)"],
    10,
    28,
  );
  drawSpeckles(
    ctx,
    size,
    6202,
    420,
    ["rgba(114, 83, 47, ALPHA)", "rgba(240, 218, 182, ALPHA)"],
    0.22,
    0.74,
    0.26,
  );

  ctx.strokeStyle = "rgba(142, 107, 63, 0.16)";
  ctx.lineWidth = 1;
  for (let y = 0; y <= size; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
}

function createGlassTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#e7f0f4");
  drawDiagonalHighlights(
    ctx,
    size,
    7101,
    ["rgba(255, 255, 255, 0.34)", "rgba(200, 227, 239, 0.18)"],
    24,
    4,
  );
  drawCloudPatches(
    ctx,
    size,
    7102,
    14,
    ["rgba(255, 255, 255, 0.22)", "rgba(177, 209, 223, 0.08)"],
    12,
    30,
  );
}

function createClearGlassTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#eff7fb");
  drawDiagonalHighlights(
    ctx,
    size,
    7201,
    ["rgba(255, 255, 255, 0.42)", "rgba(198, 228, 241, 0.22)"],
    20,
    4,
  );
  drawCloudPatches(
    ctx,
    size,
    7202,
    16,
    ["rgba(255, 255, 255, 0.24)", "rgba(190, 221, 233, 0.08)"],
    10,
    28,
  );
}

function createStoneTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#b8b8b4");
  drawCloudPatches(
    ctx,
    size,
    8101,
    32,
    ["rgba(141, 141, 137, 0.12)", "rgba(221, 221, 216, 0.12)"],
    12,
    30,
  );
  drawSpeckles(
    ctx,
    size,
    8102,
    680,
    [
      "rgba(94, 94, 90, ALPHA)",
      "rgba(233, 233, 228, ALPHA)",
      "rgba(150, 150, 145, ALPHA)",
    ],
    0.24,
    0.92,
    0.38,
  );
}

function createMarbleTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#eeece6");
  drawCloudPatches(
    ctx,
    size,
    8201,
    24,
    ["rgba(220, 216, 208, 0.12)", "rgba(255, 255, 255, 0.14)"],
    12,
    26,
  );
  drawMarbleVeins(ctx, size, 8202, "rgba(134, 137, 142, 0.34)", 1.2);
  drawMarbleVeins(ctx, size, 8203, "rgba(182, 176, 170, 0.24)", 0.8);
}

function createUnknownTexture(ctx: CanvasRenderingContext2D, size: number) {
  fillSolid(ctx, size, "#b8b1a8");
  drawCloudPatches(
    ctx,
    size,
    9101,
    24,
    ["rgba(255, 255, 255, 0.08)", "rgba(109, 101, 94, 0.08)", "rgba(149, 141, 132, 0.08)"],
    10,
    28,
  );
  drawSpeckles(
    ctx,
    size,
    9102,
    420,
    ["rgba(83, 77, 71, ALPHA)", "rgba(235, 231, 224, ALPHA)"],
    0.28,
    0.9,
    0.36,
  );
}

export function createMaterialTextureCanvas(materialPreset: MaterialPreset) {
  const canvas = document.createElement("canvas");
  canvas.width = textureSize;
  canvas.height = textureSize;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to initialize canvas for material texture rendering.");
  }

  ctx.clearRect(0, 0, textureSize, textureSize);

  switch (materialPreset) {
    case "wood":
      createGenericWoodTexture(ctx, textureSize);
      break;
    case "wood_pine_wood":
      createPineWoodTexture(ctx, textureSize);
      break;
    case "wood_plywood":
      createPlywoodTexture(ctx, textureSize);
      break;
    case "wood_mdf":
      createMdfTexture(ctx, textureSize);
      break;
    case "metal":
      createGenericMetalTexture(ctx, textureSize);
      break;
    case "metal_steel":
      createSteelTexture(ctx, textureSize);
      break;
    case "metal_aluminum":
      createAluminumTexture(ctx, textureSize);
      break;
    case "plastic":
      createPlasticTexture(ctx, textureSize);
      break;
    case "plastic_acrylic":
      createAcrylicTexture(ctx, textureSize);
      break;
    case "rubber":
      createRubberTexture(
        ctx,
        textureSize,
        "#47433f",
        "rgba(28, 26, 24, ALPHA)",
      );
      break;
    case "rubber_natural_rubber":
      createRubberTexture(
        ctx,
        textureSize,
        "#3f3630",
        "rgba(20, 16, 14, ALPHA)",
      );
      break;
    case "fabric":
      createFabricTexture(ctx, textureSize);
      break;
    case "fabric_canvas":
      createCanvasTexture(ctx, textureSize);
      break;
    case "paper":
      createPaperTexture(ctx, textureSize);
      break;
    case "paper_cardboard":
      createCardboardTexture(ctx, textureSize);
      break;
    case "glass":
      createGlassTexture(ctx, textureSize);
      break;
    case "glass_clear_glass":
      createClearGlassTexture(ctx, textureSize);
      break;
    case "stone":
      createStoneTexture(ctx, textureSize);
      break;
    case "stone_marble":
      createMarbleTexture(ctx, textureSize);
      break;
    case "unknown":
      createUnknownTexture(ctx, textureSize);
      break;
  }

  return canvas;
}
