import {
  recordDebugLog,
  snapshotErrorForDebug,
} from "../domain/debug/apiDebugLog";
import { browserMockSessionRepository } from "./browserMockSessionRepository";
import { httpSessionRepository } from "./httpSessionRepository";
import {
  hasReplaySession,
  replaySessionRepository,
} from "./replaySessionRepository";
import type { SessionRepository } from "./sessionRepository";

type RepositoryMode = "auto" | "http" | "browser" | "dummy-api";
type RuntimeResolvedMode = "http" | "browser" | null;

const configuredMode = resolveConfiguredMode();
let preferredMode: RuntimeResolvedMode = null;

function resolveConfiguredMode(): RepositoryMode {
  const configuredValue = import.meta.env.VITE_SESSION_REPOSITORY_MODE;

  switch (configuredValue) {
    case "http":
    case "browser":
    case "dummy-api":
      return configuredValue;
    default:
      return "auto";
  }
}

function shouldUseBrowserOnlyMode() {
  return configuredMode === "browser";
}

function shouldUseHttpOnlyMode() {
  return configuredMode === "http" || configuredMode === "dummy-api";
}

function shouldFallbackToBrowserMock(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("route not found") ||
    message.includes("endpoint")
  );
}

function warnBrowserFallback(error: unknown) {
  recordDebugLog({
    category: "repository",
    action: "http-fallback-to-browser",
    data: {
      configuredMode,
      preferredMode,
      error: snapshotErrorForDebug(error),
    },
  });
  console.warn("HTTP API was unavailable. Falling back to the browser mock repository.", error);
}

async function runWithFallback<T>(httpCall: () => Promise<T>, browserCall: () => Promise<T>) {
  if (shouldUseBrowserOnlyMode()) {
    return browserCall();
  }

  if (shouldUseHttpOnlyMode()) {
    return httpCall();
  }

  if (preferredMode === "browser") {
    return browserCall();
  }

  try {
    const result = await httpCall();
    preferredMode = "http";
    return result;
  } catch (error) {
    if (!shouldFallbackToBrowserMock(error)) {
      throw error;
    }

    preferredMode = "browser";
    warnBrowserFallback(error);
    return browserCall();
  }
}

function getReplayRepository(sessionId: string): SessionRepository | null {
  return hasReplaySession(sessionId) ? replaySessionRepository : null;
}

export const sessionRepository: SessionRepository = {
  async createSession() {
    if (shouldUseBrowserOnlyMode()) {
      return browserMockSessionRepository.createSession();
    }

    if (shouldUseHttpOnlyMode()) {
      return httpSessionRepository.createSession();
    }

    if (preferredMode === "browser") {
      return browserMockSessionRepository.createSession();
    }

    try {
      const session = await httpSessionRepository.createSession();
      preferredMode = "http";
      return session;
    } catch (error) {
      if (!shouldFallbackToBrowserMock(error)) {
        throw error;
      }

      preferredMode = "browser";
      warnBrowserFallback(error);
      return browserMockSessionRepository.createSession();
    }
  },

  async getMessages(sessionId) {
    const replayRepository = getReplayRepository(sessionId);
    if (replayRepository) {
      return replayRepository.getMessages(sessionId);
    }

    return runWithFallback(
      () => httpSessionRepository.getMessages(sessionId),
      () => browserMockSessionRepository.getMessages(sessionId),
    );
  },

  async sendMessage(input) {
    const replayRepository = getReplayRepository(input.sessionId);
    if (replayRepository) {
      return replayRepository.sendMessage(input);
    }

    return runWithFallback(
      () => httpSessionRepository.sendMessage(input),
      () => browserMockSessionRepository.sendMessage(input),
    );
  },

  async getTaskStatus(sessionId, taskId) {
    const replayRepository = getReplayRepository(sessionId);
    if (replayRepository) {
      return replayRepository.getTaskStatus(sessionId, taskId);
    }

    return runWithFallback(
      () => httpSessionRepository.getTaskStatus(sessionId, taskId),
      () => browserMockSessionRepository.getTaskStatus(sessionId, taskId),
    );
  },

  async getModelVersions(sessionId) {
    const replayRepository = getReplayRepository(sessionId);
    if (replayRepository) {
      return replayRepository.getModelVersions(sessionId);
    }

    return runWithFallback(
      () => httpSessionRepository.getModelVersions(sessionId),
      () => browserMockSessionRepository.getModelVersions(sessionId),
    );
  },

  async getModelDetail(sessionId, version) {
    const replayRepository = getReplayRepository(sessionId);
    if (replayRepository) {
      return replayRepository.getModelDetail(sessionId, version);
    }

    return runWithFallback(
      () => httpSessionRepository.getModelDetail(sessionId, version),
      () => browserMockSessionRepository.getModelDetail(sessionId, version),
    );
  },

  async getAssemblyData(sessionId, version, model) {
    const replayRepository = getReplayRepository(sessionId);
    if (replayRepository) {
      return replayRepository.getAssemblyData(sessionId, version, model);
    }

    return runWithFallback(
      () => httpSessionRepository.getAssemblyData(sessionId, version, model),
      () => browserMockSessionRepository.getAssemblyData(sessionId, version, model),
    );
  },
};
