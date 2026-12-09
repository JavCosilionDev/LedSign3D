import { describe, it, expect } from "vitest";
import {
  hasSelfIntersection,
  interiorPoint,
  pointInPolygon,
  pointOnPolygonBoundary,
} from "./GeometryUtils";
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

describe("hasSelfIntersection", () => {
  it("no marca un polígono simple", () => {
    const rectangle: Polygon2D = {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    };
    expect(hasSelfIntersection(rectangle)).toBe(false);
    expect(hasSelfIntersection(U_SHAPE)).toBe(false);
  });

  it("marca un polígono con un cruce en aspa", () => {
    const bowtie: Polygon2D = {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ],
    };
    expect(hasSelfIntersection(bowtie)).toBe(true);
  });

  it("detecta el cruce en polígonos grandes (ruta con rejilla)", () => {
    const circle = (n: number): Polygon2D => {
      const points = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        points.push({ x: Math.cos(a) * 100, y: Math.sin(a) * 100 });
      }
      return { isClosed: true, points };
    };
    expect(hasSelfIntersection(circle(200))).toBe(false);

    // Aspa con 22 puntos por lado (denominador impar) para que el cruce caiga
    // dentro de un segmento y no en un vértice compartido.
    const corners = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
    ];
    const perSide = 22;
    const points = [];
    for (let c = 0; c < corners.length; c++) {
      const a = corners[c];
      const b = corners[(c + 1) % corners.length];
      for (let k = 0; k < perSide; k++) {
        const t = k / (perSide - 1);
        points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    expect(hasSelfIntersection({ isClosed: true, points })).toBe(true);
  });
});
