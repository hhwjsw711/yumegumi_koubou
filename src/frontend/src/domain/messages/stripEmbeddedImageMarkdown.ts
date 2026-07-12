function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compactWhitespace(value: string) {
  return value
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function stripEmbeddedImageMarkdown(
  content: string,
  imageUrls: string[] = [],
) {
  if (!content.includes("![")) {
    return compactWhitespace(content);
  }

  let nextContent = content;

  if (imageUrls.length > 0) {
    for (const imageUrl of imageUrls) {
      const escapedUrl = escapeRegExp(imageUrl);
      const pattern = new RegExp(`!\\[[^\\]]*\\]\\(${escapedUrl}\\)`, "g");
      nextContent = nextContent.replace(pattern, "");
    }
  }

  nextContent = nextContent.replace(/!\[[^\]]*]\((?:[^()]+|\([^)]*\))*\)/g, "");
  return compactWhitespace(nextContent);
}
