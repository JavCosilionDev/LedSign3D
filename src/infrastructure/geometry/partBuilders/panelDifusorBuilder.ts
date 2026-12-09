import type { Contour } from "../../../domain/entities/Contour";
import type { Mesh3D } from "../../../domain/ports/IGeometryEngine";
import type { ProjectSettings } from "../../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit, type PanelFit } from "../../../domain/value-objects/AssemblyFit";
import type { GeometryPipeline } from "../GeometryPipeline";
import { translateMeshZ } from "../MeshUtils";
import type { PartBuilder } from "./types";

/** Margen para que el rebaje del borde corte limpiamente la cara superior. */
const RECESS_OVERCUT_MM = 0.01;

/**
 * Panel difusor: lámina con el contorno del letrero (incluidos los agujeros),
 * más pequeña que el rebaje de la tapa por la holgura del panel.
 *
 * En el modo "SVG dibuja solo el borde" el relleno del SVG se interpreta como
 * el borde elevado: la huella se rellena (los huecos son la cara del difusor)
 * y se rebaja el interior para que el borde quede al ras de la tapa. Así se
 * puede imprimir a dos colores cambiando de filamento a `colorChangeZ` mm.
 */
export class PanelDifusorBuilder implements PartBuilder {
  constructor(private readonly pipeline: GeometryPipeline) {}

  async build(contour: Contour, settings: ProjectSettings): Promise<Mesh3D> {
    const fit = computeAssemblyFit(settings);
    fit.assertValid();

    if (!fit.panel.outlineMode) {
      return this.pipeline.extrudeLoops(
        this.pipeline.panelLoops(contour, fit.panel.panelInset),
        fit.panel.thickness,
      );
    }

    return this.buildOutlinePanel(contour, fit.panel);
  }

  private async buildOutlinePanel(contour: Contour, panel: PanelFit): Promise<Mesh3D> {
    const footprint = this.pipeline.boundaryLoopsAt(contour.outer, false, panel.panelInset);
    const full = await this.pipeline.extrudeLoops(footprint, panel.thickness);

    if (panel.borderHeight <= 0) return full;

    // El rebaje es la zona de los huecos, dejando fuera las islas (barras
    // interiores), que deben quedar elevadas con el borde.
    const recessLoops = [
      ...contour.holes,
      ...(contour.islands ?? []).flatMap((island) => [island.outer, ...island.holes]),
    ];
    if (recessLoops.length === 0) return full;

    const recess = await this.pipeline.extrudeLoops(
      recessLoops,
      panel.borderHeight + RECESS_OVERCUT_MM,
    );
    return this.pipeline.difference(full, translateMeshZ(recess, panel.colorChangeZ));
  }
}
