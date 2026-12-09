import type { Assembly } from "../entities/Assembly";
import type { Contour } from "../entities/Contour";
import { assemblyParts } from "../entities/Assembly";
import { PART_TYPES } from "../entities/Part";
import { isWatertight } from "./MeshValidation";
import { paramDefinition } from "./ProjectSettings";

/**
 * Tamaños candidatos (mm) para sugerir un tamaño viable. La progresión empieza
 * en el mínimo y crece con saltos amplios. Ya no se aplican automáticamente:
 * solo se usan para proponer una alternativa cuando el tamaño elegido no
 * genera piezas imprimibles.
 */
const VIABILITY_CANDIDATES = [100, 125, 150, 200, 250, 255, 300, 400, 500, 600, 750, 1000] as const;

const SVG_MAX_DIMENSION = paramDefinition("svgMaxDimension").max;

/** Ancho mínimo que debe quedar al panel después de aplicar el inset. */
const MIN_PANEL_REMAINING_MM = 0.2;

export interface PrintableContours {
  readonly contours: Contour[];
  /** Contornos descartados por no poder generar un panel imprimible. */
  readonly dropped: number;
}

/**
 * Descarta contornos demasiado estrechos para sobrevivir al inset del panel
 * (por ejemplo, un sliver de 0,6 mm en un SVG de 1175 mm). Sin este filtro, el
 * offset colapsa y tumba la generación completa.
 */
export function filterPrintableContours(
  contours: readonly Contour[],
  panelInset: number,
): PrintableContours {
  const minWidth = 2 * panelInset + MIN_PANEL_REMAINING_MM;
  const kept: Contour[] = [];
  let dropped = 0;

  for (const contour of contours) {
    const width = contour.boundingBox.maxX - contour.boundingBox.minX;
    const height = contour.boundingBox.maxY - contour.boundingBox.minY;
    if (Math.min(width, height) < minWidth) {
      dropped++;
      continue;
    }
    kept.push(contour);
  }

  return { contours: kept, dropped };
}

/**
 * Un letrero es viable cuando cada contorno tiene las tres piezas y todas sus
 * mallas son sólidos cerrados (exportables a STL).
 */
export function areAssembliesViable(assemblies: readonly Assembly[]): boolean {
  if (assemblies.length === 0) return false;
  return assemblies.every((assembly) => {
    const parts = assemblyParts(assembly);
    if (parts.length !== PART_TYPES.length) return false;
    return parts.every((part) => part.mesh !== undefined && isWatertight(part.mesh));
  });
}

/**
 * Siguiente tamaño candidato mayor que `current`, sin superar `maxSize`.
 * Devuelve `null` cuando ya no queda ninguno dentro del rango.
 *
 * Se usa para sugerir una alternativa al usuario; el tamaño solicitado nunca
 * se modifica automáticamente.
 */
export function nextViableSvgSize(
  current: number,
  maxSize: number = SVG_MAX_DIMENSION,
): number | null {
  const limit = Math.min(maxSize, SVG_MAX_DIMENSION);
  return VIABILITY_CANDIDATES.find((size) => size > current && size <= limit) ?? null;
}
