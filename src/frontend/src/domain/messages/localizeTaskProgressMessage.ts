const defaultThinkingMessage = "考えています...";

function looksLikeJapanese(text: string) {
  return /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
}

export function localizeTaskProgressMessage(message?: string | null) {
  const normalized = message?.trim();
  if (!normalized) {
    return defaultThinkingMessage;
  }

  if (looksLikeJapanese(normalized)) {
    return normalized;
  }

  const lower = normalized.toLowerCase();

  if (
    lower.includes("assembly") ||
    lower.includes("instruction") ||
    lower.includes("step")
  ) {
    return "組み立て手順を生成しています...";
  }

  if (
    lower.includes("3d") ||
    lower.includes("obj") ||
    lower.includes("3dmodel") ||
    lower.includes("model")
  ) {
    return "3Dモデルを生成しています...";
  }

  if (
    lower.includes("image") ||
    lower.includes("concept") ||
    lower.includes("render")
  ) {
    return "イメージ案を生成しています...";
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
