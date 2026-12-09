import { create } from "zustand";
import type { Contour } from "../../domain/entities/Contour";
import type { Assembly } from "../../domain/entities/Assembly";
import type { ProjectSettingsValues } from "../../domain/value-objects/ProjectSettings";

/**
 * Estado del proyecto según el ciclo de vida del SVG.
 *
 * `parsed`: el SVG se ha procesado y hay contornos listos, pero la geometría
 * todavía no se ha generado (la generación es manual).
 */
export type ProjectStatus = "empty" | "parsing" | "parsed" | "generating" | "ready" | "error";

interface ProjectState {
  status: ProjectStatus;
  /** Nombre del archivo SVG cargado. */
  fileName: string | null;
  /** Contenido fuente del SVG (sin sanitizar aún; se sanitiza al procesar). */
  svgSource: string | null;
  /** Contornos extraídos del SVG. */
  contours: Contour[];
  /** Ensamblajes generados (uno por contorno). */
  assemblies: Assembly[];
  /** Configuración con la que se generaron los ensamblajes actuales. */
  geometrySettings: ProjectSettingsValues | null;
  /** Mensaje de error si status === "error". */
  error: string | null;
  /** `true` mientras una generación tarda más de lo habitual. */
  slowGeneration: boolean;
  /** Contornos descartados por ser demasiado estrechos para el panel. */
  skippedContours: number;

  setSvgSource: (svg: string, fileName: string) => void;
  setStatus: (status: ProjectStatus, error?: string) => void;
  setContours: (contours: Contour[]) => void;
  setAssemblies: (assemblies: Assembly[], settings: ProjectSettingsValues) => void;
  setSlowGeneration: (value: boolean) => void;
  setSkippedContours: (value: number) => void;
  clear: () => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
  status: "empty",
  fileName: null,
  svgSource: null,
  contours: [],
  assemblies: [],
  geometrySettings: null,
  error: null,
  slowGeneration: false,
  skippedContours: 0,

  setSvgSource: (svgSource, fileName) =>
    set({
      svgSource,
      fileName,
      status: "parsing",
      contours: [],
      assemblies: [],
      geometrySettings: null,
      error: null,
      slowGeneration: false,
      skippedContours: 0,
    }),

  setStatus: (status, error) =>
    set({
      status,
      error: error ?? null,
      slowGeneration: false,
      skippedContours: 0,
    }),

  setContours: (contours) =>
    set((state) => ({
      contours,
      status: contours.length > 0 ? state.status : "error",
      error:
        contours.length > 0
          ? state.error
          : (state.error ?? "El SVG no contiene formas cerradas procesables"),
    })),

  setAssemblies: (assemblies, settings) =>
    set({
      assemblies,
      geometrySettings: settings,
      status: assemblies.length > 0 ? "ready" : "error",
      error: assemblies.length > 0 ? null : "No se generaron piezas para el SVG",
      slowGeneration: false,
    }),

  setSlowGeneration: (slowGeneration) => set({ slowGeneration }),

  setSkippedContours: (skippedContours) => set({ skippedContours }),

  clear: () =>
    set({
      status: "empty",
      fileName: null,
      svgSource: null,
      contours: [],
      assemblies: [],
      geometrySettings: null,
      error: null,
      slowGeneration: false,
      skippedContours: 0,
    }),
}));
