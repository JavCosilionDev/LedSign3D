import type { Contour } from "../../../domain/entities/Contour";
import type { Mesh3D } from "../../../domain/ports/IGeometryEngine";
import type { ProjectSettings } from "../../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../../domain/value-objects/AssemblyFit";
import type { GeometryPipeline } from "../GeometryPipeline";
import type { PartBuilder } from "./types";

/**
 * Panel difusor: lámina plana con el contorno del letrero (incluidos los
 * agujeros), más pequeña que el rebaje de la tapa por la holgura del panel.
 * Queda al ras de la tapa.
 */
export class PanelDifusorBuilder implements PartBuilder {
  constructor(private readonly pipeline: GeometryPipeline) {}

  async build(contour: Contour, settings: ProjectSettings): Promise<Mesh3D> {
    const fit = computeAssemblyFit(settings);
    fit.assertValid();
    return this.pipeline.extrudeLoops(
      this.pipeline.panelLoops(contour, fit.panel.panelInset),
      fit.panel.thickness,
    );
  }
}
