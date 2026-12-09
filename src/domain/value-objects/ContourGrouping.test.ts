import { describe, it, expect } from "vitest";
import type { Contour } from "../entities/Contour";
import type { Polygon2D } from "./Polygon2D";
import { groupContourIslands } from "./ContourGrouping";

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

function contour(id: string, outer: Polygon2D, holes: readonly Polygon2D[] = []): Contour {
  return {
    id,
    name: id,
    outer,
    holes,
    boundingBox: {
      minX: Math.min(...outer.points.map((p) => p.x)),
      minY: Math.min(...outer.points.map((p) => p.y)),
      maxX: Math.max(...outer.points.map((p) => p.x)),
      maxY: Math.max(...outer.points.map((p) => p.y)),
    },
  };
}

describe("groupContourIslands", () => {
  it("adjunta una forma rellena dentro de un agujero como isla del contorno raíz", () => {
    const root = contour("root", square(0, 0, 100, 100), [square(30, 30, 70, 70)]);
    const bar = contour("bar", square(45, 45, 55, 55));

    const grouped = groupContourIslands([root, bar]);

    expect(grouped.contours).toHaveLength(1);
    expect(grouped.islandCount).toBe(1);
    expect(grouped.contours[0].id).toBe("root");
    expect(grouped.contours[0].islands).toHaveLength(1);
    expect(grouped.contours[0].islands?.[0].outer).toEqual(bar.outer);
  });

  it("mantiene como raíz una forma que está fuera de los agujeros", () => {
    const root = contour("root", square(0, 0, 100, 100), [square(30, 30, 70, 70)]);
    const outside = contour("outside", square(200, 200, 220, 220));

    const grouped = groupContourIslands([root, outside]);

    expect(grouped.contours).toHaveLength(2);
    expect(grouped.islandCount).toBe(0);
  });

  it("no agrupa una forma que toca el borde del agujero", () => {
    const root = contour("root", square(0, 0, 100, 100), [square(30, 30, 70, 70)]);
    const touching = contour("touching", square(30, 40, 40, 50));

    const grouped = groupContourIslands([root, touching]);

    expect(grouped.contours).toHaveLength(2);
    expect(grouped.islandCount).toBe(0);
  });

  it("adjunta también los descendientes anidados al contorno raíz", () => {
    const root = contour("root", square(0, 0, 100, 100), [square(20, 20, 80, 80)]);
    const island = contour("island", square(30, 30, 70, 70), [square(40, 40, 60, 60)]);
    const inner = contour("inner", square(45, 45, 55, 55));

    const grouped = groupContourIslands([root, island, inner]);

    expect(grouped.contours).toHaveLength(1);
    expect(grouped.islandCount).toBe(2);
    expect(grouped.contours[0].islands).toHaveLength(2);
  });
});
