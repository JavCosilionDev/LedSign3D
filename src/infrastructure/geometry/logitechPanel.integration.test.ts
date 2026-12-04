// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SvgParser } from "../svg-parser/SvgParser";
import { GeometryPipeline } from "./GeometryPipeline";
import { CavalierContoursOffsetService } from "./cavalierContoursOffsetService";
import { ManifoldEngine } from "./manifoldEngine";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { isWatertight } from "../../domain/value-objects/MeshValidation";
import { pointInPolygon } from "../../domain/value-objects/GeometryUtils";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";
import type { Point2D } from "../../domain/value-objects/Point2D";

function insideEvenOdd(loops: readonly Polygon2D[], point: Point2D): boolean {
  let inside = false;
  for (const loop of loops) {
    if (pointInPolygon(point, loop)) inside = !inside;
  }
  return inside;
}

describe("panel difusor con formas cóncavas", () => {
  const parser = new SvgParser();
  const pipeline = new GeometryPipeline(new CavalierContoursOffsetService(), new ManifoldEngine());

  beforeAll(async () => {
    await ManifoldEngine.init();
  });

  it("conserva la abertura en U del descender de logitech.svg", async () => {
    const contours = parser.parse(readFileSync(resolve("src/test/svg/logitech.svg"), "utf-8"));
    const contour = contours.find((c) => c.boundingBox.minY < -120);
    expect(contour).toBeDefined();

    const fit = computeAssemblyFit(ProjectSettings.create());
    const panelLoops = pipeline.panelLoops(contour!, fit.panel.panelInset);
    const bb = contour!.boundingBox;
    // Punto en el centro de la abertura inferior de la U. Debe quedar fuera
    // tanto del contorno nominal como del panel difusor.
    const opening: Point2D = {
      x: (bb.minX + bb.maxX) / 2,
      y: bb.maxY - (bb.maxY - bb.minY) * 0.05,
    };
    expect(insideEvenOdd([contour!.outer], opening)).toBe(false);
    expect(insideEvenOdd(panelLoops, opening)).toBe(false);

    const panel = await pipeline.extrudeLoops(panelLoops, fit.panel.thickness);
    expect(panel.volume).toBeGreaterThan(0);
    expect(isWatertight(panel)).toBe(true);
  });
});
