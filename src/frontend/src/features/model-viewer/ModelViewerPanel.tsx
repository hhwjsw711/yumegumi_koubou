import { EmptyState } from "../../components/common/EmptyState";
import { SectionCard } from "../../components/common/SectionCard";
import type { MaterialPreset } from "../../domain/model/materialPresets";
import { formatPartDimensions } from "../../domain/parts/formatPartDimensions";
import { formatMaterialLabel } from "../../domain/parts/formatMaterialLabel";
import type { ModelDetail } from "../../types/api";
import { ObjCanvasViewer } from "./ObjCanvasViewer";

type ModelViewerPanelProps = {
  model: ModelDetail | null;
  selectedPartId: string | null;
  selectedMaterialPreset: MaterialPreset;
  onSelectPart: (partId: string | null) => void;
};

export function ModelViewerPanel({
  model,
  selectedPartId,
  selectedMaterialPreset,
  onSelectPart,
}: ModelViewerPanelProps) {
  if (!model) {
    return (
      <SectionCard title="3Dモデル表示" subtitle="最新のモデルをここに表示します">
        <EmptyState
          title="3Dモデルがありません"
          description="チャットで3Dモデル作成を指示すると、ここにOBJモデルを表示します。"
        />
      </SectionCard>
    );
  }

  const selectedPart = selectedPartId
    ? model.parts.find((part) => part.partId === selectedPartId) ?? null
    : null;
  const highlightedMeshIds = selectedPart?.meshIds ?? [];

  return (
    <SectionCard
      title="3Dモデル表示"
      subtitle="右側の部品一覧から部品を選ぶと、ビュー上で対象部品を強調表示します"
    >
      <div className="model-viewer-layout">
        <div className="model-viewer-primary">
          <ObjCanvasViewer
            objUrl={model.objUrl}
            selectedMaterialPreset={selectedMaterialPreset}
            partMaterials={model.parts}
            partColors={model.parts.map((part) => part.colorCode)}
            highlightMeshIds={highlightedMeshIds}
            dimensions={model.summaryParams}
            overlayTitle={selectedPart ? `選択中の部品: ${selectedPart.name}` : "3Dモデル"}
            overlayDescription="ドラッグで回転 / Shift+ドラッグで移動 / ホイールでズーム"
          />

          {selectedPart ? (
            <div className="viewer-summary model-viewer-selection-summary">
              <div className="part-summary-card model-viewer-selection-card">
                <div
                  className="part-color-chip"
                  style={{ backgroundColor: selectedPart.colorCode }}
                />
                <div>
                  <strong>{selectedPart.name}</strong>
                  <p>{formatPartDimensions(selectedPart.dimensions)}</p>
                </div>
              </div>
              <dl className="definition-list model-viewer-selection-definition-list">
                <div>
                  <dt>材質</dt>
                  <dd>{formatMaterialLabel(selectedPart.materialType)}</dd>
                </div>
                <div>
                  <dt>数量</dt>
                  <dd>{selectedPart.quantity ?? 1}</dd>
                </div>
              </dl>
            </div>
          ) : null}
        </div>

        <aside className="model-viewer-aside">
          <div className="viewer-summary">
            <h3>部品一覧</h3>
            <div className="part-list model-part-list">
              {model.parts.map((part) => {
                const isSelected = selectedPart?.partId === part.partId;

                return (
                  <button
                    key={part.partId}
                    type="button"
                    className={`part-list-item ${isSelected ? "part-list-item-selected" : ""}`}
                    onClick={() => onSelectPart(isSelected ? null : part.partId)}
                  >
                    <span className="part-dot" style={{ backgroundColor: part.colorCode }} />
                    <span>{part.name}</span>
                    <span className="part-material">{formatMaterialLabel(part.materialType)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </SectionCard>
  );
}
