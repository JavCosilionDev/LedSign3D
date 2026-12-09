import { useEffect, useMemo, useRef, useState } from "react";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { PART_TYPES, type PartType } from "../../domain/entities/Part";
import {
  ViewerScene,
  type PartFilter,
  type ProjectionMode,
  type SectionState,
} from "./ViewerScene";
import type { AssemblyViewMode } from "./assemblyPlacement";
import { shouldRefitView, type ViewerModel } from "./viewerRefit";
import { isWebGLAvailable } from "./webglSupport";

const PART_LABEL: Record<PartType, string> = {
  base: "Base",
  tapa: "Tapa",
  "panel-difusor": "Panel",
};

/**
 * Visor 3D en tiempo real. Monta la escena Three.js (una sola vez) y la
 * mantiene sincronizada con los ensamblajes del store. Permite alternar entre
 * la vista ensamblada (encaje real) y la explosionada (inspección de piezas),
 * además de controlar proyección, aristas, oclusión ambiental, sección y qué
 * pieza se muestra.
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
  const [projection, setProjection] = useState<ProjectionMode>("perspective");
  const [edgesVisible, setEdgesVisible] = useState(true);
  const [ambientOcclusion, setAmbientOcclusion] = useState(true);
  const [partFilter, setPartFilter] = useState<PartFilter>("all");
  const [section, setSection] = useState<SectionState>({
    enabled: false,
    axis: "y",
    offset: 0.5,
  });
  const [gpuName, setGpuName] = useState<string | null>(null);
  const [softwareRenderer, setSoftwareRenderer] = useState(false);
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
    setGpuName(scene.getGpuName());
    const software = scene.isSoftwareRenderer();
    setSoftwareRenderer(software);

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

  useEffect(() => {
    sceneRef.current?.setProjection(projection);
  }, [projection]);

  useEffect(() => {
    sceneRef.current?.setEdgesVisible(edgesVisible);
  }, [edgesVisible]);

  useEffect(() => {
    // En render por software la oclusión es demasiado cara: queda apagada
    // aunque el usuario la active.
    sceneRef.current?.setAmbientOcclusion(ambientOcclusion && !softwareRenderer);
  }, [ambientOcclusion, softwareRenderer]);

  useEffect(() => {
    sceneRef.current?.setPartFilter(partFilter);
  }, [partFilter]);

  useEffect(() => {
    sceneRef.current?.setSection(section);
  }, [section]);

  const hasModel = webglAvailable && assemblies.length > 0;

  return (
    <main className="viewer">
      <div ref={containerRef} className="viewer-canvas" />
      {hasModel && (
        <div className="viewer-toolbar">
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

          <div className="viewer-controls" role="group" aria-label="Proyección">
            <button
              type="button"
              className={`viewer-toggle${projection === "perspective" ? " active" : ""}`}
              aria-pressed={projection === "perspective"}
              onClick={() => setProjection("perspective")}
            >
              Perspectiva
            </button>
            <button
              type="button"
              className={`viewer-toggle${projection === "orthographic" ? " active" : ""}`}
              aria-pressed={projection === "orthographic"}
              onClick={() => setProjection("orthographic")}
            >
              Ortográfica
            </button>
          </div>

          <div className="viewer-controls" role="group" aria-label="Opciones de render">
            <button
              type="button"
              className={`viewer-toggle${edgesVisible ? " active" : ""}`}
              aria-pressed={edgesVisible}
              onClick={() => setEdgesVisible((value) => !value)}
            >
              Aristas
            </button>
            <button
              type="button"
              className={`viewer-toggle${ambientOcclusion && !softwareRenderer ? " active" : ""}`}
              aria-pressed={ambientOcclusion && !softwareRenderer}
              disabled={softwareRenderer}
              title={softwareRenderer ? "Desactivado en render por software" : undefined}
              onClick={() => setAmbientOcclusion((value) => !value)}
            >
              Oclusión
            </button>
          </div>

          <div className="viewer-controls" role="group" aria-label="Pieza visible">
            <label className="viewer-select">
              <span>Pieza</span>
              <select
                aria-label="Pieza"
                value={partFilter}
                onChange={(event) => setPartFilter(event.target.value as PartFilter)}
              >
                <option value="all">Todas</option>
                {PART_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PART_LABEL[type]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="viewer-controls viewer-section" role="group" aria-label="Sección">
            <button
              type="button"
              className={`viewer-toggle${section.enabled ? " active" : ""}`}
              aria-pressed={section.enabled}
              onClick={() => setSection((value) => ({ ...value, enabled: !value.enabled }))}
            >
              Sección
            </button>
            {section.enabled && (
              <>
                <div className="viewer-axis" role="group" aria-label="Eje de sección">
                  {(["x", "y", "z"] as const).map((axis) => (
                    <button
                      key={axis}
                      type="button"
                      className={`viewer-toggle${section.axis === axis ? " active" : ""}`}
                      aria-pressed={section.axis === axis}
                      onClick={() => setSection((value) => ({ ...value, axis }))}
                    >
                      {axis.toUpperCase()}
                    </button>
                  ))}
                </div>
                <input
                  className="viewer-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  aria-label="Plano de sección"
                  value={Math.round(section.offset * 100)}
                  onChange={(event) =>
                    setSection((value) => ({
                      ...value,
                      offset: Number(event.target.value) / 100,
                    }))
                  }
                />
              </>
            )}
          </div>
        </div>
      )}

      {webglAvailable && (softwareRenderer || gpuName) && (
        <div
          className={`viewer-gpu-badge${softwareRenderer ? " software" : ""}`}
          title={gpuName ?? undefined}
        >
          {softwareRenderer ? "Render por software" : `GPU: ${gpuName}`}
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
      {webglAvailable && status === "parsed" && (
        <div className="viewer-overlay">
          <div className="icon">✨</div>
          <p>
            <strong>SVG listo</strong>
          </p>
          <p className="hint">Pulsa «Generar» para crear la base, la tapa y el panel difusor.</p>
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
