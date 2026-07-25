import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { downloadDebugLogFile } from "../../domain/debug/apiDebugLog";
import { toUserFacingErrorMessage } from "../../domain/errors/userFacingErrors";
import {
  getSessionHistory,
  removeSessionHistory,
  type SessionHistoryEntry,
} from "../../domain/session/sessionHistory";
import { sessionRepository } from "../../repositories/appSessionRepository";
import { importReplayLogFile } from "../../repositories/replaySessionRepository";
import type { Session } from "../../types/api";

type AppHeaderProps = {
  session: Session;
  canExportPdf?: boolean;
  isExportingPdf?: boolean;
  onExportPdf?: () => void;
  onSessionTitleChange?: (title: string) => void;
};

type PopoverPosition = {
  top: number;
  left: number;
  width: number;
};

const menuPopoverGap = 10;
const menuPopoverMaxWidth = 380;
const menuPopoverViewportPadding = 20;

function formatHistoryDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function getLocationLabel(entry: SessionHistoryEntry) {
  if (entry.lastVisitedPath.includes("/parts/")) {
    return "部件详情";
  }

  return "工作区";
}

export function AppHeader({
  session,
  canExportPdf = false,
  isExportingPdf = false,
  onExportPdf,
  onSessionTitleChange,
}: AppHeaderProps) {
  const navigate = useNavigate();
  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuPanelRef = useRef<HTMLDivElement | null>(null);
  const replayInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [titleDraft, setTitleDraft] = useState(session.title);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isHistoryExpanded, setIsHistoryExpanded] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<SessionHistoryEntry[]>([]);
  const [popoverPosition, setPopoverPosition] = useState<PopoverPosition | null>(null);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [isImportingReplay, setIsImportingReplay] = useState(false);

  useEffect(() => {
    setTitleDraft(session.title);
  }, [session.sessionId, session.title]);

  useEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    const syncPopoverPosition = () => {
      const anchor = menuAnchorRef.current;
      if (!anchor) {
        return;
      }

      const rect = anchor.getBoundingClientRect();
      const width = Math.min(
        menuPopoverMaxWidth,
        window.innerWidth - menuPopoverViewportPadding * 2,
      );
      const left = Math.min(
        Math.max(menuPopoverViewportPadding, rect.right - width),
        window.innerWidth - width - menuPopoverViewportPadding,
      );

      setPopoverPosition({
        top: rect.bottom + menuPopoverGap,
        left,
        width,
      });
    };

    setHistoryEntries(getSessionHistory());
    syncPopoverPosition();

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuAnchorRef.current?.contains(target) || menuPanelRef.current?.contains(target)) {
        return;
      }

      setIsMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", syncPopoverPosition);
    window.addEventListener("scroll", syncPopoverPosition, true);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", syncPopoverPosition);
      window.removeEventListener("scroll", syncPopoverPosition, true);
    };
  }, [isMenuOpen]);

  function commitSessionTitle() {
    const normalizedTitle = titleDraft.trim();
    if (!normalizedTitle) {
      setTitleDraft(session.title);
      return;
    }

    setTitleDraft(normalizedTitle);
    if (normalizedTitle !== session.title) {
      onSessionTitleChange?.(normalizedTitle);
    }
  }

  function handleSessionTitleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      commitSessionTitle();
      titleInputRef.current?.blur();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setTitleDraft(session.title);
      titleInputRef.current?.blur();
    }
  }

  function focusSessionTitleInput() {
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }

  async function handleCreateSession() {
    setIsMenuOpen(false);
    setIsCreatingSession(true);

    try {
      const nextSession = await sessionRepository.createSession();
      navigate(`/sessions/${nextSession.sessionId}/workspace`);
    } catch (error) {
      window.alert(
        toUserFacingErrorMessage(error, "启动新会话失败。"),
      );
    } finally {
      setIsCreatingSession(false);
    }
  }

  function handleOpenReplayImport() {
    setIsMenuOpen(false);
    replayInputRef.current?.click();
  }

  async function handleReplayFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setIsImportingReplay(true);

    try {
      const replaySession = await importReplayLogFile(file);
      navigate(`/sessions/${replaySession.sessionId}/workspace`);
    } catch (error) {
      window.alert(
        toUserFacingErrorMessage(error, "日志文件恢复失败。"),
      );
    } finally {
      setIsImportingReplay(false);
    }
  }

  function handleDownloadDebugLog() {
    setIsMenuOpen(false);
    downloadDebugLogFile({
      sessionId: session.sessionId,
      sessionTitle: session.title,
    });
  }

  const menuPopover =
    isMenuOpen && popoverPosition
      ? createPortal(
          <div
            ref={menuPanelRef}
            className="history-popover"
            role="dialog"
            aria-label="菜单"
            style={{
              top: `${popoverPosition.top}px`,
              left: `${popoverPosition.left}px`,
              width: `${popoverPosition.width}px`,
            }}
          >
            <div className="history-popover-head">
              <strong>菜单</strong>
            </div>
            <div className="header-menu-actions">
              <button
                type="button"
                className="header-menu-action"
                onClick={() => {
                  setHistoryEntries(getSessionHistory());
                  setIsHistoryExpanded((current) => !current);
                }}
              >
                 <span>查看历史</span>
                <strong>{isHistoryExpanded ? "−" : "+"}</strong>
              </button>
              <button
                type="button"
                className="header-menu-action"
                disabled={isImportingReplay}
                onClick={handleOpenReplayImport}
              >
                 <span>{isImportingReplay ? "恢复中..." : "从日志恢复"}</span>
              </button>
              <button
                type="button"
                className="header-menu-action"
                onClick={handleDownloadDebugLog}
              >
                 <span>调试日志输出</span>
              </button>
            </div>
            {isHistoryExpanded ? (
              <>
                <div className="header-menu-divider" />
                {historyEntries.length === 0 ? (
                  <div className="history-popover-empty">
                     <p>暂无历史记录。</p>
                     <span>在此浏览器中打开的会话将在此显示。</span>
                  </div>
                ) : (
                  <div className="history-popover-list">
                    {historyEntries.map((entry) => (
                      <div
                        key={entry.sessionId}
                        className={`history-popover-item ${
                          entry.sessionId === session.sessionId
                            ? "history-popover-item-current"
                            : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="history-popover-item-button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            navigate(entry.lastVisitedPath);
                          }}
                        >
                          <div className="history-popover-item-head">
                            <strong>{entry.title}</strong>
                            <span>{formatHistoryDate(entry.lastVisitedAt)}</span>
                          </div>
                          <div className="history-popover-item-meta">
                            <span>{getLocationLabel(entry)}</span>
                            <span>v{entry.lastModelVersion ?? "-"}</span>
                            {entry.sessionId === session.sessionId ? (
                               <span>当前会话</span>
                            ) : null}
                          </div>
                        </button>
                        <button
                          type="button"
                          className="history-popover-remove-button"
                          aria-label={`${entry.title} 从历史中移除`}
                          onClick={() => {
                            removeSessionHistory(entry.sessionId);
                            setHistoryEntries(getSessionHistory());
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : null}
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <header className="app-header panel">
        <div className="app-header-left">
          <div className="brand-mark">
             <img className="brand-mark-image" src="/brand-logo-icon.png" alt="梦组工坊" />
          </div>
          <div>
             <div className="brand-kicker">梦组工坊</div>
            <div className="brand-title-editable">
              <input
                ref={titleInputRef}
                type="text"
                className="brand-title-input"
                value={titleDraft}
                 aria-label="会话名称"
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={commitSessionTitle}
                onKeyDown={handleSessionTitleKeyDown}
              />
              <button
                type="button"
                className="brand-title-edit-button"
                 aria-label="编辑会话名称"
                onClick={focusSessionTitleInput}
              >
                ✎
              </button>
            </div>
          </div>
        </div>
        <div className="app-header-actions">
          <input
            ref={replayInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={handleReplayFileSelected}
          />
          <button
            type="button"
            className="button button-secondary"
            disabled={isCreatingSession || isImportingReplay}
            onClick={handleCreateSession}
          >
            {isCreatingSession ? "新建中..." : "新建会话"}
          </button>
          <div className="history-popover-anchor" ref={menuAnchorRef}>
            <button
              type="button"
              className={`button button-ghost button-icon-only ${
                isMenuOpen ? "button-ghost-active" : ""
              }`}
              aria-expanded={isMenuOpen}
              aria-haspopup="dialog"
              aria-label="打开菜单"
              onClick={() => setIsMenuOpen((current) => !current)}
            >
              <span className="hamburger-icon" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </button>
          </div>
          <button
            type="button"
            className="button button-primary"
            disabled={!canExportPdf || isExportingPdf}
            onClick={onExportPdf}
          >
            {isExportingPdf ? "PDF导出中..." : "导出步骤书PDF"}
          </button>
        </div>
      </header>
      {menuPopover}
    </>
  );
}
