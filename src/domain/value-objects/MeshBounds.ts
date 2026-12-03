import type { Mesh3D } from "../ports/IGeometryEngine";

export interface MeshBounds {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** Dimensiones del bounding box de una malla (X=ancho, Y=prof., Z=altura). */
export function meshBounds(mesh: Mesh3D): MeshBounds {
  const v = mesh.vertices;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  const n = v.length / 3;
  for (let i = 0; i < n; i++) {
    const x = v[i * 3];
    const y = v[i * 3 + 1];
    const z = v[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    width: maxX - minX,
    depth: maxY - minY,
    height: maxZ - minZ,
  };
}
