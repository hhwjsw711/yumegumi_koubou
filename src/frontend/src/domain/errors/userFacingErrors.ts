const monthlySpendCapMessage =
  "AI生成的使用额度已达上限，当前无法执行处理。请检查 AI Studio 的 spend cap 设置。";

const lostConversationMessage =
  "会话状态已丢失。请开始新的会话。";

export function toUserFacingErrorMessage(
  error: unknown,
  fallback = "处理失败。",
): string {
  const rawMessage =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";

  if (!rawMessage) {
    return fallback;
  }

  const normalizedMessage = rawMessage.toLowerCase();

  if (
    normalizedMessage.includes("monthly spending cap") ||
    normalizedMessage.includes("ai.studio/spend") ||
    (normalizedMessage.includes("resource_exhausted") &&
      normalizedMessage.includes("429"))
  ) {
    return monthlySpendCapMessage;
  }

  if (
    normalizedMessage.includes("failed to initialize conversation") ||
    normalizedMessage.includes("failed to create agent") ||
    (normalizedMessage.includes("conversation") &&
      normalizedMessage.includes("not found") &&
      normalizedMessage.includes("/app/data/sessions")) ||
    normalizedMessage.includes("agent_error")
  ) {
    return lostConversationMessage;
  }

  if (normalizedMessage.includes("model unreachable")) {
    return normalizedMessage.includes("429")
      ? monthlySpendCapMessage
      : "AI模型连接失败。请稍后重试。";
  }

  return rawMessage;
}
