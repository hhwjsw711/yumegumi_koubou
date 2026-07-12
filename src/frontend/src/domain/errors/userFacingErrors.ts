const monthlySpendCapMessage =
  "AI生成の利用上限に達したため、現在は処理を実行できません。AI Studio の spend cap を確認してください。";

const lostConversationMessage =
  "会話状態が失われました。新しいセッションを開始してください。";

export function toUserFacingErrorMessage(
  error: unknown,
  fallback = "処理に失敗しました。",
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
      : "AIモデルへの接続に失敗しました。しばらく待ってから再試行してください。";
  }

  return rawMessage;
}
