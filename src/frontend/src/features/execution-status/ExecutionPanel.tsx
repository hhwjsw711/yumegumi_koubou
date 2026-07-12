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
      title="実行状況"
      subtitle="AI の現在地と完了済みタスクを可視化"
    >
      <div className="phase-progress">
        {phases.map((phase) => (
          <div key={phase.label} className={`phase-pill phase-pill-${phase.status}`}>
            <span className="phase-dot" />
            <span>{phase.label}</span>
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
                    再実行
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
