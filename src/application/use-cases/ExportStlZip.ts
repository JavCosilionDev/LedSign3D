import type { Assembly } from "../../domain/entities/Assembly";
import { assemblyParts } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import { PART_FOLDER } from "../../domain/entities/Part";
import type { IStlExporter, StlFormat } from "../../domain/ports/IStlExporter";
import type { IZipExporter, ZipFile } from "../../domain/ports/IZipExporter";
import { assertWatertight } from "../../domain/value-objects/MeshValidation";
import { DIFFUSER_LAYER_HEIGHT_MM } from "../../domain/value-objects/AssemblyFit";
import type { ProjectSettingsValues } from "../../domain/value-objects/ProjectSettings";

export interface ExportStlZipDeps {
  readonly stl: IStlExporter;
  readonly zip: IZipExporter;
}

export interface ExportStlZipOptions {
  readonly format?: StlFormat;
  /** Configuración con la que se generaron las mallas (para las instrucciones). */
  readonly settings?: ProjectSettingsValues;
}

/**
 * Exporta los ensamblajes a un ZIP con un STL por pieza, organizado en
 * subcarpetas por tipo: `base/{forma}.stl`, `tapa/{forma}.stl`,
 * `panel-difusor/{forma}.stl` (plan v0.1 §9).
 *
 * Si se recibe la configuración, añade un `LEEME.txt` con la altura exacta de
 * cambio de filamento cuando el difusor lleva borde elevado.
 */
export class ExportStlZip {
  constructor(private readonly deps: ExportStlZipDeps) {}

  async execute(
    contours: readonly Contour[],
    assemblies: readonly Assembly[],
    options: ExportStlZipOptions = {},
  ): Promise<Blob> {
    const nameByContour = new Map(contours.map((c) => [c.id, c.name]));
    const files: ZipFile[] = [];

    for (const assembly of assemblies) {
      const baseName = nameByContour.get(assembly.contourId) ?? assembly.contourId;
      for (const part of assemblyParts(assembly)) {
        if (!part.mesh) continue;
        const path = `${PART_FOLDER[part.type]}/${baseName}`;
        // Un STL abierto o vacío no es imprimible: bloquear antes de crear el ZIP.
        assertWatertight(part.mesh, path);
        const stl = this.deps.stl.exportMesh(part.mesh, {
          format: options.format,
          name: `${baseName}_${part.type}`,
        });
        files.push({ path: `${path}.stl`, data: stl });
      }
    }

    if (files.length === 0) {
      throw new Error("No hay piezas para exportar");
    }

    if (options.settings) {
      files.push(readmeFile(options.settings));
    }

    return this.deps.zip.createZip(files);
  }
}

/** Genera las instrucciones de impresión, incluido el cambio de filamento. */
function readmeFile(settings: ProjectSettingsValues): ZipFile {
  const panelThickness = settings.espesorPanelDifusor;
  const borderActive = settings.svgSoloBorde === 1 && settings.alturaBordeDifusor > 0;
  const borderHeight = borderActive ? settings.alturaBordeDifusor : 0;
  const colorChangeZ = Math.max(0, panelThickness - borderHeight);

  const lines = [
    "LEDSign3D - Instrucciones de impresión",
    "",
    "Contenido:",
    "  base/            Base con el suelo y las paredes.",
    "  tapa/            Tapa con el rebaje del panel.",
    "  panel-difusor/   Panel difusor.",
    "",
  ];

  if (borderActive) {
    lines.push(
      "DIFUSOR A DOS COLORES (SIN AMS)",
      "  1. Imprime el panel difusor con el borde elevado hacia arriba.",
      "  2. Empieza con el filamento del cuerpo (color A).",
      `  3. Cambia al filamento del borde (color B) a ${colorChangeZ.toFixed(2)} mm de altura.`,
      "  4. El borde y las barras interiores quedarán en color B; el cuerpo, en color A.",
      "",
      `Altura del borde: ${borderHeight.toFixed(1)} mm ` +
        `(${Math.round(borderHeight / DIFFUSER_LAYER_HEIGHT_MM)} capas de ` +
        `${DIFFUSER_LAYER_HEIGHT_MM} mm).`,
      "El borde queda al ras de la tapa; el interior del difusor queda hundido.",
      "",
    );
  } else {
    lines.push("El panel difusor es de un solo color.", "");
  }

  lines.push(
    `Espesor del panel: ${panelThickness.toFixed(1)} mm.`,
    `Altura de capa recomendada: ${DIFFUSER_LAYER_HEIGHT_MM} mm.`,
    "",
    "Nota: en contornos muy estrechos, la app puede omitir la guía central o usar una",
    "pared de tapa uniforme para mantener las tres piezas imprimibles.",
    "",
  );

  return {
    path: "LEEME.txt",
    data: new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
  };
}
