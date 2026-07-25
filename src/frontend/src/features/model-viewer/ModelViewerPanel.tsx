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
      <SectionCard title="3D模型显示" subtitle="最新模型将在此显示">
        <EmptyState
          title="暂无3D模型"
          description="在聊天中指示创建3D模型后，将在此显示OBJ模型。"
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
      title="3D模型显示"
      subtitle="从右侧部件列表选择部件，视图上将高亮显示该部件"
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
            overlayTitle={selectedPart ? `选中部件: ${selectedPart.name}` : "3D模型"}
            overlayDescription="拖拽旋转 / Shift+拖拽平移 / 滚轮缩放"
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
                  <dt>材质</dt>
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
            <h3>部件列表</h3>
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
