import { describe, expect, it } from "vitest";
import { meshBounds } from "./MeshBounds";
import type { Mesh3D } from "../ports/IGeometryEngine";

function mesh(vertices: number[]): Mesh3D {
  return {
    vertices: new Float32Array(vertices),
    triangles: new Uint32Array([0, 1, 2]),
    volume: 1,
    triangleCount: 1,
  };
}

describe("meshBounds", () => {
  it("calcula ancho, profundidad y altura del bounding box", () => {
    const bounds = meshBounds(mesh([-5, 0, 2, 5, 10, 2, 0, 4, 7]));
    expect(bounds.width).toBeCloseTo(10, 6);
    expect(bounds.depth).toBeCloseTo(10, 6);
    expect(bounds.height).toBeCloseTo(5, 6);
  });
});
