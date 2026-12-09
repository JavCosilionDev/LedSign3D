import type { Contour, ContourShape } from "../entities/Contour";
import type { BoundingBox } from "./BoundingBox";
import { boundingBoxOfPoints } from "./BoundingBox";
import type { Polygon2D } from "./Polygon2D";
import { interiorPoint, pointInPolygon, pointOnPolygonBoundary, signedArea } from "./GeometryUtils";

export interface GroupedContours {
  /** Contornos raíz, con sus islas interiores ya adjuntas. */
  readonly contours: Contour[];
  /** Número de contornos que se han convertido en islas de otro contorno. */
  readonly islandCount: number;
}

/**
 * Agrupa los contornos rellenos que viven dentro de un agujero de otro
 * contorno. Es el caso típico de un logo dibujado solo con el borde: las
 * barras interiores de las letras son islas dentro de los huecos.
 *
 * Sin este agrupamiento, cada isla se trataría como un letrero independiente.
 * El modo de borde elevado usa las islas como parte del mismo difusor.
 */
export function groupContourIslands(contours: readonly Contour[]): GroupedContours {
  if (contours.length < 2) {
    return { contours: [...contours], islandCount: 0 };
  }

  const entries = contours.map((contour) => ({
    contour,
    interior: interiorPoint(contour.outer),
    bboxArea: bboxArea(contour.boundingBox),
  }));

  // parent[i] = contorno cuyo agujero contiene estrictamente al contorno i.
  const parent = new Array<number>(contours.length).fill(-1);
  for (let i = 0; i < entries.length; i++) {
    const child = entries[i];
    let best = -1;
    let bestHoleArea = Number.POSITIVE_INFINITY;

    for (let j = 0; j < entries.length; j++) {
      if (i === j) continue;
      const candidate = entries[j];
      // El contenedor debe ser mayor; prefiltro barato antes de recorrer puntos.
      if (candidate.bboxArea <= child.bboxArea) continue;
      if (!bboxContains(candidate.contour.boundingBox, child.contour.boundingBox)) continue;

      for (const hole of candidate.contour.holes) {
        const holeBox = boundingBoxOfPoints(hole.points);
        if (!bboxContains(holeBox, child.contour.boundingBox)) continue;
        if (touchesBoundary(child.contour.outer, hole)) continue;
        if (!pointInPolygon(child.interior, hole)) continue;

        const area = Math.abs(signedArea(hole));
        if (area < bestHoleArea) {
          best = j;
          bestHoleArea = area;
        }
      }
    }
    parent[i] = best;
  }

  const childrenOf = new Map<number, number[]>();
  for (let i = 0; i < parent.length; i++) {
    const p = parent[i];
    if (p === -1) continue;
    const list = childrenOf.get(p);
    if (list) list.push(i);
    else childrenOf.set(p, [i]);
  }

  const roots: Contour[] = [];
  let islandCount = 0;

  for (let i = 0; i < entries.length; i++) {
    if (parent[i] !== -1) continue;
    const islands: ContourShape[] = [];
    const stack = [...(childrenOf.get(i) ?? [])];
    while (stack.length > 0) {
      const childIndex = stack.pop()!;
      const child = entries[childIndex].contour;
      islands.push({ outer: child.outer, holes: child.holes });
      islandCount++;
      stack.push(...(childrenOf.get(childIndex) ?? []));
    }
    roots.push(islands.length > 0 ? { ...entries[i].contour, islands } : entries[i].contour);
  }

  return { contours: roots, islandCount };
}

function bboxArea(box: BoundingBox): number {
  return Math.max(0, box.maxX - box.minX) * Math.max(0, box.maxY - box.minY);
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

/** ¿Algún vértice de la isla cae sobre el borde del agujero? */
function touchesBoundary(child: Polygon2D, hole: Polygon2D): boolean {
  for (const point of child.points) {
    if (pointOnPolygonBoundary(point, hole)) return true;
  }
  return false;
}
