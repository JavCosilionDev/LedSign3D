import type { Assembly } from "../../domain/entities/Assembly";
import type { AssemblyFit } from "../../domain/value-objects/AssemblyFit";

/** Modelo que el visor tiene en pantalla: mallas y cotas de encaje. */
export interface ViewerModel {
  readonly assemblies: readonly Assembly[];
  readonly fit: AssemblyFit;
}

/**
 * Decide si hay que reencuadrar la cámara al reconstruir la escena.
 *
 * Solo un modelo nuevo (mallas o fit distintos) reencuadra. Cambiar de vista
 * (ensamblado/explosionado) reutiliza las mismas referencias, así que conserva
 * la posición y el zoom que el usuario tenga en ese momento.
 */
export function shouldRefitView(previous: ViewerModel | null, next: ViewerModel): boolean {
  if (previous === null) return true;
  return previous.assemblies !== next.assemblies || previous.fit !== next.fit;
}
