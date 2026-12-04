import type { Assembly } from "../entities/Assembly";
import { assemblyParts } from "../entities/Assembly";
import { PART_TYPES } from "../entities/Part";
import { isWatertight } from "./MeshValidation";
import { paramDefinition } from "./ProjectSettings";

/**
 * Tamaños candidatos (mm) para buscar un letrero viable. La progresión empieza
 * en el mínimo y crece con saltos amplios para no encadenar demasiadas
 * generaciones cuando las figuras del SVG quedan muy próximas.
 */
const VIABILITY_CANDIDATES = [100, 125, 150, 200, 250, 300, 400, 500, 600, 750, 1000] as const;

const SVG_MAX_DIMENSION = paramDefinition("svgMaxDimension").max;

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
 * Siguiente tamaño candidato mayor que `current`. Devuelve `null` cuando ya no
 * queda ninguno dentro del rango del parámetro.
 */
export function nextViableSvgSize(current: number): number | null {
  return VIABILITY_CANDIDATES.find((size) => size > current && size <= SVG_MAX_DIMENSION) ?? null;
}
