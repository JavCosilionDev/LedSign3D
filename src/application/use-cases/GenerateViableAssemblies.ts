import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { paramDefinition } from "../../domain/value-objects/ProjectSettings";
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
  /** Configuración efectiva: es siempre la que eligió el usuario. */
  readonly settings: ProjectSettings;
  /** Contornos descartados por ser demasiado estrechos para el panel. */
  readonly skippedContours: number;
}

export interface GenerateViableOptions {
  /** Permite abortar los reintentos cuando llega una generación más reciente. */
  readonly isCancelled?: () => boolean;
}

const SVG_MAX_DIMENSION = paramDefinition("svgMaxDimension").max;

/**
 * Genera los ensamblajes exactamente al tamaño máximo elegido por el usuario.
 *
 * Decisión de producto: el tamaño es una elección explícita y no se modifica
 * en silencio. Antes, si las piezas no eran cerradas, se probaban tamaños cada
 * vez mayores hasta encontrar uno viable; eso podía convertir 245/250 mm en
 * 400 mm sin que el usuario lo pidiera. Ahora, si el tamaño elegido no produce
 * piezas imprimibles, se lanza un error accionable que sugiere una alternativa
 * (sin aplicarla).
 */
export class GenerateViableAssemblies {
  constructor(private readonly deps: GenerateViableAssembliesDeps) {}

  async execute(
    contours: readonly Contour[],
    settings: ProjectSettings,
    options: GenerateViableOptions = {},
  ): Promise<ViableGeneration> {
    if (contours.length === 0) {
      return { assemblies: [], settings, skippedContours: 0 };
    }

    this.throwIfCancelled(options);
    const size = settings.get("svgMaxDimension");
    const outlineMode = settings.get("svgSoloBorde") === 1;
    const panelInset = computeAssemblyFit(settings).panel.panelInset;

    const scaled = applySvgScale(contours, size);

    // En el modo de contorno, las islas interiores se agrupan con su contorno
    // raíz antes de filtrar y generar.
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
      printable.dropped > 0 ? applySvgScale(printable.contours, size).contours : printable.contours;

    this.throwIfCancelled(options);

    let generated: Assembly[];
    try {
      generated = await this.deps.gateway.generateAssemblies(working, settings);
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      this.throwIfCancelled(options);
      throw unviableSizeError(size, settings, err);
    }
    this.throwIfCancelled(options);

    // Sin ensamblajes no hay nada que validar; el pipeline lo tratará como error.
    if (generated.length > 0 && !areAssembliesViable(generated)) {
      throw unviableSizeError(size, settings, null);
    }

    return { assemblies: generated, settings, skippedContours: printable.dropped };
  }

  private throwIfCancelled(options: GenerateViableOptions): void {
    if (options.isCancelled?.()) {
      throw new Error("Generación reemplazada por una más reciente");
    }
  }
}

/**
 * Mensaje accionable para un tamaño que no produce piezas cerradas. Propone el
 * siguiente tamaño que aún cabe en la cama, pero no lo aplica: el usuario
 * decide.
 */
function unviableSizeError(size: number, settings: ProjectSettings, cause: unknown): Error {
  const bed = settings.get("camaImpresion");
  const suggestion = nextViableSvgSize(size, Math.max(size, Math.min(bed, SVG_MAX_DIMENSION)));

  const parts = [
    `No se pudo generar un letrero imprimible a ${size} mm.`,
    "Las paredes de la tapa, la guía o el rebaje se solapan con ese tamaño.",
  ];

  if (suggestion !== null) {
    parts.push(`Prueba a aumentar el tamaño máximo a ${suggestion} mm.`);
  } else if (size > bed) {
    parts.push(
      `Además, el letrero no cabe en la cama de ${bed} mm; reduce el tamaño o ajusta la cama.`,
    );
  } else {
    parts.push(
      `No quedan tamaños mayores que quepan en la cama de ${bed} mm; reduce el espesor ` +
        "de pared o de labio, aumenta la holgura o simplifica el SVG.",
    );
  }

  if (cause instanceof Error) {
    parts.push(`Detalle: ${cause.message}`);
  }

  return new Error(parts.join(" "));
}
