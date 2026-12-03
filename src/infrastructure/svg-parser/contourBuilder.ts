import type { Contour } from "../../domain/entities/Contour";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";
import type { BoundingBox } from "../../domain/value-objects/BoundingBox";
import {
  signedArea,
  ensureOrientation,
  pointInPolygon,
  pointOnPolygonBoundary,
  interiorPoint,
} from "../../domain/value-objects/GeometryUtils";
import { boundingBoxOfPoints } from "../../domain/value-objects/BoundingBox";

/** Regla de relleno SVG aplicada a un conjunto de subcaminos. */
export type FillRule = "evenodd" | "nonzero";

interface PolygonEntry {
  readonly polygon: Polygon2D;
  readonly idx: number;
  readonly area: number;
  readonly bbox: BoundingBox;
  readonly interior: { readonly x: number; readonly y: number };
}

/**
 * Agrupa los polígonos planos extraídos del SVG en contornos (exterior +
 * agujeros) aplicando la regla de relleno indicada.
 *
 * - `evenodd`: un polígono en profundidad par es una región rellena
 *   (exterior); en profundidad impar es un agujero.
 * - `nonzero`: se acumula el sentido de giro de toda la cadena de
 *   anidamiento. Una región es agujero cuando la suma de sentidos es cero
 *   (interior con orientación opuesta al exterior).
 *
 * Las islas rellenas dentro de un agujero se tratan como contornos
 * independientes en ambas reglas.
 */
export function buildContours(
  polygons: readonly Polygon2D[],
  fillRule: FillRule = "evenodd",
): Contour[] {
  const entries: PolygonEntry[] = polygons
    .filter((p) => p.points.length >= 3 && Math.abs(signedArea(p)) > 1e-9)
    .map((polygon, idx) => ({
      polygon,
      idx,
      area: Math.abs(signedArea(polygon)),
      bbox: boundingBoxOfPoints(polygon.points),
      interior: interiorPoint(polygon),
    }))
    .sort((a, b) => b.area - a.area);
  if (entries.length === 0) return [];

  // parent[i] = índice (en `entries`) del polígono de menor área que lo contiene.
  const parent = new Array<number>(entries.length).fill(-1);
  for (let i = 0; i < entries.length; i++) {
    let best = -1;
    let bestArea = Number.POSITIVE_INFINITY;
    for (let j = 0; j < entries.length; j++) {
      if (i === j || entries[j].area <= entries[i].area) continue;
      // Prefiltro barato: un contenedor debe abarcar el bbox del hijo.
      if (!bboxContains(entries[j].bbox, entries[i].bbox)) continue;
      // Un contorno que toca o comparte borde no está estrictamente dentro:
      // tratarlo como agujero produciría una región no manifold.
      if (touchesBoundary(entries[i].polygon, entries[j].polygon)) continue;
      if (!pointInPolygon(entries[i].interior, entries[j].polygon)) continue;
      if (entries[j].area < bestArea) {
        best = j;
        bestArea = entries[j].area;
      }
    }
    parent[i] = best;
  }

  // Profundidad de anidamiento (0 = exterior raíz, 1 = agujero, 2 = isla, ...).
  const depth = new Array<number>(entries.length).fill(0);
  for (let i = 0; i < entries.length; i++) {
    let d = 0;
    let cur = i;
    const seen = new Set<number>();
    while (parent[cur] !== -1 && !seen.has(cur)) {
      seen.add(cur);
      cur = parent[cur];
      d++;
    }
    depth[i] = d;
  }

  // Sentido de giro acumulado para la regla nonzero. El padre siempre tiene
  // mayor área y aparece antes en `entries`, así que su valor ya está calculado.
  const orientation = entries.map((entry) => (signedArea(entry.polygon) >= 0 ? 1 : -1));
  const winding = new Array<number>(entries.length).fill(0);
  for (let i = 0; i < entries.length; i++) {
    winding[i] = (parent[i] === -1 ? 0 : winding[parent[i]]) + orientation[i];
  }

  const isHole = entries.map((_, i) =>
    fillRule === "evenodd" ? depth[i] % 2 !== 0 : winding[i] === 0,
  );

  const childrenOf = (k: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < parent.length; i++) {
      if (parent[i] === k) out.push(i);
    }
    return out;
  };

  const contours: Contour[] = [];
  for (let k = 0; k < entries.length; k++) {
    if (isHole[k]) continue; // solo regiones rellenas (exteriores o islas)
    // Una región rellena contenida en otra región rellena ya está cubierta
    // (caso típico de nonzero con subcaminos en el mismo sentido).
    if (parent[k] !== -1 && !isHole[parent[k]]) continue;
    const outer = ensureOrientation(entries[k].polygon, false);
    const holes = childrenOf(k)
      .filter((idx) => isHole[idx])
      .map((idx) => ensureOrientation(entries[idx].polygon, true));

    contours.push({
      id: `contour-${entries[k].idx + 1}`,
      name: `forma-${entries[k].idx + 1}`,
      outer,
      holes,
      boundingBox: boundingBoxOfPoints(outer.points),
    });
  }
  return contours;
}

function bboxContains(outer: BoundingBox, inner: BoundingBox): boolean {
  const epsilon = 1e-9;
  return (
    outer.minX <= inner.minX + epsilon &&
    outer.maxX >= inner.maxX - epsilon &&
    outer.minY <= inner.minY + epsilon &&
    outer.maxY >= inner.maxY - epsilon
  );
}

/** ¿Algún vértice del hijo cae sobre el borde del padre? */
function touchesBoundary(child: Polygon2D, parent: Polygon2D): boolean {
  for (const point of child.points) {
    if (pointOnPolygonBoundary(point, parent)) return true;
  }
  return false;
}
