const defaultThinkingMessage = "思考中...";

function looksLikeJapanese(text: string) {
  return /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
}

export function localizeTaskProgressMessage(message?: string | null) {
  const normalized = message?.trim();
  if (!normalized) {
    return defaultThinkingMessage;
  }

  if (
    looksLikeJapanese(normalized) ||
    /[\u4e00-\u9fff]/.test(normalized)
  ) {
    return normalized;
  }

  const lower = normalized.toLowerCase();

  if (
    lower.includes("assembly") ||
    lower.includes("instruction") ||
    lower.includes("step")
  ) {
    return "正在生成组装步骤...";
  }

  if (
    lower.includes("3d") ||
    lower.includes("obj") ||
    lower.includes("3dmodel") ||
    lower.includes("model")
  ) {
    return "正在生成3D模型...";
  }

  if (
    lower.includes("image") ||
    lower.includes("concept") ||
    lower.includes("render")
  ) {
    return "正在生成概念图...";
  }

  if (
    lower.includes("thinking") ||
    lower.includes("analy") ||
    lower.includes("start") ||
    lower.includes("queue") ||
    lower.includes("prepar")
  ) {
    return defaultThinkingMessage;
  }

  return defaultThinkingMessage;
}
