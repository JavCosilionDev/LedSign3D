import { describe, it, expect } from "vitest";
import type { Mesh3D } from "../ports/IGeometryEngine";
import type { Assembly } from "../entities/Assembly";
import type { Contour } from "../entities/Contour";
import type { PartType } from "../entities/Part";
import { areAssembliesViable, filterPrintableContours, nextViableSvgSize } from "./SvgViability";

function tetrahedron(): Mesh3D {
  return {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
    volume: 1 / 6,
    triangleCount: 4,
  };
}

function openTetrahedron(): Mesh3D {
  const mesh = tetrahedron();
  return { ...mesh, triangles: mesh.triangles.slice(0, 9), triangleCount: 3 };
}

function part(type: PartType, mesh: Mesh3D) {
  return { type, contourId: "c1", mesh };
}

function assembly(options: { base?: Mesh3D; omitTapa?: boolean } = {}): Assembly {
  return {
    contourId: "c1",
    base: part("base", options.base ?? tetrahedron()),
    tapa: options.omitTapa ? undefined : part("tapa", tetrahedron()),
    panelDifusor: part("panel-difusor", tetrahedron()),
  };
}

describe("areAssembliesViable", () => {
  it("acepta tres piezas cerradas por contorno", () => {
    expect(areAssembliesViable([assembly(), assembly()])).toBe(true);
  });

  it("rechaza un contorno sin todas las piezas", () => {
    expect(areAssembliesViable([assembly({ omitTapa: true })])).toBe(false);
  });

  it("rechaza una pieza abierta", () => {
    expect(areAssembliesViable([assembly({ base: openTetrahedron() })])).toBe(false);
  });

  it("rechaza una lista vacía", () => {
    expect(areAssembliesViable([])).toBe(false);
  });
});

describe("nextViableSvgSize", () => {
  it("avanza por la escalera de tamaños candidatos", () => {
    expect(nextViableSvgSize(100)).toBe(125);
    expect(nextViableSvgSize(125)).toBe(150);
    expect(nextViableSvgSize(150)).toBe(200);
    expect(nextViableSvgSize(200)).toBe(250);
    expect(nextViableSvgSize(250)).toBe(255);
    expect(nextViableSvgSize(300)).toBe(400);
  });

  it("redondea hacia el siguiente candidato desde un valor intermedio", () => {
    expect(nextViableSvgSize(110)).toBe(125);
    expect(nextViableSvgSize(149)).toBe(150);
    expect(nextViableSvgSize(245)).toBe(250);
  });

  it("respeta el límite de la cama y nunca propone 400 desde 245/250", () => {
    expect(nextViableSvgSize(245, 255)).toBe(250);
    expect(nextViableSvgSize(250, 255)).toBe(255);
    expect(nextViableSvgSize(250, 250)).toBeNull();
    expect(nextViableSvgSize(245, 250)).toBe(250);
    expect(nextViableSvgSize(245, 255)).not.toBe(400);
  });

  it("devuelve null al alcanzar el máximo del parámetro", () => {
    expect(nextViableSvgSize(1000)).toBeNull();
    expect(nextViableSvgSize(1200)).toBeNull();
  });
});

function box(id: string, width: number, height: number): Contour {
  return {
    id,
    name: id,
    outer: {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
      ],
    },
    holes: [],
    boundingBox: { minX: 0, minY: 0, maxX: width, maxY: height },
  };
}

describe("filterPrintableContours", () => {
  it("descarta un sliver más estrecho que el doble del inset del panel", () => {
    const result = filterPrintableContours([box("sliver", 0.6, 5.6)], 1.5);
    expect(result.contours).toEqual([]);
    expect(result.dropped).toBe(1);
  });

  it("conserva las formas que dejan cuerpo de panel", () => {
    const result = filterPrintableContours([box("bar", 4, 30)], 1.5);
    expect(result.contours).toHaveLength(1);
    expect(result.dropped).toBe(0);
  });

  it("cuenta solo las formas descartadas", () => {
    const result = filterPrintableContours(
      [box("main", 100, 100), box("sliver", 0.6, 5.6), box("bar", 4, 30)],
      1.5,
    );
    expect(result.contours.map((c) => c.id)).toEqual(["main", "bar"]);
    expect(result.dropped).toBe(1);
  });
});
