import { useEffect, useRef } from "react";
import { SectionCard } from "../../components/common/SectionCard";
import { stripEmbeddedImageMarkdown } from "../../domain/messages/stripEmbeddedImageMarkdown";
import type { Message } from "../../types/api";
import { MarkdownMessageContent } from "./MarkdownMessageContent";

type ConversationPanelProps = {
  messages: Message[];
  embedded?: boolean;
};

function formatRoleLabel(role: Message["role"]) {
  if (role === "user") {
    return "あなた";
  }
  if (role === "system") {
    return "システム";
  }
  return "夢組工房";
}

function getAvatarSource(role: Message["role"]) {
  if (role === "user") {
    return "/user-avatar.svg";
  }

  return "/brand-logo-icon.png";
}

function getAvatarAlt(role: Message["role"]) {
  if (role === "user") {
    return "ユーザー";
  }
  if (role === "system") {
    return "システム";
  }

  return "夢組工房";
}

function formatMessageTime(value: string) {
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return new Intl.DateTimeFormat("ja-JP", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  }

  if (value.includes("T") && value.length >= 16) {
    return value.slice(11, 16);
  }

  return value.slice(-5);
}

export function ConversationPanel({ messages, embedded }: ConversationPanelProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastMessage = messages[messages.length - 1];
  const lastMessageKey = [
    lastMessage?.id ?? "",
    lastMessage?.createdAt ?? "",
    lastMessage?.content ?? "",
    lastMessage?.isPending ? "1" : "0",
    (lastMessage?.imageUrls ?? []).join("|"),
  ].join("::");

  function scrollToBottom() {
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }

    container.scrollTo({
      top: container.scrollHeight,
      behavior: "auto",
    });
  }

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      scrollToBottom();
    });

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [messages.length, lastMessageKey]);

  const content = (
    <div ref={scrollContainerRef} className="message-list chat-message-list chat-line-window">
      {messages.map((message) => {
        const displayContent = stripEmbeddedImageMarkdown(
          message.content,
          message.imageUrls ?? [],
        ).trim();

        return (
          <article
            key={message.id}
            className={`chat-message-row chat-message-row-${message.role}`}
          >
            {message.role !== "user" && (
              <div className={`chat-avatar chat-avatar-${message.role}`}>
                <img
                  className="chat-avatar-image"
                  src={getAvatarSource(message.role)}
                  alt={getAvatarAlt(message.role)}
                />
              </div>
            )}
            <div className="chat-message-stack">
              {message.role !== "user" && (
                <div className="chat-message-author">{formatRoleLabel(message.role)}</div>
              )}
              <div
                className={`message-bubble message-bubble-${message.role} chat-message-bubble ${
                  message.isPending ? "chat-message-bubble-pending" : ""
                }`}
              >
                {displayContent ? <MarkdownMessageContent content={displayContent} /> : null}
                {message.isPending ? (
                  <div className="chat-message-loading" aria-label="読み込み中">
                    <span />
                    <span />
                    <span />
                  </div>
                ) : null}
                {message.imageUrls && message.imageUrls.length > 0 ? (
                  <div className="chat-message-image-grid">
                    {message.imageUrls.map((imageUrl) => (
                      <img
                        key={imageUrl}
                        className="chat-message-image"
                        src={imageUrl}
                        onLoad={() => scrollToBottom()}
                        alt={displayContent || "送信画像"}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
              <div className={`message-meta chat-message-meta chat-message-meta-${message.role}`}>
                <time>{formatMessageTime(message.createdAt)}</time>
              </div>
            </div>
            {message.role === "user" && (
              <div className={`chat-avatar chat-avatar-${message.role}`}>
                <img
                  className="chat-avatar-image"
                  src={getAvatarSource(message.role)}
                  alt={getAvatarAlt(message.role)}
                />
              </div>
            )}
          </article>
        );
      })}
    </div>
  );

  if (embedded) {
    return <section className="chat-thread-card chat-thread-card-embedded">{content}</section>;
  }

  return (
    <SectionCard title="会話" subtitle="メッセージ履歴" className="chat-thread-card">
      {content}
    </SectionCard>
  );
}
