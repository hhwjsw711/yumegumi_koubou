import type { ModelStatus, RunStatus, SafetyStatus } from "../../types/api";

export function getModelStatusLabel(status: ModelStatus) {
  switch (status) {
    case "Draft":
      return "下書き";
    case "Confirmed":
      return "確定";
    case "Generating":
      return "生成中";
    case "Error":
      return "エラー";
  }
}

export function getSafetyStatusLabel(status: SafetyStatus) {
  switch (status) {
    case "safe":
      return "確認済み";
    case "warning":
      return "要確認";
    case "unknown":
      return "未判定";
  }
}

export function getRunStatusLabel(status: RunStatus) {
  switch (status) {
    case "pending":
      return "待機中";
    case "running":
      return "実行中";
    case "success":
      return "完了";
    case "warning":
      return "注意";
    case "error":
      return "エラー";
    case "retrying":
      return "再試行中";
  }
}
