import type { ModelStatus, RunStatus, SafetyStatus } from "../../types/api";

export function getModelStatusLabel(status: ModelStatus) {
  switch (status) {
    case "Draft":
      return "草稿";
    case "Confirmed":
      return "已确认";
    case "Generating":
      return "生成中";
    case "Error":
      return "错误";
  }
}

export function getSafetyStatusLabel(status: SafetyStatus) {
  switch (status) {
    case "safe":
      return "安全";
    case "warning":
      return "待确认";
    case "unknown":
      return "未判定";
  }
}

export function getRunStatusLabel(status: RunStatus) {
  switch (status) {
    case "pending":
      return "等待中";
    case "running":
      return "运行中";
    case "success":
      return "已完成";
    case "warning":
      return "注意";
    case "error":
      return "错误";
    case "retrying":
      return "重试中";
  }
}
