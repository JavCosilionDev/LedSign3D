import { settingsValuesEqual } from "../../domain/value-objects/ProjectSettings";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";

/**
 * Botón "Generar": la generación del modelo es bajo demanda. Cargar un SVG o
 * cambiar parámetros ya no regenera nada; el usuario aplica los cambios aquí.
 */
export function GeneratePanel({ onGenerate }: { onGenerate: () => void }) {
  const status = useProjectStore((s) => s.status);
  const contours = useProjectStore((s) => s.contours);
  const assemblies = useProjectStore((s) => s.assemblies);
  const geometrySettings = useProjectStore((s) => s.geometrySettings);
  const currentSettings = useSettingsStore((s) => s.settings);

  const hasContours = contours.length > 0;
  const generating = status === "generating";
  const disabled = !hasContours || generating;

  const currentValues = currentSettings.toJSON();
  const neverGenerated = hasContours && geometrySettings === null;
  const stale =
    hasContours &&
    geometrySettings !== null &&
    !settingsValuesEqual(geometrySettings, currentValues);

  return (
    <section className="sidebar-section">
      <h2>Generar</h2>
      <button
        type="button"
        className="generate-btn"
        onClick={onGenerate}
        disabled={disabled}
        aria-busy={generating}
      >
        {generating ? "Generando…" : "Generar"}
      </button>
      <div className="generate-hint">
        {!hasContours
          ? "Carga un SVG para poder generar el modelo."
          : generating
            ? "Calculando la geometría…"
            : neverGenerated
              ? "Pulsa Generar para crear las piezas."
              : stale
                ? "Hay cambios sin aplicar. Pulsa Generar para actualizar el modelo."
                : assemblies.length > 0
                  ? "El modelo está actualizado."
                  : "Pulsa Generar para crear las piezas."}
      </div>
    </section>
  );
}
