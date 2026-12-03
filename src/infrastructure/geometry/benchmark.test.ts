// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { GenerateModelFromSvg } from "../../application/use-cases/GenerateModelFromSvg";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { SvgSanitizer } from "../svg-parser/SvgSanitizer";
import { SvgParser } from "../svg-parser/SvgParser";
import { ManifoldEngine } from "./manifoldEngine";
import { CavalierContoursOffsetService } from "./cavalierContoursOffsetService";
import { GeometryPipeline } from "./GeometryPipeline";
import { GeometryBuilderService } from "./GeometryBuilderService";

/** Benchmark manual: `$env:RUN_BENCHMARK="1"; npx vitest run src/infrastructure/geometry/benchmark.test.ts`. */
const RUN_BENCHMARK = process.env.RUN_BENCHMARK === "1";

function gridSvg(count: number): string {
  const columns = Math.ceil(Math.sqrt(count));
  const spacing = 30;
  const rects: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = (i % columns) * spacing;
    const y = Math.floor(i / columns) * spacing;
    rects.push(`<rect x="${x}" y="${y}" width="10" height="10"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg">${rects.join("")}</svg>`;
}

describe.skipIf(!RUN_BENCHMARK)("benchmark de generación", () => {
  it("mide 1, 10 y 100 contornos", async () => {
    await ManifoldEngine.init();
    const useCase = new GenerateModelFromSvg({
      sanitizer: new SvgSanitizer(),
      parser: new SvgParser(),
      builder: new GeometryBuilderService(
        new GeometryPipeline(new CavalierContoursOffsetService(), new ManifoldEngine()),
      ),
    });
    const settings = ProjectSettings.create();
    const rows: { contornos: number; ms: number }[] = [];

    for (const count of [1, 10, 100]) {
      const start = performance.now();
      const assemblies = await useCase.execute(gridSvg(count), settings);
      const ms = performance.now() - start;
      expect(assemblies).toHaveLength(count);
      rows.push({ contornos: count, ms: Math.round(ms) });
    }

    console.table(rows);
  }, 600_000);
});
