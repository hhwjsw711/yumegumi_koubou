import type {
  AssemblyData,
  CreateSessionResult,
  Message,
  ModelDetail,
  ModelVersion,
  SendMessageInput,
  SendMessageAccepted,
  TaskStatusResult,
} from "../types/api";

export type SessionRepository = {
  createSession(): Promise<CreateSessionResult>;
  getMessages(sessionId: string): Promise<Message[]>;
  sendMessage(input: SendMessageInput): Promise<SendMessageAccepted>;
  getTaskStatus(sessionId: string, taskId: string): Promise<TaskStatusResult>;
  getModelVersions(sessionId: string): Promise<ModelVersion[]>;
  getModelDetail(sessionId: string, version: ModelVersion): Promise<ModelDetail>;
  getAssemblyData(
    sessionId: string,
    version: ModelVersion,
    model?: ModelDetail | null,
  ): Promise<AssemblyData>;
};
