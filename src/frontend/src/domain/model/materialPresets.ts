export const materialPresets = [
  "wood",
  "wood_pine_wood",
  "wood_plywood",
  "wood_mdf",
  "metal",
  "metal_steel",
  "metal_aluminum",
  "plastic",
  "plastic_acrylic",
  "rubber",
  "rubber_natural_rubber",
  "fabric",
  "fabric_canvas",
  "paper",
  "paper_cardboard",
  "glass",
  "glass_clear_glass",
  "stone",
  "stone_marble",
  "unknown",
] as const;

export type MaterialPreset = (typeof materialPresets)[number];

export const defaultMaterialPreset: MaterialPreset = "unknown";

export type PartMaterialAssignmentInput = {
  materialType?: string | null;
  meshIds?: string[];
  name?: string;
};

const materialPresetSet = new Set<MaterialPreset>(materialPresets);
const categoryPresets = new Set<MaterialPreset>([
  "wood",
  "metal",
  "plastic",
  "rubber",
  "fabric",
  "paper",
  "glass",
  "stone",
]);

function normalizeMaterialKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s+/g, "_")
    .replace(/[-/]+/g, "_")
    .replace(/[.]+/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function normalizeMaterialLookupLabel(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[_\-/]/g, "");
}

const materialAliasMap = new Map<string, MaterialPreset>([
  ["wood", "wood"],
  ["woodgeneric", "wood"],
  ["woodpinewood", "wood_pine_wood"],
  ["pine", "wood_pine_wood"],
  ["pinewood", "wood_pine_wood"],
  ["softwood", "wood_pine_wood"],
  ["woodplywood", "wood_plywood"],
  ["plywood", "wood_plywood"],
  ["veneerplywood", "wood_plywood"],
  ["woodmdf", "wood_mdf"],
  ["mdf", "wood_mdf"],
  ["mediumdensityfiberboard", "wood_mdf"],
  ["metal", "metal"],
  ["metalgeneric", "metal"],
  ["metalsteel", "metal_steel"],
  ["steel", "metal_steel"],
  ["iron", "metal_steel"],
  ["metalaluminum", "metal_aluminum"],
  ["metalaluminium", "metal_aluminum"],
  ["aluminum", "metal_aluminum"],
  ["aluminium", "metal_aluminum"],
  ["plastic", "plastic"],
  ["resin", "plastic"],
  ["plasticacrylic", "plastic_acrylic"],
  ["acrylic", "plastic_acrylic"],
  ["pmma", "plastic_acrylic"],
  ["rubber", "rubber"],
  ["rubbernaturalrubber", "rubber_natural_rubber"],
  ["naturalrubber", "rubber_natural_rubber"],
  ["fabric", "fabric"],
  ["fabriccanvas", "fabric_canvas"],
  ["canvas", "fabric_canvas"],
  ["paper", "paper"],
  ["papercardboard", "paper_cardboard"],
  ["cardboard", "paper_cardboard"],
  ["glass", "glass"],
  ["glassclearglass", "glass_clear_glass"],
  ["clearglass", "glass_clear_glass"],
  ["stone", "stone"],
  ["stonemarble", "stone_marble"],
  ["marble", "stone_marble"],
  ["unknown", "unknown"],
  ["other", "unknown"],
  ["misc", "unknown"],
  ["合板", "wood_plywood"],
  ["胶合板", "wood_plywood"],
  ["無垢材", "wood"],
  ["無垢", "wood"],
  ["集成材", "wood"],
  ["シナ合板", "wood_plywood"],
  ["mdf材", "wood_mdf"],
  ["スチール", "metal_steel"],
  ["钢材", "metal_steel"],
  ["鋼", "metal_steel"],
  ["アルミ", "metal_aluminum"],
  ["铝材", "metal_aluminum"],
  ["樹脂", "plastic"],
  ["树脂", "plastic"],
  ["アクリル", "plastic_acrylic"],
  ["亚克力", "plastic_acrylic"],
  ["ゴム", "rubber_natural_rubber"],
  ["橡胶", "rubber_natural_rubber"],
  ["布", "fabric"],
  ["布料", "fabric"],
  ["紙", "paper"],
  ["纸", "paper"],
  ["段ボール", "paper_cardboard"],
  ["纸板", "paper_cardboard"],
  ["ガラス", "glass_clear_glass"],
  ["玻璃", "glass_clear_glass"],
  ["石", "stone"],
  ["石材", "stone"],
  ["大理石", "stone_marble"],
  ["不明", "unknown"],
  ["未知", "unknown"],
  ["相思木集成材", "wood"],
  ["橡木集成材", "wood"],
  ["白蜡方材", "wood_pine_wood"],
  ["黑皮铁", "metal_steel"],
  ["黑皮钢", "metal_steel"],
  ["扁钢", "metal_steel"],
  ["扁钢", "metal_steel"],
  ["胶合板", "wood_plywood"],
  ["实木", "wood"],
]);

function resolveSpecificMaterialPreset(normalized: string) {
  const condensed = normalized.replace(/_/g, "");
  return materialAliasMap.get(condensed) ?? null;
}

function includesMaterialToken(normalized: string, tokens: string[]) {
  const condensed = normalized.replace(/_/g, "");
  return tokens.some((token) =>
    condensed.includes(normalizeMaterialLookupLabel(token)),
  );
}

