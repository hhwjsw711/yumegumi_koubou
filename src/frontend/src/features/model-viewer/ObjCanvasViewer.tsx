import { useEffect, useMemo, useRef, useState } from "react";
import { buildPartColorAssignments } from "../../domain/model/partColors";
import type {
  PartMaterialAssignmentInput,
  MaterialPreset,
} from "../../domain/model/materialPresets";
import { buildPartMaterialAssignments } from "../../domain/model/materialPresets";
import type { MaterialTextureMap } from "./objRenderAssets";
import {
  fallbackMesh,
  loadMaterialTextures,
  loadObjMeshFromUrl,
} from "./objRenderAssets";
import { filterObjMeshByPartLabels, renderObjMesh } from "./objViewerCore";

const initialViewerRotationX = -0.48;
const initialViewerRotationY = 0.42;
const initialViewerZoom = 1.7;
const minViewerZoom = 0.24;
const maxViewerZoom = 6;
const wheelZoomSensitivity = 0.0015;
const viewerSupersampleScale = 1.5;
const maxEffectivePixelRatio = 2.5;

type ObjCanvasViewerProps = {
  objUrl: string;
  viewerMode?: "parts" | "finish";
  selectedMaterialPreset: MaterialPreset;
  partMaterials?: PartMaterialAssignmentInput[];
  partColors: string[];
  dimensions: {
    width: number;
    height: number;
    depth: number;
  };
  initialRotationX?: number;
  initialRotationY?: number;
  initialZoom?: number;
  initialPanX?: number;
  initialPanY?: number;
  showDimensions?: boolean;
  onViewerModeChange?: (mode: "parts" | "finish") => void;
  onShowDimensionsChange?: (show: boolean) => void;
  showOverlay?: boolean;
  overlayTitle?: string;
  overlayDescription?: string;
  stageClassName?: string;
  visibleMeshIds?: string[];
  highlightMeshIds?: string[];
};

