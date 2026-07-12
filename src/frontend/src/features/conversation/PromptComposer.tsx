import { type DragEvent, useEffect, useRef, useState } from "react";
import { SectionCard } from "../../components/common/SectionCard";

type PromptComposerProps = {
  onSend: (text: string, files: File[]) => Promise<void>;
  disabled?: boolean;
  embedded?: boolean;
};

const imageFileExtensions = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".avif"];

export function PromptComposer({ onSend, disabled, embedded }: PromptComposerProps) {
  const [text, setText] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isSending, setIsSending] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const trimmed = text.trim();
  const canSend = !disabled && !isSending && trimmed.length > 0;

  function isImageFile(file: File) {
    if (file.type.startsWith("image/")) {
      return true;
    }

    const lowercaseName = file.name.toLowerCase();
    return imageFileExtensions.some((extension) => lowercaseName.endsWith(extension));
  }

  function extractImageFiles(files: FileList | File[]) {
    return Array.from(files).filter(isImageFile);
  }

  function extractDroppedImageFiles(event: DragEvent<HTMLElement>) {
    const directFiles = extractImageFiles(event.dataTransfer.files);
    if (directFiles.length > 0) {
      return directFiles;
    }

    const itemFiles = Array.from(event.dataTransfer.items ?? [])
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    return extractImageFiles(itemFiles);
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (disabled || isSending) {
      return;
    }

    const transferTypes = Array.from(event.dataTransfer.types);
    const canContainFiles =
      transferTypes.length === 0 ||
      transferTypes.includes("Files") ||
      Array.from(event.dataTransfer.items ?? []).some((item) => item.kind === "file");
    if (!canContainFiles) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    if (disabled || isSending) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const files = extractDroppedImageFiles(event);
    if (files.length === 0) {
      return;
    }

    setSelectedFiles(files);
  }

  function syncTextareaHeight() {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }

    textarea.style.height = "0px";
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, 58), 220);
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > nextHeight ? "auto" : "hidden";
  }

  useEffect(() => {
    syncTextareaHeight();
  }, [text]);

  async function handleSend() {
    if (!canSend) {
      return;
    }

    setIsSending(true);
    try {
      await onSend(trimmed, selectedFiles);
      setText("");
      setSelectedFiles([]);
      window.requestAnimationFrame(() => syncTextareaHeight());
    } finally {
      setIsSending(false);
    }
  }

  const sendButton = (
    <button
      type="button"
      className="button button-primary chat-send-button"
      onClick={() => void handleSend()}
      disabled={!canSend}
      aria-label="送信"
      title="送信"
    >
      {isSending ? "..." : <span className="chat-send-glyph" aria-hidden="true" />}
    </button>
  );

  const imageButton = (
    <button
      type="button"
      className="button chat-image-button"
      onClick={() => inputRef.current?.click()}
      disabled={disabled || isSending}
      aria-label="画像を添付"
      title="画像を添付"
    >
      <svg className="chat-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M5 7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle cx="9" cy="10" r="1.4" fill="currentColor" />
        <path
          d="m8 16 3.1-3.1a1.2 1.2 0 0 1 1.7 0L16 16m-2.25-2.25 1.1-1.1a1.2 1.2 0 0 1 1.7 0L19 15"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );

  const content = (
    <div onDragOverCapture={handleDragOver} onDropCapture={handleDrop}>
      <div
        className="chat-input-surface"
      >
        <textarea
          ref={textareaRef}
          className="prompt-textarea chat-prompt-textarea"
          placeholder="作りたい家具の要望を書いてください。"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onInput={() => syncTextareaHeight()}
          rows={1}
          disabled={disabled || isSending}
        />
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = extractImageFiles(event.target.files ?? []);
          setSelectedFiles(files);
        }}
      />
      {selectedFiles.length > 0 ? (
        <div className="file-pill-row">
          {selectedFiles.map((file) => (
            <span key={`${file.name}-${file.size}`} className="file-pill">
              {file.name}
            </span>
          ))}
        </div>
      ) : null}

      <div className="composer-actions chat-composer-footer">
        <div className="chat-action-row">
          {imageButton}
          {sendButton}
        </div>
      </div>
    </div>
  );

  if (embedded) {
    return <section className="chat-composer-card chat-composer-card-embedded">{content}</section>;
  }

  return (
    <SectionCard
      title="メッセージ送信"
      subtitle="テキストと画像で要望を送信"
      className="chat-composer-card"
    >
      {content}
    </SectionCard>
  );
}
