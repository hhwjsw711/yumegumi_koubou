const SESSION_TITLES_STORAGE_KEY = "yumegumi:session-titles";

function canUseLocalStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readSessionTitleMap() {
  if (!canUseLocalStorage()) {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(SESSION_TITLES_STORAGE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

function writeSessionTitleMap(sessionTitles: Record<string, string>) {
  if (!canUseLocalStorage()) {
    return;
  }

  try {
    window.localStorage.setItem(SESSION_TITLES_STORAGE_KEY, JSON.stringify(sessionTitles));
  } catch {
    // Ignore storage failures and keep the app usable.
  }
}

export function getPersistedSessionTitle(sessionId: string) {
  return readSessionTitleMap()[sessionId] ?? null;
}

export function setPersistedSessionTitle(sessionId: string, title: string | null | undefined) {
  const sessionTitles = readSessionTitleMap();
  const normalizedTitle = title?.trim() ?? "";

  if (!normalizedTitle) {
    delete sessionTitles[sessionId];
    writeSessionTitleMap(sessionTitles);
    return null;
  }

  sessionTitles[sessionId] = normalizedTitle;
  writeSessionTitleMap(sessionTitles);
  return normalizedTitle;
}
