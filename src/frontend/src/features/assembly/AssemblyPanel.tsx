import { useEffect, useState } from "react";
import { EmptyState } from "../../components/common/EmptyState";
import { SectionCard } from "../../components/common/SectionCard";
import { resolveAssemblyStepPartEntries } from "../../domain/assembly/resolveAssemblyStepParts";
import type { MaterialPreset } from "../../domain/model/materialPresets";
import { formatMaterialLabel } from "../../domain/parts/formatMaterialLabel";
import { formatPartDimensions } from "../../domain/parts/formatPartDimensions";
import type { AssemblyData, ModelDetail } from "../../types/api";
import { ObjCanvasViewer } from "../model-viewer/ObjCanvasViewer";

type AssemblyPanelProps = {
  assemblyData: AssemblyData | null;
  model: ModelDetail | null;
  selectedPartId: string | null;
  selectedMaterialPreset: MaterialPreset;
  onSelectPart: (partId: string | null) => void;
};

function normalizeFastenerSize(size: string | undefined) {
  if (!size) {
    return null;
  }

  const normalized = size.trim().toLowerCase();
  if (normalized === "indoor" || normalized === "water-resistant") {
    return null;
  }

  return size;
}

function formatFastenerMeta(
  fastener: NonNullable<AssemblyData["steps"][number]["fasteners"]>[number],
) {
  return [
    normalizeFastenerSize(fastener.size),
    typeof fastener.quantity === "number" ? `数量 ${fastener.quantity}` : null,
  ]
    .filter(Boolean)
    .join(" / ");
}

function formatFastenerSummaryMeta(
  fastener: NonNullable<AssemblyData["fastenerSummary"]>[number],
) {
  return [
    normalizeFastenerSize(fastener.size),
    typeof fastener.quantity === "number" ? `数量 ${fastener.quantity}` : null,
  ]
    .filter(Boolean)
    .join(" / ");
}

