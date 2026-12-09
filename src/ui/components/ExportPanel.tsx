import { useState } from "react";
import type { StlFormat } from "../../domain/ports/IStlExporter";
import type { ExportStlZip } from "../../application/use-cases/ExportStlZip";
import { settingsValuesEqual } from "../../domain/value-objects/ProjectSettings";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { downloadBlob, slugify, toErrorMessage } from "../utils/download";

/**
 * Panel de exportación: selección de formato STL (binario/ASCII) y
 * descarga del ZIP organizado por tipo de pieza.
 */
export function ExportPanel({ exporter }: { exporter: Pick<ExportStlZip, "execute"> }) {
  const status = useProjectStore((s) => s.status);
  const fileName = useProjectStore((s) => s.fileName);
  const contours = useProjectStore((s) => s.contours);
  const assemblies = useProjectStore((s) => s.assemblies);
  const geometrySettings = useProjectStore((s) => s.geometrySettings);
  const currentSettings = useSettingsStore((s) => s.settings);

  const [format, setFormat] = useState<StlFormat>("binary");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // No exportar mientras la configuración visible no coincida con la que
  // produjo las mallas (la generación es manual).
  const geometryMatches =
    geometrySettings !== null && settingsValuesEqual(geometrySettings, currentSettings.toJSON());
  const canExport = status === "ready" && assemblies.length > 0 && geometryMatches && !exporting;

  const onExport = async () => {
    if (!canExport || !geometrySettings) return;
    setExporting(true);
    setError(null);
    try {
      const blob = await exporter.execute(contours, assemblies, {
        format,
        settings: geometrySettings,
      });
      downloadBlob(blob, `${slugify(fileName ?? "ledsign3d")}.zip`);
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="sidebar-section">
      <h2>Exportar</h2>
      <div className="export-row">
        <label className="export-label" htmlFor="stl-format">
          Formato STL
        </label>
        <select
          id="stl-format"
          className="export-select"
          value={format}
          onChange={(e) => setFormat(e.target.value as StlFormat)}
          disabled={!canExport}
        >
          <option value="binary">Binario</option>
          <option value="ascii">ASCII</option>
        </select>
      </div>
      <button
        type="button"
        className="export-btn"
        onClick={() => void onExport()}
        disabled={!canExport}
      >
        {exporting ? "Generando ZIP…" : "Exportar ZIP"}
      </button>
      <div className="export-hint">
        Descarga un STL por pieza en las carpetas base/, tapa/ y panel-difusor/, con un LEEME.txt de
        instrucciones.
      </div>
      {!geometryMatches && assemblies.length > 0 && (
        <div className="export-hint">
          La configuración cambió. Pulsa Generar para actualizar el modelo.
        </div>
      )}
      {error && <div className="error-box">{error}</div>}
    </section>
  );
}
