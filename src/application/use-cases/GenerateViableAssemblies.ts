import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { applySvgScale } from "../../domain/value-objects/SvgScale";
import { areAssembliesViable, nextViableSvgSize } from "../../domain/value-objects/SvgViability";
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
      return { assemblies: [], settings, autoAdjusted: false };
    }

    const requested = settings.get("svgMaxDimension");
    const triedTargets = new Set<number>();
    let size = requested;

    for (;;) {
      this.throwIfCancelled(options);
      const scaled = applySvgScale(contours, size);

      // Varios tamaños pedidos producen la misma geometría cuando el SVG ya era
      // más grande que el objetivo. No repetimos una generación idéntica.
      if (!triedTargets.has(scaled.info.maxDimension)) {
        triedTargets.add(scaled.info.maxDimension);
        const candidateSettings = settings.set("svgMaxDimension", size);
        const assemblies = await this.deps.gateway.generateAssemblies(
          scaled.contours,
          candidateSettings,
        );
        this.throwIfCancelled(options);

        // Sin ensamblajes no hay nada que validar; el pipeline lo tratará como
        // error. Evitamos reintentar tamaños que tampoco generarían piezas.
        if (assemblies.length === 0 || areAssembliesViable(assemblies)) {
          return {
            assemblies,
            settings: candidateSettings,
            autoAdjusted: size !== requested,
          };
        }
      }

      const next = nextViableSvgSize(size);
      if (next === null) {
        throw new Error(
          `No se pudo generar un letrero viable: las piezas siguen abiertas con un ` +
            `tamaño máximo de ${size} mm. Ajusta los parámetros o simplifica el SVG.`,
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
