import type { MaterialPreset } from "../model/materialPresets";
import { normalizeMaterialPreset } from "../model/materialPresets";

const materialLabelMap: Record<MaterialPreset, string> = {
  wood: "木材",
  wood_pine_wood: "パイン材",
  wood_plywood: "合板",
  wood_mdf: "MDF",
  metal: "金属",
  metal_steel: "スチール",
  metal_aluminum: "アルミ",
  plastic: "プラスチック",
  plastic_acrylic: "アクリル",
  rubber: "ゴム",
  rubber_natural_rubber: "天然ゴム",
  fabric: "布",
  fabric_canvas: "キャンバス",
  paper: "紙",
  paper_cardboard: "段ボール",
  glass: "ガラス",
  glass_clear_glass: "透明ガラス",
  stone: "石",
  stone_marble: "大理石",
  unknown: "不明",
};

export function formatMaterialLabel(materialType: string): string {
  if (!materialType) {
    return "不明";
  }

  // If the format is "category_JapaneseName" (e.g. "wood_アカシア集成材"),
  // extract and return the Japanese part after the underscore.
  const underscoreIndex = materialType.indexOf("_");
  if (underscoreIndex >= 0) {
    const candidate = materialType.slice(underscoreIndex + 1);
    // If the part after underscore contains non-ASCII (Japanese), use it directly
    if (candidate && /[^\x00-\x7F]/.test(candidate)) {
      return candidate;
    }
  }

  // Otherwise, try to resolve through the preset system
  const preset = normalizeMaterialPreset(materialType);
  return materialLabelMap[preset] ?? materialType;
}
