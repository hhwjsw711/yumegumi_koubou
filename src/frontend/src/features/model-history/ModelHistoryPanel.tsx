import { SectionCard } from "../../components/common/SectionCard";
import { getSafetyStatusLabel } from "../../domain/session/labels";
import type { ModelVersion } from "../../types/api";

type ModelHistoryPanelProps = {
  versions: ModelVersion[];
  selectedModelId: string | null;
  compareModelIds: string[];
  onSelectModel: (modelId: string) => void;
  onToggleCompare: (modelId: string) => void;
};

export function ModelHistoryPanel({
  versions,
  selectedModelId,
  compareModelIds,
  onSelectModel,
  onToggleCompare,
}: ModelHistoryPanelProps) {
  return (
    <SectionCard
      title="モデル履歴"
      subtitle="過去の版へ戻す、比較する"
    >
      <div className="history-grid">
        {versions.map((version) => {
          const isSelected = selectedModelId === version.modelId;
          const isCompared = compareModelIds.includes(version.modelId);
          return (
            <article
              key={version.modelId}
              className={`version-card ${isSelected ? "version-card-selected" : ""}`}
            >
              <button
                type="button"
                className="version-card-button"
                onClick={() => onSelectModel(version.modelId)}
              >
                <img src={version.thumbnailUrl} alt={version.summaryParams.concept} />
                <div className="version-card-text">
                  <strong>v{version.versionNumber}</strong>
                  <p>{version.summaryParams.concept}</p>
                  <span>{getSafetyStatusLabel(version.safetyStatus)}</span>
                </div>
              </button>
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => onToggleCompare(version.modelId)}
              >
                {isCompared ? "比較解除" : "比較"}
              </button>
            </article>
          );
        })}
      </div>
    </SectionCard>
  );
}
