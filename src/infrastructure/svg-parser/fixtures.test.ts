import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SvgParser } from "./SvgParser";
import { signedArea } from "../../domain/value-objects/GeometryUtils";

function fixture(name: string): string {
  return readFileSync(resolve("src/test/svg", name), "utf-8");
}

describe("fixtures del parser SVG", () => {
  const parser = new SvgParser();

  it("fill=none no genera geometría y el override sí", () => {
    const contours = parser.parse(fixture("fill-none.svg"));
    expect(contours).toHaveLength(1);
    expect(Math.abs(signedArea(contours[0].outer))).toBeCloseTo(400, 6);
    const bb = contours[0].boundingBox;
    expect(bb.minX).toBeCloseTo(40, 6);
    expect(bb.maxX).toBeCloseTo(60, 6);
    expect(bb.minY).toBeCloseTo(-60, 6);
    expect(bb.maxY).toBeCloseTo(-40, 6);
  });

  it("nonzero mantiene relleno un interior con la misma orientación", () => {
    const contours = parser.parse(fixture("nonzero-nested.svg"));
    expect(contours).toHaveLength(1);
    expect(contours[0].holes).toHaveLength(0);
    expect(Math.abs(signedArea(contours[0].outer))).toBeCloseTo(10_000, 6);
  });

  it("evenodd convierte ese mismo interior en agujero", () => {
    const contours = parser.parse(fixture("evenodd-nested.svg"));
    expect(contours).toHaveLength(1);
    expect(contours[0].holes).toHaveLength(1);
    expect(Math.abs(signedArea(contours[0].holes[0]))).toBeCloseTo(1_600, 6);
  });

  it("aplica el offset del viewBox raíz", () => {
    const contours = parser.parse(fixture("viewbox-offset.svg"));
    expect(contours).toHaveLength(1);
    const bb = contours[0].boundingBox;
    expect(bb.minX).toBeCloseTo(40, 6);
    expect(bb.maxX).toBeCloseTo(60, 6);
    expect(bb.minY).toBeCloseTo(-60, 6);
    expect(bb.maxY).toBeCloseTo(-40, 6);
    expect(Math.abs(signedArea(contours[0].outer))).toBeCloseTo(400, 6);
  });

  it("aplica el viewBox y el viewport de un <svg> anidado", () => {
    const contours = parser.parse(fixture("nested-viewbox.svg"));
    expect(contours).toHaveLength(1);
    const bb = contours[0].boundingBox;
    expect(bb.minX).toBeCloseTo(100, 6);
    expect(bb.maxX).toBeCloseTo(200, 6);
    expect(bb.minY).toBeCloseTo(-100, 6);
    expect(bb.maxY).toBeCloseTo(0, 6);
    expect(Math.abs(signedArea(contours[0].outer))).toBeCloseTo(10_000, 6);
  });

  it("parsea un sector con flags de arco compactas", () => {
    const contours = parser.parse(fixture("arcs-compact.svg"));
    expect(contours).toHaveLength(1);
    expect(Math.abs(signedArea(contours[0].outer))).toBeCloseTo((Math.PI * 50 * 50) / 4, 0);
  });

  it("mantiene separados los contornos que comparten borde", () => {
    const contours = parser.parse(fixture("touching-contours.svg"));
    expect(contours).toHaveLength(2);
    expect(contours.every((contour) => contour.holes.length === 0)).toBe(true);
    for (const contour of contours) {
      expect(Math.abs(signedArea(contour.outer))).toBeCloseTo(2_500, 6);
    }
  });

  it("rechaza por defecto un SVG de más de 10 MB", () => {
    expect(() => parser.parse("x".repeat(10 * 1024 * 1024 + 1))).toThrow(/10 MB/);
  });
});