export function ObjCanvasViewer({
  objUrl,
  viewerMode = "parts",
  selectedMaterialPreset,
  partMaterials = [],
  partColors,
  dimensions,
  initialRotationX = initialViewerRotationX,
  initialRotationY = initialViewerRotationY,
  initialZoom = initialViewerZoom,
  initialPanX = 0,
  initialPanY = 0,
  showDimensions = true,
  onViewerModeChange,
  onShowDimensionsChange,
  showOverlay = true,
  overlayDescription,
  stageClassName,
  visibleMeshIds = [],
  highlightMeshIds = [],
}: ObjCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    mode: "rotate" | "pan";
    pointerId: number | null;
    startX: number;
    startY: number;
    startRotationX: number;
    startRotationY: number;
    startPanX: number;
    startPanY: number;
  }>({
    mode: "rotate",
    pointerId: null,
    startX: 0,
    startY: 0,
    startRotationX: initialRotationX,
    startRotationY: initialRotationY,
    startPanX: initialPanX,
    startPanY: initialPanY,
  });

  const [mesh, setMesh] = useState(fallbackMesh);
  const [materialTextures, setMaterialTextures] = useState<MaterialTextureMap | null>(null);
  const [isMeshLoading, setIsMeshLoading] = useState(true);
  const [currentViewerMode, setCurrentViewerMode] = useState(viewerMode);
  const [rotationX, setRotationX] = useState(initialRotationX);
  const [rotationY, setRotationY] = useState(initialRotationY);
  const [zoom, setZoom] = useState(initialZoom);
  const [panX, setPanX] = useState(initialPanX);
  const [panY, setPanY] = useState(initialPanY);
  const [currentShowDimensions, setCurrentShowDimensions] = useState(showDimensions);
  const [currentShowTranslucent, setCurrentShowTranslucent] = useState(false);

  useEffect(() => {
    setRotationX(initialRotationX);
    setRotationY(initialRotationY);
    setZoom(initialZoom);
    setPanX(initialPanX);
    setPanY(initialPanY);
  }, [objUrl, initialPanX, initialPanY, initialRotationX, initialRotationY, initialZoom]);

  useEffect(() => {
    setCurrentViewerMode(viewerMode);
  }, [objUrl, viewerMode]);

  useEffect(() => {
    setCurrentShowDimensions(showDimensions);
  }, [objUrl, showDimensions]);

  useEffect(() => {
    setCurrentShowTranslucent(false);
  }, [objUrl]);

  useEffect(() => {
    let cancelled = false;

    async function loadMesh() {
      setIsMeshLoading(true);
      setMesh(fallbackMesh);

      const { mesh: nextMesh } = await loadObjMeshFromUrl(objUrl);
      if (!cancelled) {
        setMesh(nextMesh);
        setIsMeshLoading(false);
      }
    }

    void loadMesh();

    return () => {
      cancelled = true;
    };
  }, [objUrl]);

  useEffect(() => {
    let cancelled = false;

    async function loadTextures() {
      const nextTextures = await loadMaterialTextures();
      if (!cancelled) {
        setMaterialTextures(nextTextures);
      }
    }

    void loadTextures();

    return () => {
      cancelled = true;
    };
  }, []);

  const palette = useMemo(() => partColors, [partColors]);
  const visibleMeshIdKey = visibleMeshIds.join("\n");
  const highlightMeshIdKey = highlightMeshIds.join("\n");
  const visibleMesh = useMemo(
    () => filterObjMeshByPartLabels(mesh, visibleMeshIds),
    [mesh, visibleMeshIdKey],
  );
  const partColorAssignments = useMemo(
    () => buildPartColorAssignments(partMaterials, palette),
    [partMaterials, palette],
  );
  const partMaterialAssignments = useMemo(
    () => buildPartMaterialAssignments(partMaterials),
    [partMaterials],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) {
      return;
    }

    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }

    const devicePixelRatio = window.devicePixelRatio || 1;
    const effectivePixelRatio = Math.min(
      maxEffectivePixelRatio,
      devicePixelRatio * viewerSupersampleScale,
    );

    const draw = () => {
      const { clientWidth, clientHeight } = container;
      const width = Math.max(1, Math.floor(clientWidth * effectivePixelRatio));
      const height = Math.max(1, Math.floor(clientHeight * effectivePixelRatio));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      context.setTransform(1, 0, 0, 1, 0, 0);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.scale(effectivePixelRatio, effectivePixelRatio);
      renderObjMesh(context, visibleMesh, {
        width: clientWidth,
        height: clientHeight,
        rotationX,
        rotationY,
        zoom,
        panX,
        panY,
        dimensions,
        showDimensions: currentShowDimensions,
        mode: currentViewerMode,
        materialPreset: selectedMaterialPreset,
        partMaterialPresets: partMaterialAssignments.byIndex,
        partMaterialLabelMap: partMaterialAssignments.byLabel,
        partMaterialSourceByIndex: partMaterialAssignments.sourceByIndex,
        partMaterialSourceLabelMap: partMaterialAssignments.sourceByLabel,
        materialTextures: materialTextures ?? undefined,
        partColors: partColorAssignments.byIndex,
        partColorLabelMap: partColorAssignments.byLabel,
        highlightPartLabels: highlightMeshIds,
        surfaceOpacity: currentShowTranslucent ? 0.38 : 1,
      });
    };

    draw();

    const resizeObserver = new ResizeObserver(() => draw());
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
    };
  }, [
    currentShowDimensions,
    currentShowTranslucent,
    currentViewerMode,
    dimensions,
    highlightMeshIdKey,
    materialTextures,
    palette,
    panX,
    panY,
    partMaterialAssignments,
    rotationX,
    rotationY,
    selectedMaterialPreset,
    visibleMesh,
    zoom,
  ]);

  return (
    <div
      ref={containerRef}
      className={`viewer-stage viewer-stage-${currentViewerMode} obj-viewer-stage ${stageClassName ?? ""}`.trim()}
      onWheel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setZoom((current) =>
          Math.max(
            minViewerZoom,
            Math.min(maxViewerZoom, current - event.deltaY * wheelZoomSensitivity),
          ),
        );
      }}
    >
      <div className="obj-viewer-controls">
        <button
          type="button"
          className={`obj-viewer-toggle-button ${
            currentViewerMode === "finish" ? "obj-viewer-toggle-button-active" : ""
          }`}
          onClick={() => {
            const nextMode = currentViewerMode === "finish" ? "parts" : "finish";
            setCurrentViewerMode(nextMode);
            onViewerModeChange?.(nextMode);
          }}
        >
          {currentViewerMode === "finish" ? "仕上げ表示: ON" : "仕上げ表示: OFF"}
        </button>
        <button
          type="button"
          className={`obj-viewer-toggle-button ${
            currentShowTranslucent ? "obj-viewer-toggle-button-active" : ""
          }`}
          onClick={() => {
            setCurrentShowTranslucent((current) => !current);
          }}
        >
          {currentShowTranslucent ? "半透明表示: ON" : "半透明表示: OFF"}
        </button>
        <button
          type="button"
          className={`obj-viewer-toggle-button ${
            currentShowDimensions ? "obj-viewer-toggle-button-active" : ""
          }`}
          onClick={() => {
            const nextShowDimensions = !currentShowDimensions;
            setCurrentShowDimensions(nextShowDimensions);
            onShowDimensionsChange?.(nextShowDimensions);
          }}
        >
          {currentShowDimensions ? "寸法表示: ON" : "寸法表示: OFF"}
        </button>
      </div>
      <canvas
        ref={canvasRef}
        className="obj-viewer-canvas"
        onPointerDown={(event) => {
          dragStateRef.current = {
            mode: event.shiftKey ? "pan" : "rotate",
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startRotationX: rotationX,
            startRotationY: rotationY,
            startPanX: panX,
            startPanY: panY,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (dragStateRef.current.pointerId !== event.pointerId) {
            return;
          }

          const deltaX = event.clientX - dragStateRef.current.startX;
          const deltaY = event.clientY - dragStateRef.current.startY;

          if (dragStateRef.current.mode === "pan") {
            setPanX(dragStateRef.current.startPanX + deltaX);
            setPanY(dragStateRef.current.startPanY + deltaY);
            return;
          }

          setRotationY(dragStateRef.current.startRotationY + deltaX * 0.01);
          setRotationX(
            Math.max(-1.4, Math.min(1.4, dragStateRef.current.startRotationX + deltaY * 0.01)),
          );
        }}
        onPointerUp={(event) => {
          if (dragStateRef.current.pointerId === event.pointerId) {
            dragStateRef.current.pointerId = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerLeave={(event) => {
          if (dragStateRef.current.pointerId === event.pointerId) {
            dragStateRef.current.pointerId = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
      />
      {isMeshLoading ? (
        <div className="obj-viewer-loading" aria-label="3Dモデルを読み込んでいます">
          <div className="obj-viewer-loading-card">
            <strong>3Dモデルを読み込んでいます...</strong>
            <div className="chat-message-loading" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      ) : null}
      {showOverlay ? (
        <div className="obj-viewer-overlay">
          <span>
            {overlayDescription ??
              `ドラッグで回転 / Shift+ドラッグで移動 / ホイールでズーム${
                currentViewerMode === "finish" ? " / 材質別 Tri-Planar 仕上げ" : ""
              }`}
          </span>
        </div>
      ) : null}
    </div>
  );
}
