import { describe, it, expect } from "vitest";
import { interiorPoint, pointInPolygon, pointOnPolygonBoundary } from "./GeometryUtils";
import type { Polygon2D } from "./Polygon2D";

/** Polígono con forma de U: el centro del bounding box cae fuera del relleno. */
const U_SHAPE: Polygon2D = {
  isClosed: true,
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 70, y: 100 },
    { x: 70, y: 30 },
    { x: 30, y: 30 },
    { x: 30, y: 100 },
    { x: 0, y: 100 },
  ],
};

describe("interiorPoint", () => {
  it("devuelve un punto relleno en un polígono cóncavo", () => {
    const point = interiorPoint(U_SHAPE);
    expect(pointInPolygon(point, U_SHAPE)).toBe(true);
  });

  it("no devuelve un vértice del polígono", () => {
    const point = interiorPoint(U_SHAPE);
    expect(U_SHAPE.points.some((v) => v.x === point.x && v.y === point.y)).toBe(false);
  });

  it("encuentra un punto interior en un rectángulo", () => {
    const rectangle: Polygon2D = {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    };
    const point = interiorPoint(rectangle);
    expect(pointInPolygon(point, rectangle)).toBe(true);
    expect(point).not.toEqual({ x: 0, y: 0 });
  });
});

describe("pointOnPolygonBoundary", () => {
  it("detecta un punto sobre una arista", () => {
    const rectangle: Polygon2D = {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    };
    expect(pointOnPolygonBoundary({ x: 5, y: 0 }, rectangle)).toBe(true);
    expect(pointOnPolygonBoundary({ x: 5, y: 5 }, rectangle)).toBe(false);
  });
});
