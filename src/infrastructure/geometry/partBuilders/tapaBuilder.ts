import type { Contour } from "../../../domain/entities/Contour";
import type { Mesh3D } from "../../../domain/ports/IGeometryEngine";
import type { ProjectSettings } from "../../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../../domain/value-objects/AssemblyFit";
import { isWatertight } from "../../../domain/value-objects/MeshValidation";
import type { GeometryPipeline } from "../GeometryPipeline";
import { translateMeshZ } from "../MeshUtils";
import type { PartBuilder } from "./types";

/** Margen del rebaje para cortar limpiamente la cara superior. */
const POCKET_OVERCUT_MM = 0.01;

/**
 * Tapa: pared que apoya en el suelo de la base y rodea la guía central.
 *
 * El labio es la parte baja de la misma pared. La pared superior puede ser más
 * delgada que el labio (alivio), de modo que el ajuste con la guía se produce
 * en el labio. El panel se asienta al ras en el rebaje superior.
 *
 * En contornos muy estrechos, el escalón labio/pared puede generar un sólido
 * no cerrado. En ese caso se usa una pared uniforme del espesor superior: la
 * tapa sigue encajando por la pared exterior aunque se pierda el escalón.
 */
export class TapaBuilder implements PartBuilder {
  constructor(private readonly pipeline: GeometryPipeline) {}

  async build(contour: Contour, settings: ProjectSettings): Promise<Mesh3D> {
    const fit = computeAssemblyFit(settings);
    fit.assertValid();

    // Labio: parte baja de la pared, en contacto con la guía.
    const lip = await this.pipeline.extrudeLoops(
      this.pipeline.wallLoops(contour, fit.tapa.lipThickness, 0),
      fit.tapa.lipHeight,
    );

    // Pared superior, aliviada si el labio es más grueso.
    const upper = await this.pipeline.extrudeLoops(
      this.pipeline.wallLoops(contour, fit.tapa.wallThickness, 0),
      fit.tapa.upperHeight,
    );

    let tapa = await this.pipeline.union(lip, translateMeshZ(upper, fit.tapa.lipHeight));

    // Rebaje superior para el panel, al ras de la tapa.
    const pocket = await this.pipeline.extrudeLoops(
      this.pipeline.panelLoops(contour, fit.panel.pocketInset),
      fit.panel.thickness + POCKET_OVERCUT_MM,
    );
    tapa = await this.pipeline.difference(
      tapa,
      translateMeshZ(pocket, fit.tapa.wallHeight - fit.panel.thickness),
    );

    if (isWatertight(tapa)) return tapa;

    return this.buildUniformWall(contour, fit);
  }

  /** Alternativa robusta: pared de un solo espesor en toda la altura. */
  private async buildUniformWall(
    contour: Contour,
    fit: ReturnType<typeof computeAssemblyFit>,
  ): Promise<Mesh3D> {
    const wall = await this.pipeline.extrudeLoops(
      this.pipeline.wallLoops(contour, fit.tapa.wallThickness, 0),
      fit.tapa.wallHeight,
    );
    const pocket = await this.pipeline.extrudeLoops(
      this.pipeline.panelLoops(contour, fit.panel.pocketInset),
      fit.panel.thickness + POCKET_OVERCUT_MM,
    );
    return this.pipeline.difference(
      wall,
      translateMeshZ(pocket, fit.tapa.wallHeight - fit.panel.thickness),
    );
  }
}
