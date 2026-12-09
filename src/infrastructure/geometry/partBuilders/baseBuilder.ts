import type { Contour } from "../../../domain/entities/Contour";
import type { Mesh3D } from "../../../domain/ports/IGeometryEngine";
import type { ProjectSettings } from "../../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../../domain/value-objects/AssemblyFit";
import { isWatertight } from "../../../domain/value-objects/MeshValidation";
import type { GeometryPipeline } from "../GeometryPipeline";
import { translateMeshZ } from "../MeshUtils";
import type { PartBuilder } from "./types";

/**
 * Base: bandeja inferior que aloja la tira LED.
 *
 * Decisiones del modelo de encaje (v0.2):
 *  - El suelo es la superficie de apoyo de la tapa.
 *  - La pared exterior es la guía exterior de la tapa.
 *  - La guía central (pared interior) entra dentro de la pared de la tapa.
 *  - La tapa se centra con holgura a ambos lados (exterior y guía central).
 *
 * Si la guía central no cabe en un contorno estrecho (sus offsets se cruzan y
 * el sólido no queda cerrado), se omite: la tapa sigue apoyada en el suelo y
 * centrada por la pared exterior. Así el modelo sigue siendo exportable.
 */
export class BaseBuilder implements PartBuilder {
  constructor(private readonly pipeline: GeometryPipeline) {}

  async build(contour: Contour, settings: ProjectSettings): Promise<Mesh3D> {
    const fit = computeAssemblyFit(settings);
    fit.assertValid();

    // Suelo: desde el borde exterior de la pared exterior hasta los agujeros.
    const floor = await this.pipeline.extrudeLoops(
      this.pipeline.floorLoops(contour, fit.base.floorOuterOutset),
      fit.floorThickness,
    );

    // Pared exterior corta, por fuera de la tapa.
    const outerWall = await this.pipeline.extrudeLoops(
      this.pipeline.outerWallLoops(contour, fit.base.outerWallThickness, fit.base.outerWallOutset),
      fit.base.outerWallHeight,
    );

    const base = await this.pipeline.union(floor, translateMeshZ(outerWall, fit.floorThickness));

    // Guía central alta: forma la cavidad LED y centra la tapa por dentro.
    const guide = await this.pipeline.extrudeLoops(
      this.pipeline.wallLoops(contour, fit.base.guideThickness, fit.base.guideOuterInset),
      fit.base.guideHeight,
    );
    if (!isWatertight(guide)) return base;

    const withGuide = await this.pipeline.union(base, translateMeshZ(guide, fit.floorThickness));
    return isWatertight(withGuide) ? withGuide : base;
  }
}