export function AssemblyPanel({
  assemblyData,
  model,
  selectedPartId,
  selectedMaterialPreset,
  onSelectPart,
}: AssemblyPanelProps) {
  const [selectedStepPartKeys, setSelectedStepPartKeys] = useState<Record<number, string | null>>(
    {},
  );

  useEffect(() => {
    setSelectedStepPartKeys({});
  }, [assemblyData?.modelId, model?.modelId]);

  if (!assemblyData) {
    return (
      <SectionCard title="手順確認" subtitle="購入部材と組み立て手順">
        <EmptyState
          title="組み立てデータがありません"
          description="モデルを選択すると、購入部材一覧と組み立て手順をここに表示します。"
        />
      </SectionCard>
    );
  }

  const previewDimensions = model?.summaryParams ?? {
    width: 0,
    height: 0,
    depth: 0,
    concept: "",
  };
  const previewColors = model?.parts.map((part) => part.colorCode) ?? ["#c78f54"];
  const hasRenderableModel = Boolean(model?.objUrl);

  return (
    <SectionCard
      title="手順確認"
      subtitle="購入部材一覧と工程ごとの3D表示、接合部品を確認できます。"
    >
      <div className="assembly-section">
        <h3>購入部材一覧</h3>
        <div className="purchase-grid">
          {assemblyData.purchaseItems.map((item) => (
            <div key={item.id} className="purchase-card">
              <div className="purchase-card-copy">
                <div className="purchase-card-title">
                  <span
                    className="purchase-color-chip"
                    style={{ backgroundColor: item.colorCode ?? "#c78f54" }}
                  />
                  <strong>{item.name}</strong>
                </div>
                {item.dimensionsLabel ? <p>{item.dimensionsLabel}</p> : null}
                <span>
                  {[formatMaterialLabel(item.materialType), `数量 ${item.quantity}`]
                    .filter(Boolean)
                    .join(" / ")}
                </span>
              </div>
            </div>
          ))}
        </div>

        {assemblyData.fastenerSummary && assemblyData.fastenerSummary.length > 0 ? (
          <div className="assembly-fastener-summary">
            <h3>接合部品一覧</h3>
            <div className="purchase-grid">
              {assemblyData.fastenerSummary.map((fastener) => {
                const fastenerMeta = formatFastenerSummaryMeta(fastener);

                return (
                  <div key={fastener.key} className="purchase-card">
                    <div className="purchase-card-copy">
                      <div className="purchase-card-title">
                        <strong>{fastener.name}</strong>
                      </div>
                      {fastenerMeta ? <span>{fastenerMeta}</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="assembly-section">
        <h3>組み立て手順</h3>
        <div className="step-flow-list">
          {assemblyData.steps.map((step) => {
            const visibleMeshIds = step.visualState.activeMeshIds;
            const stepPartEntries = resolveAssemblyStepPartEntries(step, model?.parts ?? []);
            const selectedStepPartKey = selectedStepPartKeys[step.stepNumber] ?? null;
            const selectedStepEntry =
              stepPartEntries.find((entry) => entry.key === selectedStepPartKey) ?? null;
            const fallbackSelectedEntry =
              !selectedStepEntry && selectedPartId
                ? stepPartEntries.find((entry) => entry.selectPartId === selectedPartId) ?? null
                : null;
            const highlightedMeshIds =
              selectedStepEntry?.highlightMeshIds ?? fallbackSelectedEntry?.highlightMeshIds ?? [];

            return (
              <article
                key={step.stepNumber}
                className="step-card step-card-visual assembly-step-card"
              >
                <div className="assembly-step-head">
                  <div>
                    <div className="step-index">手順 {step.stepNumber}</div>
                    <strong>{step.title}</strong>
                  </div>
                </div>

                <div className="assembly-step-layout">
                  {hasRenderableModel && model ? (
                    <ObjCanvasViewer
                      objUrl={model.objUrl}
                      selectedMaterialPreset={selectedMaterialPreset}
                      partMaterials={model.parts}
                      partColors={previewColors}
                      dimensions={previewDimensions}
                      visibleMeshIds={visibleMeshIds}
                      highlightMeshIds={highlightedMeshIds}
                      stageClassName="assembly-step-viewer"
                      overlayTitle={`手順 ${step.stepNumber}`}
                      overlayDescription="ドラッグで回転 / Shift+ドラッグで移動 / ホイールでズーム"
                    />
                  ) : (
                    <div className="assembly-step-viewer part-focus-stage">
                      <EmptyState
                        title="3Dモデルを表示できません"
                        description="モデルデータが取得できると、この手順の3D表示を確認できます。"
                      />
                    </div>
                  )}

                  <div className="assembly-step-copy">
                    <p>{step.description}</p>

                    {step.fasteners && step.fasteners.length > 0 ? (
                      <div className="assembly-step-connector-block">
                        <strong className="assembly-step-subtitle">接合部品</strong>
                        <div className="assembly-step-connector-list">
                          {step.fasteners.map((fastener) => {
                            const fastenerMeta = formatFastenerMeta(fastener);

                            return (
                              <div key={fastener.key} className="assembly-step-connector-card">
                                <strong>{fastener.name}</strong>
                                {fastenerMeta ? <span>{fastenerMeta}</span> : null}
                                {fastener.purpose ? <span>{fastener.purpose}</span> : null}
                                {fastener.note ? <span>{fastener.note}</span> : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {step.jointNotes && step.jointNotes.length > 0 ? (
                      <div className="assembly-step-connector-block">
                        <strong className="assembly-step-subtitle">接合時の注意</strong>
                        <div className="assembly-step-connector-list">
                          {step.jointNotes.map((note, index) => (
                            <div
                              key={`${step.stepNumber}-joint-note-${index}`}
                              className="assembly-step-connector-card"
                            >
                              <span>{note}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : step.cautionNotes ? (
                      <div className="notice-box">注意: {step.cautionNotes}</div>
                    ) : null}

                    <div className="step-part-links">
                      {stepPartEntries.map((entry) => {
                        const isSelected =
                          entry.key === selectedStepPartKey ||
                          (!selectedStepPartKey &&
                            Boolean(selectedPartId) &&
                            entry.selectPartId === selectedPartId &&
                            fallbackSelectedEntry?.key === entry.key);

                        return (
                          <button
                            key={entry.key}
                            type="button"
                            className={`chip step-part-chip ${isSelected ? "chip-active" : ""}`}
                            onClick={() => {
                              const nextSelectedKey = isSelected ? null : entry.key;
                              setSelectedStepPartKeys((current) => ({
                                ...current,
                                [step.stepNumber]: nextSelectedKey,
                              }));
                              onSelectPart(isSelected ? null : entry.selectPartId);
                            }}
                          >
                            <span>{entry.label}</span>
                            {entry.dimensions ? (
                              <span className="step-part-chip-dimensions">
                                {formatPartDimensions(entry.dimensions)}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </SectionCard>
  );
}
