import type { Polygon2D } from "../value-objects/Polygon2D";
import type { BoundingBox } from "../value-objects/BoundingBox";

/**
 * Formas rellenas dentro de un agujero del contorno (por ejemplo, las barras
 * interiores de un logo). En el modo "SVG dibuja solo el borde" se elevan como
 * parte del borde del difusor en lugar de generar letreros independientes.
 */
export interface ContourShape {
  readonly outer: Polygon2D;
  readonly holes: readonly Polygon2D[];
}

/**
 * Contorno cerrado 2D extraído del SVG: un exterior (sentido antihorario por
 * convención) y cero o más agujeros (sentido horario). Corresponde a una
 * forma rellenable del documento SVG.
 */
export interface Contour {
  /** Identificador único (índice del contorno en el documento). */
  readonly id: string;
  /** Nombre descriptivo para exportación (derivado del id). */
  readonly name: string;
  /** Polígono exterior del contorno (CCW). */
  readonly outer: Polygon2D;
  /** Agujeros interiores (CW). Vacío si no tiene agujeros. */
  readonly holes: readonly Polygon2D[];
  /** Rectángulo envolvente del contorno. */
  readonly boundingBox: BoundingBox;
  /**
   * Islas rellenas dentro de los agujeros. Solo se usan en el modo de borde
   * elevado; en el resto del flujo se ignoran.
   */
  readonly islands?: readonly ContourShape[];
}
