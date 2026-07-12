/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_SESSION_REPOSITORY_MODE?: "auto" | "http" | "browser" | "dummy-api";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
