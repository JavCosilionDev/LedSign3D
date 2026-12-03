import { useEffect, useMemo, useRef, useState } from "react";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { ViewerScene } from "./ViewerScene";
import type { AssemblyViewMode } from "./assemblyPlacement";
import { shouldRefitView, type ViewerModel } from "./viewerRefit";

/**
 * Visor 3D en tiempo real. Monta la escena Three.js (una sola vez) y la
 * mantiene sincronizada con los ensamblajes del store. Permite alternar entre
 * la vista ensamblada (encaje real) y la explosionada (inspección de piezas).
 */
export function Viewer() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ViewerScene | null>(null);
  const assemblies = useProjectStore((s) => s.assemblies);
  const geometrySettings = useProjectStore((s) => s.geometrySettings);
  const status = useProjectStore((s) => s.status);
  const error = useProjectStore((s) => s.error);
  const currentSettings = useSettingsStore((s) => s.settings);
  const [viewMode, setViewMode] = useState<AssemblyViewMode>("assembled");
  const modelRef = useRef<ViewerModel | null>(null);

  // El visor usa la configuración con la que se generaron las mallas, no la
  // que el usuario está editando en ese momento.
  const currentSettingsValues = useMemo(() => currentSettings.toJSON(), [currentSettings]);
  const effectiveSettings = geometrySettings ?? currentSettingsValues;
  const fit = useMemo(
    () => computeAssemblyFit(ProjectSettings.fromJSON(effectiveSettings)),
    [effectiveSettings],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new ViewerScene();
    scene.init(container);
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const model: ViewerModel = { assemblies, fit };
    const refit = shouldRefitView(modelRef.current, model);
    modelRef.current = model;
    // Cambiar de vista reconstruye las piezas pero conserva la cámara; solo un
    // modelo nuevo reencuadra.
    scene.setAssemblies(assemblies, fit, viewMode, { refit });
  }, [assemblies, fit, viewMode]);

  return (
    <main className="viewer">
      <div ref={containerRef} className="viewer-canvas" />
      {assemblies.length > 0 && (
        <div className="viewer-controls" role="group" aria-label="Modo de vista">
          <button
            type="button"
            className={`viewer-toggle${viewMode === "assembled" ? " active" : ""}`}
            aria-pressed={viewMode === "assembled"}
            onClick={() => setViewMode("assembled")}
          >
            Ensamblado
          </button>
          <button
            type="button"
            className={`viewer-toggle${viewMode === "exploded" ? " active" : ""}`}
            aria-pressed={viewMode === "exploded"}
            onClick={() => setViewMode("exploded")}
          >
            Explosionado
          </button>
        </div>
      )}
      {status === "empty" && (
        <div className="viewer-overlay">
          <div className="icon">🧱</div>
          <p>
            <strong>Carga un SVG para empezar</strong>
          </p>
          <p className="hint">
            La vista 3D muestra el ensamblaje completo (base, tapa y panel difusor).
          </p>
        </div>
      )}
      {status === "generating" && (
        <div className="viewer-overlay">
          <div className="spinner" aria-label="Generando modelo" />
          <p>
            <strong>Generando piezas…</strong>
          </p>
        </div>
      )}
      {status === "error" && error && (
        <div className="viewer-overlay">
          <div className="error-box">{error}</div>
        </div>
      )}
    </main>
  );
}
