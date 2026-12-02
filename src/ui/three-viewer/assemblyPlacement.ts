import type { Assembly } from "../../domain/entities/Assembly";
import { assemblyParts } from "../../domain/entities/Assembly";
import type { Part } from "../../domain/entities/Part";
import type { AssemblyFit } from "../../domain/value-objects/AssemblyFit";

export type AssemblyViewMode = "assembled" | "exploded";

/** Separación visual entre piezas en el modo explosionado (mm). */
export const EXPLODE_GAP = 12;

export interface PartPlacement {
  readonly part: Part;
  /** Desplazamiento vertical (Z del modelo) para colocar esta pieza. */
  readonly zOffset: number;
}

/**
 * Posiciona las piezas de un ensamblaje usando el modelo de encaje:
 *
 *  - assembled: la tapa apoya en el suelo de la base, el labio rodea la guía
 *    central y el panel queda al ras dentro del rebaje.
 *  - exploded: las piezas se separan en Z para inspeccionarlas, conservando
 *    su orden base → tapa → panel.
 *
 * No usa el bounding box de las mallas: las superficies de apoyo son datos
 * del `AssemblyFit`, no una consecuencia accidental de la geometría.
 */
export function assemblyPlacements(
  assembly: Assembly,
  fit: AssemblyFit,
  mode: AssemblyViewMode = "assembled",
): PartPlacement[] {
  const baseZ = 0;
  const tapaZ =
    mode === "assembled"
      ? fit.z.tapaBottom
      : fit.z.baseFloorTop + Math.max(fit.base.outerWallHeight, fit.base.guideHeight) + EXPLODE_GAP;
  const panelZ =
    mode === "assembled" ? fit.z.panelBottom : tapaZ + fit.tapa.wallHeight + EXPLODE_GAP;

  const placements: PartPlacement[] = [];
  for (const part of assemblyParts(assembly)) {
    if (!part.mesh) continue;
    const zOffset = part.type === "base" ? baseZ : part.type === "tapa" ? tapaZ : panelZ;
    placements.push({ part, zOffset });
  }
  return placements;
}
