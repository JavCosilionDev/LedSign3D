import type { Contour } from "../../domain/entities/Contour";
import type { IGeometryEngine, Mesh3D } from "../../domain/ports/IGeometryEngine";
import type {
  IOffsetService,
  OffsetShapeInput,
  OffsetDirection,
} from "../../domain/ports/IOffsetService";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";
import { hasSelfIntersection, signedArea } from "../../domain/value-objects/GeometryUtils";

/**
 * Corrimientos mínimos para reintentar un offset degenerado. Algunos
 * estrechamientos (p. ej. la abertura de una "U") pueden cerrarse justo en la
 * distancia solicitada y devolver un resultado con más área que el original.
 * Se prueban en orden hasta obtener una erosión/dilatación geométricamente
 * válida.
 */
const OFFSET_NUDGES = [0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5] as const;

/**
 * Fachada que combina offset 2D y extrusión/booleanos 3D para construir las
 * secciones de las piezas a partir de un contorno y sus parámetros.
 *
 * Convención de signos: `curveOffset(curve, signedD)` con `signedD > 0`
 * EXPANDE el área del bucle (independientemente de su orientación) y
 * `signedD < 0` la contrae.
 */
export class GeometryPipeline {
  constructor(
    private readonly offset: IOffsetService,
    private readonly engine: IGeometryEngine,
  ) {}

  /** Sección completa del contorno (exterior + agujeros) como input de offset. */
  shapeOf(contour: Contour): OffsetShapeInput {
    return { outer: contour.outer, holes: contour.holes };
  }

  /**
   * Desplaza un bucle y devuelve TODOS los bucles resultantes. Un offset de un
   * contorno cóncavo puede dividirse en varios bucles; conservarlos evita
   * perder partes de la forma.
   */
  offsetLoops(curve: Polygon2D, signedD: number): Polygon2D[] {
    if (signedD === 0) return [curve];
    const direction: OffsetDirection = signedD > 0 ? "outset" : "inset";
    const requested = Math.abs(signedD);
    const inputArea = Math.abs(signedArea(curve));

    for (const nudge of OFFSET_NUDGES) {
      const result = this.offset.offsetShape(
        { outer: curve, holes: [] },
        requested + nudge,
        direction,
      );
      if (!result.outer) continue;
      const loops = [result.outer, ...result.holes];
      if (isValidOffset(direction, inputArea, loops)) return loops;
    }
    throw new Error("El contorno colapsa con el offset aplicado");
  }

  /** Desplaza un bucle individual; `signedD > 0` expande, `signedD < 0` contrae. */
  curveOffset(curve: Polygon2D, signedD: number): Polygon2D {
    return this.offsetLoops(curve, signedD)[0];
  }

  /**
   * Desplaza un contorno (exterior o agujero) hacia el interior del material.
   * Para el exterior (CCW) el material está hacia adentro (inset); para un
   * agujero (CW) el material está hacia afuera (outset).
   */
  boundaryAt(curve: Polygon2D, isHole: boolean, distIntoMaterial: number): Polygon2D {
    return this.curveOffset(curve, isHole ? distIntoMaterial : -distIntoMaterial);
  }

  /** Variante de `boundaryAt` que conserva todos los bucles del offset. */
  boundaryLoopsAt(curve: Polygon2D, isHole: boolean, distIntoMaterial: number): Polygon2D[] {
    return this.offsetLoops(curve, isHole ? distIntoMaterial : -distIntoMaterial);
  }

  /**
   * Bucles de la sección de un muro que sigue TODOS los contornos del letrero
   * (exterior + agujeros), de espesor `thickness`, con su cara exterior a
   * `baseInset` del contorno nominal. Interpretados con EvenOdd.
   */
  wallLoops(contour: Contour, thickness: number, baseInset = 0): Polygon2D[] {
    const loops = [
      ...this.boundaryLoopsAt(contour.outer, false, baseInset),
      ...this.boundaryLoopsAt(contour.outer, false, baseInset + thickness),
    ];
    for (const hole of contour.holes) {
      loops.push(...this.boundaryLoopsAt(hole, true, baseInset));
      loops.push(...this.boundaryLoopsAt(hole, true, baseInset + thickness));
    }
    return loops;
  }

  /** Bucles del panel difusor: forma completa inseted por `distance`. */
  panelLoops(contour: Contour, distance: number): Polygon2D[] {
    const loops = [...this.boundaryLoopsAt(contour.outer, false, distance)];
    for (const hole of contour.holes) {
      loops.push(...this.boundaryLoopsAt(hole, true, distance));
    }
    return loops;
  }

  /**
   * Bucles de una pared que crece hacia AFUERA del contorno nominal, desde
   * `outset` hasta `outset + thickness`. Se usa para la pared exterior de la
   * base, que queda por fuera de la tapa.
   */
  outerWallLoops(contour: Contour, thickness: number, outset: number): Polygon2D[] {
    return [
      ...this.offsetLoops(contour.outer, outset),
      ...this.offsetLoops(contour.outer, outset + thickness),
    ];
  }

  /** Bucles del suelo: borde exterior a `outset` del contorno, con agujeros nominales. */
  floorLoops(contour: Contour, outset: number): Polygon2D[] {
    return [...this.offsetLoops(contour.outer, outset), ...contour.holes];
  }

  /** Extruye una lista de bucles (EvenOdd). */
  async extrudeLoops(loops: readonly Polygon2D[], height: number): Promise<Mesh3D> {
    return this.engine.extrudeLoops(loops, height, "EvenOdd");
  }

  /** Extruye la forma completa de un contorno. */
  async extrudeContour(contour: Contour, height: number): Promise<Mesh3D> {
    return this.extrudeLoops([contour.outer, ...contour.holes], height);
  }

  union(a: Mesh3D, b: Mesh3D): Promise<Mesh3D> {
    return this.engine.union(a, b);
  }

  difference(a: Mesh3D, b: Mesh3D): Promise<Mesh3D> {
    return this.engine.difference(a, b);
  }
}

/**
 * Un offset es válido si:
 *  - produce al menos un bucle,
 *  - ningún bucle se cruza a sí mismo (un cruce genera paredes atravesadas),
 *  - y un inset de un solo bucle no aumenta el área.
 *
 * Con varios bucles el resultado puede ser una banda dividida o un anillo; la
 * comprobación de área deja de ser fiable. Los outsets no se validan por área:
 * en formas cóncavas el offset puede resolver el estrechamiento con un área
 * algo menor sin ser degenerado.
 */
function isValidOffset(
  direction: OffsetDirection,
  inputArea: number,
  loops: readonly Polygon2D[],
): boolean {
  if (loops.length === 0) return false;
  if (loops.some((loop) => hasSelfIntersection(loop))) return false;
  if (loops.length > 1 || direction !== "inset") return true;
  return Math.abs(signedArea(loops[0])) <= inputArea + 1e-6;
}
