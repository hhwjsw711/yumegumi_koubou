import { SectionCard } from "../../components/common/SectionCard";
import { getRunStatusLabel } from "../../domain/session/labels";
import type { AgentRun, RunStatus } from "../../types/api";

type ExecutionPanelProps = {
  agentRuns: AgentRun[];
};

type PhaseItem = {
  label: string;
  status: RunStatus;
};

function resolvePhaseStatus(agentRuns: AgentRun[]): PhaseItem[] {
  const labels = [
    "要件整理",
    "イメージ案生成",
    "3D モデル生成",
    "部品抽出",
    "安全性確認",
    "手順生成",
    "購買候補取得",
  ];

  const phaseDisplayLabels: Record<string, string> = {
    "要件整理": "需求整理",
    "イメージ案生成": "效果图生成",
    "3D モデル生成": "3D模型生成",
    "部品抽出": "部件提取",
    "安全性確認": "安全确认",
    "手順生成": "步骤生成",
    "購買候補取得": "采购候选获取",
  };

  return labels.map((label) => {
    const matched = agentRuns.find((run) => {
      if (label === "手順生成") {
        return run.label.includes("手順");
      }
      return run.label.includes(label);
    });

    return {
      label,
      status: matched?.status ?? "pending",
    };
  });
}

export function ExecutionPanel({ agentRuns }: ExecutionPanelProps) {
  const phases = resolvePhaseStatus(agentRuns);

  return (
    <SectionCard
      title="执行状况"
      subtitle="可视化AI当前位置与已完成任务"
    >
      <div className="phase-progress">
        {phases.map((phase) => (
          <div key={phase.label} className={`phase-pill phase-pill-${phase.status}`}>
            <span className="phase-dot" />
            <span>{phaseDisplayLabels[phase.label] ?? phase.label}</span>
          </div>
        ))}
      </div>
      <div className="run-list">
        {agentRuns.map((run) => (
          <details key={run.id} className={`run-card run-card-${run.status}`}>
            <summary className="run-summary">
              <div>
                <strong>{run.label}</strong>
                <p>
                  {run.agent} ・ {run.summary}
                </p>
              </div>
              <div className="run-summary-meta">
                <span className={`status-pill status-pill-${run.status}`}>
                  {getRunStatusLabel(run.status)}
                </span>
                <span>{run.startedAt}</span>
              </div>
            </summary>
            <div className="run-detail">
              <p>{run.detail}</p>
              <div className="run-detail-footer">
                <span>
                  {run.startedAt}
                  {run.endedAt ? ` - ${run.endedAt}` : ""}
                </span>
                {run.status === "error" && (
                  <button type="button" className="button button-ghost">
                     重新执行
                  </button>
                )}
              </div>
            </div>
          </details>
        ))}
      </div>
    </SectionCard>
  );
}
