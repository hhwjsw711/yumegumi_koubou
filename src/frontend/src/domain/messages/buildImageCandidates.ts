import type { ImageCandidate, Message } from "../../types/api";
import { stripEmbeddedImageMarkdown } from "./stripEmbeddedImageMarkdown";

export function buildImageCandidates(messages: Message[]): ImageCandidate[] {
  return messages
    .flatMap((message) =>
      (message.imageUrls ?? []).map((imageUrl, index) => ({
        id: `${message.id}-image-${index}`,
        imageUrl,
        promptSummary: stripEmbeddedImageMarkdown(message.content, message.imageUrls ?? []),
        isSelected: false,
        createdAt: message.createdAt,
      })),
    )
    .reverse();
}
