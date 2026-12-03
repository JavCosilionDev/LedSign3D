import type { Point2D } from "./Point2D";
import type { Polygon2D } from "./Polygon2D";

/**
 * Funciones matemáticas puras sobre polígonos 2D. Sin dependencias externas;
 * usadas por la lógica de dominio y por los tests de regresión.
 */

/**
 * Área con signo (método del cordón / shoelace).
 * > 0 => sentido antihorario (CCW, área positiva / relleno).
 * < 0 => sentido horario (CW, área negativa / agujero).
 */
export function signedArea(polygon: Polygon2D): number {
  const pts = polygon.points;
  let area = 0;
  const n = polygon.isClosed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** Devuelve una copia del polígono con la orientación indicada (cw = true → horario). */
export function ensureOrientation(polygon: Polygon2D, cw: boolean): Polygon2D {
  const isCw = signedArea(polygon) < 0;
  if (isCw === cw) return polygon;
  return { ...polygon, points: [...polygon.points].reverse() };
}

/** Centroide (baricentro) de un polígono simple. */
export function centroid(polygon: Polygon2D): Point2D {
  const pts = polygon.points;
  let a = 0;
  let cx = 0;
  let cy = 0;
  const n = polygon.isClosed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const cross = p.x * q.y - q.x * p.y;
    a += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-12) {
    const b = boundingBoxCentroid(pts);
    return b;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

function boundingBoxCentroid(pts: readonly Point2D[]): Point2D {
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / pts.length, y: sy / pts.length };
}

/** Distancia mínima desde un punto a la recta definida por los puntos a y b. */
export function pointLineDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / Math.sqrt(lenSq);
}

/**
 * Test de punto dentro de polígono (ray casting, regla even-odd).
 * No incluye puntos exactamente sobre el contorno de forma determinista.
 */
export function pointInPolygon(p: Point2D, polygon: Polygon2D): boolean {
  const pts = polygon.points;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    const crosses = a.y > p.y !== b.y > p.y;
    if (crosses) {
      const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (x > p.x) inside = !inside;
    }
  }
  return inside;
}

/**
 * Devuelve un punto que cae dentro del polígono, sin usar un vértice.
 *
 * Se prueban varias alturas de barrido y se elige el punto medio de un
 * intervalo interior (pares de intersecciones). Esto evita el problema de
 * usar el primer vértice, que puede estar sobre el borde de otro contorno.
 */
export function interiorPoint(polygon: Polygon2D): Point2D {
  const pts = polygon.points;
  if (pts.length < 3) return averagePoint(pts);

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const spanY = maxY - minY;
  if (spanY < 1e-12) return averagePoint(pts);

  // Fracciones que evitan coincidir con vértices en la mayoría de formas.
  for (const fraction of [0.5, 0.382, 0.618, 0.25, 0.75, 0.1, 0.9]) {
    const y = minY + spanY * fraction;
    const crossings: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j];
      const b = pts[i];
      if (a.y > y !== b.y > y) {
        crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      if (crossings[i + 1] - crossings[i] <= 1e-9) continue;
      const candidate = { x: (crossings[i] + crossings[i + 1]) / 2, y };
      if (pointInPolygon(candidate, polygon)) return candidate;
    }
  }

  const center = centroid(polygon);
  if (pointInPolygon(center, polygon)) return center;
  return averagePoint(pts);
}

function averagePoint(points: readonly Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/** ¿El punto cae sobre alguna arista del polígono? */
export function pointOnPolygonBoundary(p: Point2D, polygon: Polygon2D, epsilon = 1e-9): boolean {
  const pts = polygon.points;
  const edges = polygon.isClosed ? pts.length : Math.max(0, pts.length - 1);
  for (let i = 0; i < edges; i++) {
    if (pointOnSegment(p, pts[i], pts[(i + 1) % pts.length], epsilon)) return true;
  }
  return false;
}

function pointOnSegment(p: Point2D, a: Point2D, b: Point2D, epsilon: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < epsilon * epsilon) {
    return Math.hypot(p.x - a.x, p.y - a.y) <= epsilon;
  }
  const cross = (p.x - a.x) * dy - (p.y - a.y) * dx;
  if (Math.abs(cross) > epsilon * Math.sqrt(lengthSq)) return false;
  const dot = (p.x - a.x) * dx + (p.y - a.y) * dy;
  return dot >= -epsilon && dot <= lengthSq + epsilon;
}
