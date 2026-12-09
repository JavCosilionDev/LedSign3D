// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GenerateViableAssemblies } from "./GenerateViableAssemblies";
import { BuildAssembliesFromContours } from "./BuildAssembliesFromContours";
import { SvgParser } from "../../infrastructure/svg-parser/SvgParser";
import { ManifoldEngine } from "../../infrastructure/geometry/manifoldEngine";
import { CavalierContoursOffsetService } from "../../infrastructure/geometry/cavalierContoursOffsetService";
import { GeometryPipeline } from "../../infrastructure/geometry/GeometryPipeline";
import { GeometryBuilderService } from "../../infrastructure/geometry/GeometryBuilderService";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { isWatertight } from "../../domain/value-objects/MeshValidation";
import { assemblyParts } from "../../domain/entities/Assembly";
import type { Assembly } from "../../domain/entities/Assembly";

function fixture(name: string): string {
  return readFileSync(resolve("src/test/svg", name), "utf-8");
}

function expectWatertight(assemblies: readonly Assembly[]): void {
  expect(assemblies.length).toBeGreaterThan(0);
  for (const assembly of assemblies) {
    const parts = assemblyParts(assembly);
    expect(parts).toHaveLength(3);
    for (const part of parts) {
      expect(part.mesh).toBeDefined();
      expect(isWatertight(part.mesh!)).toBe(true);
    }
  }
}

describe("GenerateViableAssemblies con SVG de figuras solapadas", () => {
  const parser = new SvgParser();
  const buildAssemblies = new BuildAssembliesFromContours({
    builder: new GeometryBuilderService(
      new GeometryPipeline(new CavalierContoursOffsetService(), new ManifoldEngine()),
    ),
  });
  const useCase = new GenerateViableAssemblies({
    gateway: {
      generateAssemblies: (contours, settings) => buildAssemblies.execute(contours, settings),
    },
  });

  beforeAll(async () => {
    await ManifoldEngine.init();
  });

  function contoursOf(name: string) {
    return parser.parse(fixture(name));
  }

  it("car-front.svg a 100 mm es viable y conserva el tamaño", async () => {
    const result = await useCase.execute(contoursOf("car-front.svg"), ProjectSettings.create());

    expect(result.settings.get("svgMaxDimension")).toBe(100);
    expectWatertight(result.assemblies);
  }, 30_000);

  it("flask-fill.svg a 100 mm es viable y conserva el tamaño", async () => {
    const result = await useCase.execute(contoursOf("flask-fill.svg"), ProjectSettings.create());

    expect(result.settings.get("svgMaxDimension")).toBe(100);
    expectWatertight(result.assemblies);
  }, 30_000);

  it("hechoMX.svg a 400 mm genera piezas cerradas", async () => {
    const settings = ProjectSettings.create().set("svgMaxDimension", 400);
    const result = await useCase.execute(contoursOf("hechoMX.svg"), settings);

    expect(result.settings.get("svgMaxDimension")).toBe(400);
    expectWatertight(result.assemblies);
  }, 90_000);

  it("Grand_Theft_Auto.svg en modo contorno a 245 mm conserva el tamaño y genera piezas cerradas", async () => {
    const settings = ProjectSettings.create()
      .set("svgMaxDimension", 245)
      .set("camaImpresion", 255)
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 1);

    const result = await useCase.execute(contoursOf("Grand_Theft_Auto.svg"), settings);

    // El SVG trae un sliver de 0,6 mm que no debe tumbar la generación.
    expect(result.skippedContours).toBe(1);
    // El tamaño elegido no se cambia nunca (ni a 250 ni a 400).
    expect(result.settings.get("svgMaxDimension")).toBe(245);
    expectWatertight(result.assemblies);
  }, 180_000);

  it("Grand_Theft_Auto.svg en modo contorno a 255 mm conserva el tamaño y genera piezas cerradas", async () => {
    const settings = ProjectSettings.create()
      .set("svgMaxDimension", 255)
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 1);

    const result = await useCase.execute(contoursOf("Grand_Theft_Auto.svg"), settings);

    expect(result.skippedContours).toBe(1);
    expect(result.settings.get("svgMaxDimension")).toBe(255);
    expectWatertight(result.assemblies);
  }, 180_000);
});
