import { describe, it, expect } from "vitest";
import { flattenPathData } from "./pathDataParser";
import { signedArea } from "../../domain/value-objects/GeometryUtils";

describe("flattenPathData", () => {
  it("parsea un cuadrado con comandos M/L/Z", () => {
    const polys = flattenPathData("M 0 0 L 10 0 L 10 10 L 0 10 Z", 0.1);
    expect(polys).toHaveLength(1);
    expect(polys[0].isClosed).toBe(true);
    expect(polys[0].points.length).toBeGreaterThanOrEqual(4);
    expect(signedArea(polys[0])).toBeCloseTo(100, 6);
  });

  it("cierra un subcamino abierto sin Z", () => {
    const polys = flattenPathData("M 0 0 L 10 0 L 10 10 L 0 10", 0.1);
    expect(polys).toHaveLength(1);
    expect(polys[0].isClosed).toBe(true);
    expect(signedArea(polys[0])).toBeCloseTo(100, 6);
  });

  it("maneja repetición implícita de argumentos (L)", () => {
    const polys = flattenPathData("M 0 0 L 10 0 10 10 0 10 Z", 0.1);
    expect(polys).toHaveLength(1);
    expect(signedArea(polys[0])).toBeCloseTo(100, 6);
  });

  it("interpreta comandos relativos (m/l/z)", () => {
    const polys = flattenPathData("m 0 0 l 10 0 l 0 10 l -10 0 z", 0.1);
    expect(polys).toHaveLength(1);
    expect(signedArea(polys[0])).toBeCloseTo(100, 6);
  });

  it("convierte un círculo de dos arcos en una polilínea cerrada", () => {
    const r = 50;
    const d = `M ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 Z`;
    const polys = flattenPathData(d, 0.001);
    expect(polys).toHaveLength(1);
    const pts = polys[0].points;
    expect(pts.length).toBeGreaterThan(30);
    for (const p of pts) {
      const dist = Math.hypot(p.x, p.y);
      expect(Math.abs(dist - r)).toBeLessThanOrEqual(0.11);
    }
    // Área esperada π·r².
    expect(Math.abs(signedArea(polys[0]))).toBeCloseTo(Math.PI * r * r, 0);
  });

  it("extrae múltiples subcaminos (M separados) como polígonos independientes", () => {
    const polys = flattenPathData(
      "M 0 0 L 5 0 L 5 5 L 0 5 Z M 10 10 L 15 10 L 15 15 L 10 15 Z",
      0.1,
    );
    expect(polys).toHaveLength(2);
    expect(Math.abs(signedArea(polys[0]))).toBeCloseTo(25, 6);
    expect(Math.abs(signedArea(polys[1]))).toBeCloseTo(25, 6);
  });

  it("parsea flags de arco compactas (large=0, sweep=1)", () => {
    // Tras la rotación, "010" son los dos flags y la coordenada x=0.
    const polys = flattenPathData("M 50 0 A 50 50 0 010 50", 0.1);
    expect(polys).toHaveLength(1);
    const pts = polys[0].points;
    expect(pts[0]).toEqual({ x: 50, y: 0 });
    expect(pts).toContainEqual({ x: 0, y: 50 });
    expect(pts.length).toBeGreaterThan(3);
    for (const p of pts) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Math.abs(Math.hypot(p.x, p.y) - 50)).toBeLessThanOrEqual(0.11);
    }
  });

  it("trata un arco con radio cero como una línea recta", () => {
    const polys = flattenPathData("M 0 0 A 0 10 0 0 1 10 0", 0.1);
    expect(polys).toHaveLength(1);
    expect(polys[0].points.slice(0, 2)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(polys[0].points).toHaveLength(3); // cierre del subcamino
  });

  it("rechaza una tolerancia no positiva", () => {
    expect(() => flattenPathData("M 0 0 L 10 0 L 10 10 Z", 0)).toThrow(/tolerancia/i);
  });

  it("lanza error si se supera el límite de comandos de un path", () => {
    const d = "M 0 0 " + "L 1 1 ".repeat(100_001);
    expect(() => flattenPathData(d, 0.1)).toThrow(/límite de 100000 comandos/i);
  });

  it("lanza error si se supera el límite de vértices de un path", () => {
    const d = "M 0 0 " + "1 1 ".repeat(200_001);
    expect(() => flattenPathData(d, 0.1)).toThrow(/límite de 200000 vértices/i);
  });

  it("lanza error con un comando no soportado", () => {
    expect(() => flattenPathData("M 0 0 X 5 5", 0.1)).toThrow();
  });

  it("lanza error si faltan argumentos", () => {
    expect(() => flattenPathData("M 0", 0.1)).toThrow();
  });
});