export function normalizeMaterialPreset(value?: string | null): MaterialPreset {
  if (!value) {
    return defaultMaterialPreset;
  }

  const normalized = normalizeMaterialKey(value);
  if (!normalized) {
    return defaultMaterialPreset;
  }

  if (materialPresetSet.has(normalized as MaterialPreset)) {
    return normalized as MaterialPreset;
  }

  const aliased = resolveSpecificMaterialPreset(normalized);
  if (aliased) {
    return aliased;
  }

  if (normalized.startsWith("wood_")) {
    if (
      includesMaterialToken(normalized, [
        "pine",
        "softwood",
        "spf",
        "パイン",
        "松",
        "杉",
        "ヒノキ",
        "檜",
        "松木",
      ])
    ) {
      return "wood_pine_wood";
    }
    if (
      includesMaterialToken(normalized, [
        "plywood",
        "veneerplywood",
        "合板",
        "胶合板",
        "シナ合板",
        "ベニヤ",
        "ラワン合板",
      ])
    ) {
      return "wood_plywood";
    }
    if (
      includesMaterialToken(normalized, [
        "mdf",
        "mediumdensityfiberboard",
        "mdf材",
        "particleboard",
        "パーティクルボード",
        "osb",
        "刨花板",
      ])
    ) {
      return "wood_mdf";
    }
    return "wood";
  }

  if (normalized.startsWith("metal_")) {
    if (includesMaterialToken(normalized, ["steel", "iron", "スチール", "铁", "钢材", "ステンレス"])) {
      return "metal_steel";
    }
    if (includesMaterialToken(normalized, ["aluminum", "aluminium", "アルミ", "铝材"])) {
      return "metal_aluminum";
    }
    return "metal";
  }

  if (normalized.startsWith("plastic_")) {
    if (includesMaterialToken(normalized, ["acrylic", "pmma", "アクリル", "亚克力"])) {
      return "plastic_acrylic";
    }
    return "plastic";
  }

  if (normalized.startsWith("rubber_")) {
    if (normalized.includes("natural")) {
      return "rubber_natural_rubber";
    }
    return "rubber";
  }

  if (normalized.startsWith("fabric_")) {
    if (normalized.includes("canvas")) {
      return "fabric_canvas";
    }
    return "fabric";
  }

  if (normalized.startsWith("paper_")) {
    if (normalized.includes("cardboard")) {
      return "paper_cardboard";
    }
    return "paper";
  }

  if (normalized.startsWith("glass_")) {
    if (normalized.includes("clear")) {
      return "glass_clear_glass";
    }
    return "glass";
  }

  if (normalized.startsWith("stone_")) {
    if (normalized.includes("marble")) {
      return "stone_marble";
    }
    return "stone";
  }

  if (categoryPresets.has(normalized as MaterialPreset)) {
    return normalized as MaterialPreset;
  }

  if (includesMaterialToken(normalized, ["plywood", "合板", "胶合板", "シナ合板", "ベニヤ"])) {
    return "wood_plywood";
  }
  if (includesMaterialToken(normalized, ["pine", "spf", "パイン", "松", "松木", "杉", "ヒノキ", "檜"])) {
    return "wood_pine_wood";
  }
  if (includesMaterialToken(normalized, ["mdf", "mdf材", "particleboard", "パーティクルボード", "刨花板", "osb"])) {
    return "wood_mdf";
  }
  if (includesMaterialToken(normalized, ["steel", "iron", "スチール", "铁", "钢材", "黑皮钢", "扁钢", "ステンレス"])) {
    return "metal_steel";
  }
  if (includesMaterialToken(normalized, ["aluminum", "aluminium", "アルミ", "铝材"])) {
    return "metal_aluminum";
  }
  if (includesMaterialToken(normalized, ["acrylic", "pmma", "アクリル", "亚克力"])) {
    return "plastic_acrylic";
  }
  if (normalized.includes("rubber")) {
    return normalized.includes("natural") ? "rubber_natural_rubber" : "rubber";
  }
  if (normalized.includes("canvas")) {
    return "fabric_canvas";
  }
  if (normalized.includes("fabric")) {
    return "fabric";
  }
  if (normalized.includes("cardboard")) {
    return "paper_cardboard";
  }
  if (normalized.includes("paper")) {
    return "paper";
  }
  if (normalized.includes("glass")) {
    return normalized.includes("clear") ? "glass_clear_glass" : "glass";
  }
  if (normalized.includes("marble")) {
    return "stone_marble";
  }
  if (normalized.includes("stone")) {
    return "stone";
  }
  if (normalized.includes("plastic") || normalized.includes("resin")) {
    return "plastic";
  }
  if (normalized.includes("metal")) {
    return "metal";
  }
  if (normalized.includes("wood")) {
    return "wood";
  }

  return defaultMaterialPreset;
}

export function buildPartMaterialAssignments(parts: PartMaterialAssignmentInput[]) {
  const byIndex = parts.map((part) => normalizeMaterialPreset(part.materialType));
  const byLabel: Record<string, MaterialPreset> = {};
  const sourceByIndex = parts.map((part) => part.materialType ?? "");
  const sourceByLabel: Record<string, string> = {};

  parts.forEach((part, index) => {
    const materialPreset = byIndex[index];
    const sourceMaterial = sourceByIndex[index];
    const labels = new Set([...(part.meshIds ?? []), part.name ?? ""]);

    for (const label of labels) {
      const normalizedLabel = normalizeMaterialLookupLabel(label);
      if (!normalizedLabel) {
        continue;
      }

      byLabel[normalizedLabel] = materialPreset;
      sourceByLabel[normalizedLabel] = sourceMaterial;
    }
  });

  return {
    byIndex,
    byLabel,
    sourceByIndex,
    sourceByLabel,
  };
}
