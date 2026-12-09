import { useMemo } from "react";
import { computeSvgScale } from "../../domain/value-objects/SvgScale";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { ParamControl } from "./ParamControl";

const SVG_MAX_DIMENSION = "svgMaxDimension" as const;
const PRINT_BED = "camaImpresion" as const;

/**
 * Grupo "Configurar SVG": ajusta el tamaño objetivo del letrero y avisa si el
 * resultado no cabe en la cama. También muestra las formas descartadas.
 */
export function SvgSettingsPanel() {
  const settings = useSettingsStore((s) => s.settings);
  const setParam = useSettingsStore((s) => s.setParam);
  const contours = useProjectStore((s) => s.contours);
  const skippedContours = useProjectStore((s) => s.skippedContours);

  const info = useMemo(
    () => computeSvgScale(contours, settings.get(SVG_MAX_DIMENSION)),
    [contours, settings],
  );

  const hasContours = contours.length > 0;
  const scaled = hasContours && Math.abs(info.scale - 1) > 0.0001;
  const bed = settings.get(PRINT_BED);
  const exceedsBed = hasContours && info.maxDimension > bed + 0.5;

  return (
    <section className="sidebar-section">
      <h2>Configurar SVG</h2>
      <ParamControl
        id={SVG_MAX_DIMENSION}
        value={settings.get(SVG_MAX_DIMENSION)}
        onChange={(value) => setParam(SVG_MAX_DIMENSION, value)}
      />
      <ParamControl
        id={PRINT_BED}
        value={settings.get(PRINT_BED)}
        onChange={(value) => setParam(PRINT_BED, value)}
      />
      <div className="svg-size-info" role="status">
        {hasContours ? (
          <>
            <span>
              Ancho: {Math.round(info.width)} mm · Alto: {Math.round(info.height)} mm
            </span>
            {scaled && <span className="svg-size-scale">×{info.scale.toFixed(2)}</span>}
            {exceedsBed && (
              <span className="svg-size-warning">No cabe en {Math.round(bed)} mm</span>
            )}
          </>
        ) : (
          <span>Carga un SVG para ver el tamaño resultante.</span>
        )}
      </div>
      {skippedContours > 0 && (
        <p className="group-hint">
          Se ignoraron {skippedContours} forma{skippedContours === 1 ? "" : "s"} demasiado estrecha
          {skippedContours === 1 ? "" : "s"} para el panel.
        </p>
      )}
    </section>
  );
}
