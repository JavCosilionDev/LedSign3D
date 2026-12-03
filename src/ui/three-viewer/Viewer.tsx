import { useEffect, useMemo, useRef, useState } from "react";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { ViewerScene } from "./ViewerScene";
import type { AssemblyViewMode } from "./assemblyPlacement";
import { shouldRefitView, type ViewerModel } from "./viewerRefit";
import { isWebGLAvailable } from "./webglSupport";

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
  // La capacidad de WebGL no cambia durante la vida del componente.
  const [webglAvailable] = useState(isWebGLAvailable);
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
    if (!webglAvailable) return;
    const container = containerRef.current;
    if (!container) return;

    const scene = new ViewerScene();
    try {
      scene.init(container);
    } catch (err) {
      // Liberar lo que se haya creado antes de que el ErrorBoundary muestre
      // el fallback.
      scene.dispose();
      throw err;
    }

    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [webglAvailable]);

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
      {webglAvailable && assemblies.length > 0 && (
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
      {!webglAvailable && (
        <div className="viewer-overlay">
          <div className="error-box" role="alert">
            Tu navegador no soporta WebGL. Activa la aceleración por hardware o usa otro navegador
            para ver el modelo 3D.
          </div>
        </div>
      )}
      {webglAvailable && status === "empty" && (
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
      {webglAvailable && status === "generating" && (
        <div className="viewer-overlay">
          <div className="spinner" aria-label="Generando modelo" />
          <p>
            <strong>Generando piezas…</strong>
          </p>
        </div>
      )}
      {webglAvailable && status === "error" && error && (
        <div className="viewer-overlay">
          <div className="error-box">{error}</div>
        </div>
      )}
    </main>
  );
}
