import { describe, it, expect } from "vitest";
import { buildCreasedNormals, toBufferGeometry } from "./threeMeshConversion";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";

const TETRA: Mesh3D = {
  vertices: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]),
  triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]),
  volume: 100,
  triangleCount: 4,
};

/** Cuadrado plano partido en dos triángulos que comparten arista. */
const COPLANAR: Mesh3D = {
  vertices: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
  triangles: new Uint32Array([0, 1, 2, 0, 2, 3]),
  volume: 0,
  triangleCount: 2,
};

/** Dos triángulos perpendiculares que comparten la arista 0-1. */
const PERPENDICULAR: Mesh3D = {
  vertices: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]),
  triangles: new Uint32Array([0, 1, 2, 0, 1, 3]),
  volume: 0,
  triangleCount: 2,
};

function normalAt(geometry: ReturnType<typeof toBufferGeometry>, corner: number) {
  const normal = geometry.getAttribute("normal");
  return [normal.getX(corner), normal.getY(corner), normal.getZ(corner)];
}

describe("toBufferGeometry", () => {
  it("genera una geometría no indexada con una posición y normal por esquina", () => {
    const geometry = toBufferGeometry(TETRA);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");

    expect(geometry.index).toBeNull();
    expect(position.count).toBe(12); // 4 triángulos × 3 esquinas
    expect(position.itemSize).toBe(3);
    expect(normal.count).toBe(12);
    expect(normal.itemSize).toBe(3);
  });

  it("mantiene una normal suave entre caras coplanares", () => {
    const geometry = toBufferGeometry(COPLANAR);
    const normal = geometry.getAttribute("normal");

    for (let corner = 0; corner < normal.count; corner++) {
      expect(normalAt(geometry, corner)).toEqual([0, 0, 1]);
    }
  });

  it("corta la normal en aristas vivas para que se vean las ranuras", () => {
    const { normals } = buildCreasedNormals(PERPENDICULAR, 30);
    // La arista compartida 0-1 aparece en dos triángulos; cada esquina debe
    // conservar la normal de su propia cara en lugar de promediarlas.
    const firstTriangleA = [normals[0], normals[1], normals[2]];
    const secondTriangleA = [normals[9], normals[10], normals[11]];

    expect(firstTriangleA).toEqual([0, 0, 1]);
    expect(secondTriangleA).toEqual([0, -1, 0]);
  });
});
