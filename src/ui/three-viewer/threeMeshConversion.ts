import * as THREE from "three";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";

/**
 * Ángulo (en grados) por debajo del cual dos caras comparten normal.
 *
 * Manifold devuelve vértices compartidos (una extrusión de cubo tiene 8
 * vértices para 12 triángulos). Promediar todas las normales de un vértice
 * redondea las aristas de 90° y hace invisibles las ranuras. Conservamos la
 * suavidad de las curvas (facetas separadas menos de 30°) y cortamos las
 * aristas vivas de las ranuras.
 */
export const DEFAULT_CREASE_ANGLE = 30;

export interface CreasedNormals {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

/**
 * Convierte una malla neutral en una geometría de Three.js con normales
 * separadas por ángulo de corte.
 *
 * La geometría resultante no está indexada: cada esquina de triángulo lleva su
 * propia normal, que es la media de las caras incidentes dentro del umbral. Es
 * una malla solo para previsualización; la exportación STL no se toca.
 */
export function toBufferGeometry(
  mesh: Mesh3D,
  creaseAngle: number = DEFAULT_CREASE_ANGLE,
): THREE.BufferGeometry {
  const { positions, normals } = buildCreasedNormals(mesh, creaseAngle);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return geometry;
}

/**
 * Calcula posiciones y normales por esquina a partir de la malla indexada.
 *
 * Algoritmo:
 *  1. Normal de cada triángulo.
 *  2. Vértices agrupados por posición (tolerancia 1e-4 mm).
 *  3. Para cada esquina, media de las normales de las caras incidentes cuya
 *     normal esté dentro del ángulo de corte.
 */
export function buildCreasedNormals(
  mesh: Mesh3D,
  creaseAngle: number = DEFAULT_CREASE_ANGLE,
): CreasedNormals {
  const source = mesh.vertices;
  const indices = mesh.triangles;
  const triangleCount = Math.floor(indices.length / 3);
  const positions = new Float32Array(triangleCount * 9);
  const normals = new Float32Array(triangleCount * 9);
  const faceNormals = new Float32Array(triangleCount * 3);
  const cosLimit = Math.cos(THREE.MathUtils.degToRad(creaseAngle));

  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const a = indices[triangle * 3];
    const b = indices[triangle * 3 + 1];
    const c = indices[triangle * 3 + 2];

    positions[triangle * 9] = source[a * 3];
    positions[triangle * 9 + 1] = source[a * 3 + 1];
    positions[triangle * 9 + 2] = source[a * 3 + 2];
    positions[triangle * 9 + 3] = source[b * 3];
    positions[triangle * 9 + 4] = source[b * 3 + 1];
    positions[triangle * 9 + 5] = source[b * 3 + 2];
    positions[triangle * 9 + 6] = source[c * 3];
    positions[triangle * 9 + 7] = source[c * 3 + 1];
    positions[triangle * 9 + 8] = source[c * 3 + 2];

    const e1x = source[b * 3] - source[a * 3];
    const e1y = source[b * 3 + 1] - source[a * 3 + 1];
    const e1z = source[b * 3 + 2] - source[a * 3 + 2];
    const e2x = source[c * 3] - source[a * 3];
    const e2y = source[c * 3 + 1] - source[a * 3 + 1];
    const e2z = source[c * 3 + 2] - source[a * 3 + 2];

    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const length = Math.hypot(nx, ny, nz);
    if (length > 1e-12) {
      nx /= length;
      ny /= length;
      nz /= length;
    } else {
      nx = 0;
      ny = 0;
      nz = 1;
    }
    faceNormals[triangle * 3] = nx;
    faceNormals[triangle * 3 + 1] = ny;
    faceNormals[triangle * 3 + 2] = nz;
  }

  const incident = new Map<string, number[]>();
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    for (let corner = 0; corner < 3; corner++) {
      const key = positionKey(source, indices[triangle * 3 + corner]);
      const list = incident.get(key);
      if (list) list.push(triangle);
      else incident.set(key, [triangle]);
    }
  }

  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const fnx = faceNormals[triangle * 3];
    const fny = faceNormals[triangle * 3 + 1];
    const fnz = faceNormals[triangle * 3 + 2];

    for (let corner = 0; corner < 3; corner++) {
      const key = positionKey(source, indices[triangle * 3 + corner]);
      const list = incident.get(key);
      let sx = 0;
      let sy = 0;
      let sz = 0;

      if (list) {
        for (const other of list) {
          const ox = faceNormals[other * 3];
          const oy = faceNormals[other * 3 + 1];
          const oz = faceNormals[other * 3 + 2];
          if (fnx * ox + fny * oy + fnz * oz >= cosLimit) {
            sx += ox;
            sy += oy;
            sz += oz;
          }
        }
      }

      let length = Math.hypot(sx, sy, sz);
      if (length <= 1e-12) {
        sx = fnx;
        sy = fny;
        sz = fnz;
        length = 1;
      }

      const offset = triangle * 9 + corner * 3;
      normals[offset] = sx / length;
      normals[offset + 1] = sy / length;
      normals[offset + 2] = sz / length;
    }
  }

  return { positions, normals };
}

/** Clave de posición con 0.0001 mm de tolerancia para unir copias exactas. */
function positionKey(vertices: Float32Array, index: number): string {
  const x = Math.round(vertices[index * 3] * 10_000);
  const y = Math.round(vertices[index * 3 + 1] * 10_000);
  const z = Math.round(vertices[index * 3 + 2] * 10_000);
  return `${x},${y},${z}`;
}
