// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SvgParser } from "../svg-parser/SvgParser";
import { CavalierContoursOffsetService } from "./cavalierContoursOffsetService";
import { GeometryPipeline } from "./GeometryPipeline";
import { ManifoldEngine } from "./manifoldEngine";
import { applySvgScale } from "../../domain/value-objects/SvgScale";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { hasSelfIntersection } from "../../domain/value-objects/GeometryUtils";

/**
 * Regresión del bug "línea atravesada en la tapa" con Grand_Theft_Auto.
 *
 * A 245/250 mm el offset interior de la pared producía un bucle que se cruzaba
 * consigo mismo. El sólido seguía siendo watertight, pero la pared se
 * atravesaba y el volumen casi se duplicaba. El pipeline debe rechazar esos
 * offets y reintentar con un nudge hasta obtener bucles simples.
 */
describe("wallLoops con Grand_Theft_Auto", () => {
  const pipeline = new GeometryPipeline(new CavalierContoursOffsetService(), new ManifoldEngine());

  for (const size of [245, 250]) {
    it(`genera bucles simples (sin cruces) para la pared de la tapa a ${size} mm`, () => {
      const contours = new SvgParser().parse(
        readFileSync(resolve("src/test/svg/Grand_Theft_Auto.svg"), "utf-8"),
      );
      const scaled = applySvgScale(contours, size).contours[0];
      const structural = { ...scaled, holes: [], islands: [] };
      const fit = computeAssemblyFit(
        ProjectSettings.create().set("svgMaxDimension", size).set("svgSoloBorde", 1),
      );

      for (const thickness of [fit.tapa.lipThickness, fit.tapa.wallThickness]) {
        const loops = pipeline.wallLoops(structural, thickness, 0);
        expect(loops.length).toBeGreaterThan(0);
        for (const loop of loops) {
          expect(hasSelfIntersection(loop), `size=${size} thickness=${thickness}`).toBe(false);
        }
      }
    });
  }
});
