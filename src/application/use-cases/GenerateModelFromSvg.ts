import type { ISvgParser } from "../../domain/ports/ISvgParser";
import type { ISvgSanitizer } from "../../domain/ports/ISvgSanitizer";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import { BuildAssembliesFromContours } from "./BuildAssembliesFromContours";
import type { BuildAssembliesFromContoursDeps } from "./BuildAssembliesFromContours";
import { ParseSvg } from "./ParseSvg";

export type GenerateModelFromSvgDeps = BuildAssembliesFromContoursDeps & {
  readonly sanitizer: ISvgSanitizer;
  readonly parser: ISvgParser;
};

/**
 * Caso de uso de integración v0.1: SVG (ya cargado) → ensamblajes 3D.
 *
 * Orquesta en un solo proceso sanitizar → parsear → generar las tres piezas.
 * En producción el parseo ocurre en el hilo principal (`useModelPipeline` +
 * `ParseSvg`) y la geometría en el Web Worker; este caso de uso se conserva
 * como helper de integración para tests/Node y compartir el mismo `ParseSvg`.
 */
export class GenerateModelFromSvg {
  private readonly buildAssemblies: BuildAssembliesFromContours;
  private readonly parseSvg: ParseSvg;

  constructor(deps: GenerateModelFromSvgDeps) {
    this.buildAssemblies = new BuildAssembliesFromContours(deps);
    this.parseSvg = new ParseSvg(deps);
  }

  async execute(svgSource: string, settings: ProjectSettings): Promise<Assembly[]> {
    const contours = this.parseSvg.execute(svgSource);
    return this.buildAssemblies.execute(contours, settings);
  }

  parse(svgSource: string): Contour[] {
    return this.parseSvg.execute(svgSource);
  }
}
