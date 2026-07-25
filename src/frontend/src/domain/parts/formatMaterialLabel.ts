import type { MaterialPreset } from "../model/materialPresets";
import { normalizeMaterialPreset } from "../model/materialPresets";

const materialLabelMap: Record<MaterialPreset, string> = {
  wood: "木材",
  wood_pine_wood: "松木",
  wood_plywood: "胶合板",
  wood_mdf: "MDF",
  metal: "金属",
  metal_steel: "钢材",
  metal_aluminum: "铝材",
  plastic: "塑料",
  plastic_acrylic: "亚克力",
  rubber: "橡胶",
  rubber_natural_rubber: "天然橡胶",
  fabric: "布料",
  fabric_canvas: "帆布",
  paper: "纸",
  paper_cardboard: "纸板",
  glass: "玻璃",
  glass_clear_glass: "透明玻璃",
  stone: "石材",
  stone_marble: "大理石",
  unknown: "未知",
};

export function formatMaterialLabel(materialType: string): string {
  if (!materialType) {
    return "未知";
  }

  // If the format is "category_ChineseName" (e.g. "wood_赤杨集成材"),
  // extract and return the Chinese part after the underscore.
  const underscoreIndex = materialType.indexOf("_");
  if (underscoreIndex >= 0) {
    const candidate = materialType.slice(underscoreIndex + 1);
    // If the part after underscore contains non-ASCII (Chinese/Japanese), use it directly
    if (candidate && /[^\x00-\x7F]/.test(candidate)) {
      return candidate;
    }
  }

  // Otherwise, try to resolve through the preset system
  const preset = normalizeMaterialPreset(materialType);
  return materialLabelMap[preset] ?? materialType;
}
