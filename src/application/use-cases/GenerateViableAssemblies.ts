import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { groupContourIslands } from "../../domain/value-objects/ContourGrouping";
import { ValidationError } from "../../domain/value-objects/ValidationError";
import { applySvgScale } from "../../domain/value-objects/SvgScale";
import {
  areAssembliesViable,
  filterPrintableContours,
  nextViableSvgSize,
} from "../../domain/value-objects/SvgViability";
import type { IGeometryGateway } from "../ports/IGeometryGateway";

export interface GenerateViableAssembliesDeps {
  readonly gateway: IGeometryGateway;
}

export interface ViableGeneration {
  readonly assemblies: Assembly[];
  /** Configuración efectiva; su `svgMaxDimension` puede ser mayor que la pedida. */
  readonly settings: ProjectSettings;
  /** `true` si fue necesario subir el tamaño para lograr piezas cerradas. */
  readonly autoAdjusted: boolean;
  /** Contornos descartados por ser demasiado estrechos para el panel. */
  readonly skippedContours: number;
}

export interface GenerateViableOptions {
  /** Permite abortar los reintentos cuando llega una generación más reciente. */
  readonly isCancelled?: () => boolean;
}

/**
 * Genera los ensamblajes y, si alguna pieza no es un sólido cerrado, sube el
 * tamaño máximo del SVG por una escalera de candidatos hasta encontrar uno
 * viable. El tamaño efectivo se devuelve para que la UI pueda reflejarlo.
 *
 * La viabilidad se comprueba sobre las mallas reales: un SVG puede generar
 * piezas abiertas cuando sus figuras quedan tan próximas que las paredes
 * offset se solapan. En ese caso, agrandar el letrero separa las figuras y
 * vuelve a producir tres sólidos exportables.
 */
export class GenerateViableAssemblies {
  constructor(private readonly deps: GenerateViableAssembliesDeps) {}

  async execute(
    contours: readonly Contour[],
    settings: ProjectSettings,
    options: GenerateViableOptions = {},
  ): Promise<ViableGeneration> {
    if (contours.length === 0) {
      return { assemblies: [], settings, autoAdjusted: false, skippedContours: 0 };
    }

    const requested = settings.get("svgMaxDimension");
    const triedTargets = new Set<number>();
    const outlineMode = settings.get("svgSoloBorde") === 1;
    const panelInset = computeAssemblyFit(settings).panel.panelInset;
    let size = requested;
    let lastError: Error | null = null;

    for (;;) {
      this.throwIfCancelled(options);
      const scaled = applySvgScale(contours, size);

      // En el modo de contorno, las islas interiores se agrupan con su
      // contorno raíz antes de filtrar y generar.
      const grouped = outlineMode ? groupContourIslands(scaled.contours).contours : scaled.contours;
      const printable = filterPrintableContours(grouped, panelInset);
      if (printable.contours.length === 0) {
        throw new Error(
          "Todas las formas del SVG son demasiado estrechas para generar un panel imprimible. " +
            "Simplifica el SVG o aumenta el tamaño máximo.",
        );
      }

      // Si se descartaron formas, se vuelve a escalar el resto para que la
      // geometría conservada siga alcanzando el tamaño pedido aunque el sliver
      // descartado dominara el bounding box conjunto.
      const working =
        printable.dropped > 0
          ? applySvgScale(printable.contours, size)
          : { contours: printable.contours, info: scaled.info };

      // Varios tamaños pedidos producen la misma geometría cuando el SVG ya era
      // más grande que el objetivo. No repetimos una generación idéntica.
      if (!triedTargets.has(working.info.maxDimension)) {
        triedTargets.add(working.info.maxDimension);
        const candidateSettings = settings.set("svgMaxDimension", size);
        let generated: Assembly[] | null = null;

        try {
          generated = await this.deps.gateway.generateAssemblies(
            working.contours,
            candidateSettings,
          );
        } catch (err) {
          // Un error de validación de parámetros no se arregla agrandando el
          // letrero; el resto de fallos geométricos sí pueden ser viables en
          // el siguiente tamaño candidato.
          if (err instanceof ValidationError) throw err;
          this.throwIfCancelled(options);
          lastError = err instanceof Error ? err : new Error(String(err));
        }
        this.throwIfCancelled(options);

        // Sin ensamblajes no hay nada que validar; el pipeline lo tratará como
        // error. Evitamos reintentar tamaños que tampoco generarían piezas.
        if (generated && (generated.length === 0 || areAssembliesViable(generated))) {
          return {
            assemblies: generated,
            settings: candidateSettings,
            autoAdjusted: size !== requested,
            skippedContours: printable.dropped,
          };
        }
      }

      const next = nextViableSvgSize(size);
      if (next === null) {
        const detail = lastError ? ` Último error: ${lastError.message}` : "";
        throw new Error(
          `No se pudo generar un letrero viable: las piezas siguen abiertas con un ` +
            `tamaño máximo de ${size} mm. Ajusta los parámetros o simplifica el SVG.${detail}`,
        );
      }
      size = next;
    }
  }

  private throwIfCancelled(options: GenerateViableOptions): void {
    if (options.isCancelled?.()) {
      throw new Error("Generación reemplazada por una más reciente");
    }
  }
}
