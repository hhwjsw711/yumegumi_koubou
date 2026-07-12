import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState } from "../../components/common/EmptyState";
import { SectionCard } from "../../components/common/SectionCard";
import { formatPartDimensions } from "../../domain/parts/formatPartDimensions";
import { formatMaterialLabel } from "../../domain/parts/formatMaterialLabel";
import { buildSessionView } from "../../domain/session/buildSessionView";
import { recordSessionHistory } from "../../domain/session/sessionHistory";
import {
  getPersistedSessionTitle,
  setPersistedSessionTitle,
} from "../../domain/session/sessionTitles";
import { AppHeader } from "../../features/session-header/AppHeader";
import { AppShell } from "../../layouts/AppShell";
import { PartFocusLayout } from "../../layouts/PartFocusLayout";
import { sessionRepository } from "../../repositories/appSessionRepository";
import type { ModelDetail, ModelVersion, Part } from "../../types/api";

type LocatedPart = {
  model: ModelDetail;
  part: Part;
};

export function PartFocusPage() {
  const { sessionId, partId } = useParams();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modelVersions, setModelVersions] = useState<ModelVersion[]>([]);
  const [locatedPart, setLocatedPart] = useState<LocatedPart | null>(null);
  const [sessionTitle, setSessionTitle] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId || !partId) {
      return;
    }

    const currentSessionId = sessionId;
    const currentPartId = partId;
    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setError(null);

      try {
        const versions = await sessionRepository.getModelVersions(currentSessionId);
        const models = await Promise.all(
          versions.map((version) => sessionRepository.getModelDetail(currentSessionId, version)),
        );
        const partLocation = models
          .map((model) => ({
            model,
            part: model.parts.find((candidate) => candidate.partId === currentPartId),
          }))
          .find((candidate): candidate is LocatedPart => Boolean(candidate.part));

        if (!partLocation) {
          throw new Error("指定された部品が見つかりません。");
        }

        if (cancelled) {
          return;
        }

        setModelVersions(versions);
        setLocatedPart(partLocation);
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "部品情報の読み込みに失敗しました。",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [partId, sessionId]);

  useEffect(() => {
    if (!sessionId) {
      setSessionTitle(null);
      return;
    }

    setSessionTitle(getPersistedSessionTitle(sessionId));
  }, [sessionId]);

  const selectedVersion = useMemo(
    () => modelVersions.find((version) => version.modelId === locatedPart?.model.modelId),
    [locatedPart?.model.modelId, modelVersions],
  );
  const session = useMemo(
    () =>
      sessionId
        ? buildSessionView({
            sessionId,
            selectedVersion,
            saveState: "保存済み",
            sessionTitle,
          })
        : null,
    [selectedVersion, sessionId, sessionTitle],
  );

  function handleSessionTitleChange(nextTitle: string) {
    if (!sessionId) {
      return;
    }

    setSessionTitle(setPersistedSessionTitle(sessionId, nextTitle));
  }

  useEffect(() => {
    if (!sessionId || !partId || !session) {
      return;
    }

    recordSessionHistory({
      sessionId,
      title: session.title,
      lastVisitedPath: `/sessions/${sessionId}/parts/${partId}`,
      lastModelVersion: selectedVersion?.versionNumber,
    });
  }, [partId, selectedVersion?.versionNumber, session, sessionId]);

  if (!sessionId || !partId) {
    return <div className="loading-state">部品詳細ページのパラメーターが不足しています。</div>;
  }

  if (isLoading) {
    return <div className="loading-state">部品情報を読み込んでいます...</div>;
  }

  if (error || !session || !locatedPart) {
    return (
      <div className="loading-state">
        <EmptyState
          title="部品情報を表示できません"
          description={error ?? "指定された部品が見つかりません。"}
        />
      </div>
    );
  }

  return (
    <AppShell
      header={
        <AppHeader
          session={session}
          onSessionTitleChange={handleSessionTitleChange}
        />
      }
    >
      <div className="breadcrumb-row">
        <Link className="button button-ghost" to={`/sessions/${sessionId}/workspace`}>
          ワークスペースに戻る
        </Link>
      </div>
      <PartFocusLayout
        viewer={
          <SectionCard title={locatedPart.part.name} subtitle="選択中の部品情報">
            <div className="part-focus-stage">
              <div
                className="part-focus-block"
                style={{ background: locatedPart.part.colorCode }}
              >
                <span>{locatedPart.part.name}</span>
              </div>
            </div>
            <div className="viewer-summary">
              <p>{locatedPart.part.role}</p>
              <dl className="definition-list">
                <div>
                  <dt>大きさ</dt>
                  <dd>{formatPartDimensions(locatedPart.part.dimensions)}</dd>
                </div>
                <div>
                  <dt>材質</dt>
                  <dd>{formatMaterialLabel(locatedPart.part.materialType)}</dd>
                </div>
                <div>
                  <dt>数量</dt>
                  <dd>{locatedPart.part.quantity ?? 1}</dd>
                </div>
                <div>
                  <dt>バージョン</dt>
                  <dd>v{locatedPart.model.versionNumber}</dd>
                </div>
              </dl>
            </div>
          </SectionCard>
        }
        details={
          <div className="stack">
            <SectionCard title="部品メモ" subtitle="現在の API レスポンスをもとに表示">
              <p>
                {[formatMaterialLabel(locatedPart.part.materialType), `数量 ${locatedPart.part.quantity ?? 1}`]
                  .filter(Boolean)
                  .join(" / ")}
              </p>
            </SectionCard>
          </div>
        }
      />
    </AppShell>
  );
}
