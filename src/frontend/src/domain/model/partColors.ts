import { normalizeMaterialLookupLabel } from "./materialPresets";

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function toHexChannel(value: number) {
  return Math.round(clamp01(value) * 255)
    .toString(16)
    .padStart(2, "0");
}

function hslToHex(hue: number, saturation: number, lightness: number) {
  const normalizedHue = ((hue % 360) + 360) % 360;
  const s = clamp01(saturation / 100);
  const l = clamp01(lightness / 100);

  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const hueSegment = normalizedHue / 60;
  const x = chroma * (1 - Math.abs((hueSegment % 2) - 1));

  let r = 0;
  let g = 0;
  let b = 0;

  if (hueSegment >= 0 && hueSegment < 1) {
    r = chroma;
    g = x;
  } else if (hueSegment < 2) {
    r = x;
    g = chroma;
  } else if (hueSegment < 3) {
    g = chroma;
    b = x;
  } else if (hueSegment < 4) {
    g = x;
    b = chroma;
  } else if (hueSegment < 5) {
    r = x;
    b = chroma;
  } else {
    r = chroma;
    b = x;
  }

  const match = l - chroma / 2;

  return `#${toHexChannel(r + match)}${toHexChannel(g + match)}${toHexChannel(b + match)}`;
}

function getHueSlot(index: number, total: number) {
  if (total <= 2) {
    return index;
  }

  const half = Math.ceil(total / 2);
  return index % 2 === 0 ? Math.floor(index / 2) : Math.floor(index / 2) + half;
}

export function createDistinctPartColor(index: number, total: number) {
  const normalizedTotal = Math.max(1, total);
  const hueIndex = getHueSlot(index, normalizedTotal) % normalizedTotal;
  const hue = (hueIndex * (360 / normalizedTotal) + 18) % 360;

  return hslToHex(hue, 68, 56);
}

export function assignDistinctPartColors<T extends { colorCode: string }>(parts: readonly T[]) {
  return parts.map((part, index) => ({
    ...part,
    colorCode: createDistinctPartColor(index, parts.length),
  }));
}

export type PartColorAssignmentInput = {
  meshIds?: string[];
  name?: string;
};

export function buildPartColorAssignments(
  parts: PartColorAssignmentInput[],
  colors: string[],
) {
  const byIndex = parts.map(
    (_, index) => colors[index] ?? createDistinctPartColor(index, parts.length),
  );
  const byLabel: Record<string, string> = {};

  parts.forEach((part, index) => {
    const color = byIndex[index];
    const labels = new Set([...(part.meshIds ?? []), part.name ?? ""]);

    for (const label of labels) {
      const normalizedLabel = normalizeMaterialLookupLabel(label);
      if (!normalizedLabel) {
        continue;
      }

      byLabel[normalizedLabel] = color;
    }
  });

  return {
    byIndex,
    byLabel,
  };
}
