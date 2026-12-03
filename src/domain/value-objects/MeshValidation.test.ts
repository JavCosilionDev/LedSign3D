import { describe, expect, it } from "vitest";
import type { Mesh3D } from "../ports/IGeometryEngine";
import { assertWatertight, isWatertight, validateMesh } from "./MeshValidation";

/** Tetraedro cerrado: 4 caras, cada arista compartida por exactamente 2. */
function tetrahedron(): Mesh3D {
  return {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
    volume: 1 / 6,
    triangleCount: 4,
  };
}

describe("validateMesh", () => {
  it("acepta un sólido cerrado", () => {
    const result = validateMesh(tetrahedron());

    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(isWatertight(tetrahedron())).toBe(true);
  });

  it("rechaza una malla con una cara eliminada", () => {
    const mesh = tetrahedron();
    const open: Mesh3D = {
      ...mesh,
      triangles: mesh.triangles.slice(0, 9),
      triangleCount: 3,
    };

    const result = validateMesh(open);

    expect(result.valid).toBe(false);
    expect(result.issues.join(" ")).toMatch(/arista/i);
  });

  it("rechaza una malla vacía", () => {
    const empty: Mesh3D = {
      vertices: new Float32Array(),
      triangles: new Uint32Array(),
      volume: 0,
      triangleCount: 0,
    };

    const result = validateMesh(empty);

    expect(result.valid).toBe(false);
    expect(result.issues.join(" ")).toMatch(/vac[ií]a/i);
  });

  it("rechaza vértices no finitos", () => {
    const mesh = tetrahedron();
    const vertices = mesh.vertices.slice();
    vertices[0] = Number.NaN;

    const result = validateMesh({ ...mesh, vertices });

    expect(result.valid).toBe(false);
    expect(result.issues.join(" ")).toMatch(/finit/i);
  });

  it("rechaza volumen no positivo", () => {
    const result = validateMesh({ ...tetrahedron(), volume: 0 });

    expect(result.valid).toBe(false);
    expect(result.issues.join(" ")).toMatch(/volumen/i);
  });

  it("rechaza triángulos degenerados", () => {
    const mesh = tetrahedron();
    const triangles = mesh.triangles.slice();
    triangles[0] = 0;
    triangles[1] = 0;

    const result = validateMesh({ ...mesh, triangles });

    expect(result.valid).toBe(false);
    expect(result.issues.join(" ")).toMatch(/degenerado/i);
  });

  it("falla con un mensaje que identifica la pieza", () => {
    const mesh = tetrahedron();
    const open: Mesh3D = { ...mesh, triangles: mesh.triangles.slice(0, 9), triangleCount: 3 };

    expect(() => assertWatertight(open, "tapa/forma-1")).toThrow(/tapa\/forma-1/);
  });
});
