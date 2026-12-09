import { describe, it, expect, beforeAll } from "vitest";
import type { Contour } from "../../../domain/entities/Contour";
import type { Polygon2D } from "../../../domain/value-objects/Polygon2D";
import { ProjectSettings } from "../../../domain/value-objects/ProjectSettings";
import { ManifoldEngine } from "../manifoldEngine";
import { CavalierContoursOffsetService } from "../cavalierContoursOffsetService";
import { GeometryPipeline } from "../GeometryPipeline";
import { createPartBuilders } from "./index";
import { meshBounds } from "../../../domain/value-objects/MeshBounds";
import { meshZRange } from "../MeshUtils";
import { computeAssemblyFit } from "../../../domain/value-objects/AssemblyFit";
import { isWatertight } from "../../../domain/value-objects/MeshValidation";

function circleContour(r: number, holeR?: number): Contour {
  const circle = (radius: number, n = 96): Polygon2D => {
    const points = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      points.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius });
    }
    return { points, isClosed: true };
  };
  return {
    id: "c1",
    name: "forma-1",
    outer: circle(r),
    holes: holeR ? [circle(holeR)] : [],
    boundingBox: { minX: -r, minY: -r, maxX: r, maxY: r },
  };
}

function square(x0: number, y0: number, x1: number, y1: number): Polygon2D {
  return {
    isClosed: true,
    points: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

describe("partBuilders", () => {
  const offset = new CavalierContoursOffsetService();
  const engine = new ManifoldEngine();
  const pipeline = new GeometryPipeline(offset, engine);
  const builders = createPartBuilders(pipeline);

  beforeAll(async () => {
    await ManifoldEngine.init();
  });

  const settings = ProjectSettings.create();
  const contour = circleContour(40, 15);

  it("panel difusor: altura = espesor y volumen = área inset × espesor", async () => {
    const fit = computeAssemblyFit(settings);
    const panel = await builders["panel-difusor"].build(contour, settings);
    const thickness = fit.panel.thickness;

    const area = Math.PI * ((40 - fit.panel.panelInset) ** 2 - (15 + fit.panel.panelInset) ** 2);
    // El contorno está poligonizado (96 segmentos): comparación relativa.
    expect(Math.abs(panel.volume - area * thickness) / (area * thickness)).toBeLessThan(0.01);
    expect(meshBounds(panel).height).toBeCloseTo(thickness, 3);
    // El panel es una lámina: grosor pequeño respecto al diámetro.
    expect(meshBounds(panel).width).toBeCloseTo(2 * (40 - fit.panel.panelInset), 0);
  });

  it("tapa: altura total = altura de pared, apoyada en el suelo", async () => {
    const fit = computeAssemblyFit(settings);
    const tapa = await builders["tapa"].build(contour, settings);
    expect(tapa.volume).toBeGreaterThan(0);
    expect(meshBounds(tapa).height).toBeCloseTo(fit.tapa.wallHeight, 3);
    expect(meshZRange(tapa).minZ).toBeCloseTo(0, 6);
    // El rebaje elimina material: el volumen debe ser sensiblemente menor que
    // el del cilindro hueco completo sin rebaje.
    const ringVolume =
      Math.PI * (40 ** 2 - (40 - fit.tapa.wallThickness) ** 2) * fit.tapa.wallHeight;
    expect(tapa.volume).toBeLessThan(ringVolume * 1.5);
  });

  it("tapa: el volumen corresponde al labio, la pared aliviada y el rebaje", async () => {
    const fit = computeAssemblyFit(settings);
    const tapa = await builders["tapa"].build(contour, settings);

    const R = 40;
    const r = 15;
    const band = (a: number, b: number) => Math.PI * (a * a - b * b);
    const lipArea = band(R, R - fit.tapa.lipThickness) + band(r + fit.tapa.lipThickness, r);
    const upperArea = band(R, R - fit.tapa.wallThickness) + band(r + fit.tapa.wallThickness, r);
    // El rebaje solo retira la parte de pared que queda dentro de su borde.
    const pocketArea =
      band(R - fit.panel.pocketInset, R - fit.tapa.wallThickness) +
      band(r + fit.tapa.wallThickness, r + fit.panel.pocketInset);
    const expected =
      lipArea * fit.tapa.lipHeight +
      upperArea * fit.tapa.upperHeight -
      pocketArea * fit.panel.thickness;

    // El contorno está poligonizado (96 segmentos): tolerancia relativa.
    expect(Math.abs(tapa.volume - expected) / expected).toBeLessThan(0.015);
  });

  it("base: altura = suelo + pared interior, con guía central", async () => {
    const fit = computeAssemblyFit(settings);
    const base = await builders["base"].build(contour, settings);
    const height = fit.floorThickness + Math.max(fit.base.outerWallHeight, fit.base.guideHeight);
    expect(base.volume).toBeGreaterThan(0);
    expect(meshBounds(base).height).toBeCloseTo(height, 3);
    // La pared exterior expande el ancho del letrero.
    const width = 2 * (40 + fit.base.outerWallOutset + fit.base.outerWallThickness);
    expect(meshBounds(base).width).toBeCloseTo(width, 0);
  });

  it("base: el volumen corresponde al suelo, la pared exterior y la guía", async () => {
    const fit = computeAssemblyFit(settings);
    const base = await builders["base"].build(contour, settings);

    const R = 40;
    const r = 15;
    const ring = (outer: number, inner: number) => Math.PI * (outer * outer - inner * inner);
    const floorArea = Math.PI * ((R + fit.base.floorOuterOutset) ** 2 - r * r);
    const outerWallArea = ring(
      R + fit.base.outerWallOutset + fit.base.outerWallThickness,
      R + fit.base.outerWallOutset,
    );
    const guideArea =
      ring(R - fit.base.guideOuterInset, R - fit.base.guideOuterInset - fit.base.guideThickness) +
      ring(r + fit.base.guideOuterInset + fit.base.guideThickness, r + fit.base.guideOuterInset);
    const expected =
      floorArea * fit.floorThickness +
      outerWallArea * fit.base.outerWallHeight +
      guideArea * fit.base.guideHeight;

    // El contorno está poligonizado (96 segmentos): tolerancia relativa.
    expect(Math.abs(base.volume - expected) / expected).toBeLessThan(0.015);
  });

  it("el espesor del panel afecta la altura de la pieza", async () => {
    const thin = settings.set("espesorPanelDifusor", 3);
    const thick = settings.set("espesorPanelDifusor", 6);
    const p1 = await builders["panel-difusor"].build(contour, thin);
    const p2 = await builders["panel-difusor"].build(contour, thick);
    expect(meshBounds(p2).height).toBeCloseTo(6, 3);
    expect(meshBounds(p1).height).toBeCloseTo(3, 3);
  });

  it("las tres piezas son mallas cerradas", async () => {
    for (const type of ["base", "tapa", "panel-difusor"] as const) {
      const part = await builders[type].build(contour, settings);
      expect(isWatertight(part), type).toBe(true);
    }
  });

  it("panel en modo contorno: rellena el hueco y rebaja el interior", async () => {
    const outline = settings.set("svgSoloBorde", 1).set("alturaBordeDifusor", 1);
    const fit = computeAssemblyFit(outline);
    const panel = await builders["panel-difusor"].build(contour, outline);

    const footprintArea = Math.PI * (40 - fit.panel.panelInset) ** 2;
    const holeArea = Math.PI * 15 ** 2;
    const expected = footprintArea * fit.panel.thickness - holeArea * fit.panel.borderHeight;

    expect(isWatertight(panel)).toBe(true);
    expect(meshBounds(panel).height).toBeCloseTo(fit.panel.thickness, 3);
    expect(Math.abs(panel.volume - expected) / expected).toBeLessThan(0.01);
  });

  it("panel en modo contorno: conserva las islas interiores elevadas", async () => {
    const outline = settings.set("svgSoloBorde", 1).set("alturaBordeDifusor", 1);
    const fit = computeAssemblyFit(outline);
    const squareContour: Contour = {
      id: "c2",
      name: "forma-2",
      outer: square(0, 0, 100, 100),
      holes: [square(30, 30, 70, 70)],
      islands: [{ outer: square(45, 45, 55, 55), holes: [] }],
      boundingBox: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
    };

    const panel = await builders["panel-difusor"].build(squareContour, outline);
    const side = 100 - 2 * fit.panel.panelInset;
    const footprintArea = side * side;
    const cutterArea = 40 * 40 - 10 * 10;
    const expected = footprintArea * fit.panel.thickness - cutterArea * fit.panel.borderHeight;

    expect(isWatertight(panel)).toBe(true);
    expect(meshBounds(panel).height).toBeCloseTo(fit.panel.thickness, 3);
    expect(panel.volume).toBeGreaterThan(0);
    expect(Math.abs(panel.volume - expected) / expected).toBeLessThan(0.01);
  });
});
