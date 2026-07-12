import { Fragment, type ReactNode } from "react";

type MarkdownMessageContentProps = {
  content: string;
};

type MarkdownBlock =
  | {
      type: "heading";
      level: 1 | 2 | 3 | 4 | 5 | 6;
      content: string;
    }
  | {
      type: "paragraph";
      lines: string[];
    }
  | {
      type: "unordered-list";
      items: string[];
    }
  | {
      type: "ordered-list";
      items: string[];
    }
  | {
      type: "blockquote";
      lines: string[];
    };

type InlineToken = {
  type: "link" | "strong" | "emphasis" | "code";
  index: number;
  length: number;
  match: RegExpExecArray;
  priority: number;
};

const inlinePatterns: Array<{
  type: InlineToken["type"];
  regex: RegExp;
  priority: number;
}> = [
  {
    type: "link",
    regex: /\[([^\]]+)\]\((https?:\/\/[^\s)]+(?:\([^)]+\)[^\s)]*)*)\)/,
    priority: 0,
  },
  {
    type: "strong",
    regex: /\*\*(.+?)\*\*/,
    priority: 1,
  },
  {
    type: "emphasis",
    regex: /\*(.+?)\*/,
    priority: 2,
  },
  {
    type: "code",
    regex: /`([^`]+)`/,
    priority: 3,
  },
];

function normalizeMarkdown(content: string) {
  return content.replace(/\r\n?/g, "\n").trim();
}

function isBlankLine(line: string) {
  return line.trim().length === 0;
}

function isHeadingLine(line: string) {
  return /^(#{1,6})\s+(.+)$/.test(line.trim());
}

function isBlockquoteLine(line: string) {
  return /^\s*>\s?/.test(line);
}

function isUnorderedListLine(line: string) {
  return /^\s*[-*+]\s+/.test(line);
}

function isOrderedListLine(line: string) {
  return /^\s*\d+\.\s+/.test(line);
}

function startsNewBlock(line: string) {
  return (
    isHeadingLine(line) ||
    isBlockquoteLine(line) ||
    isUnorderedListLine(line) ||
    isOrderedListLine(line)
  );
}

function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const normalized = normalizeMarkdown(content);
  if (!normalized) {
    return [];
  }

  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];

  for (let index = 0; index < lines.length; ) {
    const line = lines[index];

    if (isBlankLine(line)) {
      index += 1;
      continue;
    }

    const headingMatch = line.trim().match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        content: headingMatch[2].trim(),
      });
      index += 1;
      continue;
    }

    if (isBlockquoteLine(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && isBlockquoteLine(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, "").trim());
        index += 1;
      }
      blocks.push({
        type: "blockquote",
        lines: quoteLines,
      });
      continue;
    }

    if (isUnorderedListLine(line)) {
      const items: string[] = [];
      while (index < lines.length && isUnorderedListLine(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*+]\s+/, "").trim());
        index += 1;
      }
      blocks.push({
        type: "unordered-list",
        items,
      });
      continue;
    }

    if (isOrderedListLine(line)) {
      const items: string[] = [];
      while (index < lines.length && isOrderedListLine(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+\.\s+/, "").trim());
        index += 1;
      }
      blocks.push({
        type: "ordered-list",
        items,
      });
      continue;
    }

    const paragraphLines: string[] = [];
    while (
      index < lines.length &&
      !isBlankLine(lines[index]) &&
      !startsNewBlock(lines[index])
    ) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }

    blocks.push({
      type: "paragraph",
      lines: paragraphLines,
    });
  }

  return blocks;
}

function findNextInlineToken(content: string): InlineToken | null {
  let nextToken: InlineToken | null = null;

  for (const pattern of inlinePatterns) {
    const match = pattern.regex.exec(content);
    if (!match || match.index < 0) {
      continue;
    }

    const candidate: InlineToken = {
      type: pattern.type,
      index: match.index,
      length: match[0].length,
      match,
      priority: pattern.priority,
    };

    if (
      !nextToken ||
      candidate.index < nextToken.index ||
      (candidate.index === nextToken.index && candidate.priority < nextToken.priority)
    ) {
      nextToken = candidate;
    }
  }

  return nextToken;
}

function renderInlineMarkdown(content: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let remaining = content;
  let index = 0;

  while (remaining.length > 0) {
    const token = findNextInlineToken(remaining);
    if (!token) {
      nodes.push(remaining);
      break;
    }

    if (token.index > 0) {
      nodes.push(remaining.slice(0, token.index));
    }

    if (token.type === "link") {
      nodes.push(
        <a
          key={`${keyPrefix}-link-${index}`}
          href={token.match[2]}
          target="_blank"
          rel="noreferrer"
        >
          {renderInlineMarkdown(token.match[1], `${keyPrefix}-link-label-${index}`)}
        </a>,
      );
    } else if (token.type === "strong") {
      nodes.push(
        <strong key={`${keyPrefix}-strong-${index}`}>
          {renderInlineMarkdown(token.match[1], `${keyPrefix}-strong-label-${index}`)}
        </strong>,
      );
    } else if (token.type === "emphasis") {
      nodes.push(
        <em key={`${keyPrefix}-em-${index}`}>
          {renderInlineMarkdown(token.match[1], `${keyPrefix}-em-label-${index}`)}
        </em>,
      );
    } else if (token.type === "code") {
      nodes.push(
        <code key={`${keyPrefix}-code-${index}`}>{token.match[1]}</code>,
      );
    }

    remaining = remaining.slice(token.index + token.length);
    index += 1;
  }

  return nodes;
}

function renderInlineLines(lines: string[], keyPrefix: string) {
  return lines.map((line, index) => (
    <Fragment key={`${keyPrefix}-line-${index}`}>
      {renderInlineMarkdown(line, `${keyPrefix}-inline-${index}`)}
      {index < lines.length - 1 ? <br /> : null}
    </Fragment>
  ));
}

export function MarkdownMessageContent({ content }: MarkdownMessageContentProps) {
  const blocks = parseMarkdownBlocks(content);
  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="chat-message-markdown">
      {blocks.map((block, index) => {
        if (block.type === "heading") {
          if (block.level === 1) {
            return <h1 key={`block-${index}`}>{renderInlineMarkdown(block.content, `h1-${index}`)}</h1>;
          }
          if (block.level === 2) {
            return <h2 key={`block-${index}`}>{renderInlineMarkdown(block.content, `h2-${index}`)}</h2>;
          }
          if (block.level === 3) {
            return <h3 key={`block-${index}`}>{renderInlineMarkdown(block.content, `h3-${index}`)}</h3>;
          }
          if (block.level === 4) {
            return <h4 key={`block-${index}`}>{renderInlineMarkdown(block.content, `h4-${index}`)}</h4>;
          }
          if (block.level === 5) {
            return <h5 key={`block-${index}`}>{renderInlineMarkdown(block.content, `h5-${index}`)}</h5>;
          }
          return <h6 key={`block-${index}`}>{renderInlineMarkdown(block.content, `h6-${index}`)}</h6>;
        }

        if (block.type === "unordered-list") {
          return (
            <ul key={`block-${index}`}>
              {block.items.map((item, itemIndex) => (
                <li key={`block-${index}-item-${itemIndex}`}>
                  {renderInlineMarkdown(item, `ul-${index}-${itemIndex}`)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ordered-list") {
          return (
            <ol key={`block-${index}`}>
              {block.items.map((item, itemIndex) => (
                <li key={`block-${index}-item-${itemIndex}`}>
                  {renderInlineMarkdown(item, `ol-${index}-${itemIndex}`)}
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === "blockquote") {
          return (
            <blockquote key={`block-${index}`}>
              {renderInlineLines(block.lines, `quote-${index}`)}
            </blockquote>
          );
        }

        return (
          <p key={`block-${index}`}>
            {renderInlineLines(block.lines, `paragraph-${index}`)}
          </p>
        );
      })}
    </div>
  );
}
