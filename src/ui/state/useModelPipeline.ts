import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Contour } from "../../domain/entities/Contour";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { settingsValuesEqual } from "../../domain/value-objects/ProjectSettings";
import type { IGeometryGateway } from "../../application/ports/IGeometryGateway";
import { GenerateViableAssemblies } from "../../application/use-cases/GenerateViableAssemblies";
import { ParseSvg } from "../../application/use-cases/ParseSvg";
import { SvgParser } from "../../infrastructure/svg-parser/SvgParser";
import { SvgSanitizer } from "../../infrastructure/svg-parser/SvgSanitizer";
import { useProjectStore } from "./projectStore";
import { useSettingsStore } from "./settingsStore";

/** Tiempo tras el cual se avisa de que la generación está tardando. */
export const SLOW_GENERATION_NOTICE_MS = 10_000;

export interface ModelPipeline {
  /**
   * Genera el modelo con los contornos y la configuración actuales. La
   * generación es manual: ni cargar un SVG ni cambiar parámetros la disparan.
   */
  generateNow: () => void;
}

/**
 * Orquesta el flujo del modelo:
 *  1. Al cargar un SVG → sanitiza y parsea en el hilo principal → contornos.
 *     Deja el proyecto en `parsed`, a la espera de que el usuario genere.
 *  2. `generateNow` escala los contornos (hilo principal) según "Configurar
 *     SVG" y envía los parámetros al worker → ensamblajes.
 *
 * El tamaño elegido no se modifica nunca de forma automática y ningún cambio
 * de parámetros regenera por su cuenta: el usuario decide cuándo aplicar.
 */
export function useModelPipeline(gateway: IGeometryGateway): ModelPipeline {
  const svgSource = useProjectStore((s) => s.svgSource);
  const setContours = useProjectStore((s) => s.setContours);
  const setAssemblies = useProjectStore((s) => s.setAssemblies);
  const setStatus = useProjectStore((s) => s.setStatus);
  const requestIdRef = useRef(0);

  const parseSvg = useMemo(
    () => new ParseSvg({ sanitizer: new SvgSanitizer(), parser: new SvgParser() }),
    [],
  );

  const generateViable = useMemo(() => new GenerateViableAssemblies({ gateway }), [gateway]);

  const generate = useCallback(
    async (contours: readonly Contour[], config: ProjectSettings) => {
      const requestId = ++requestIdRef.current;
      setStatus("generating");
      const slowTimer = setTimeout(() => {
        if (requestId === requestIdRef.current) {
          useProjectStore.getState().setSlowGeneration(true);
        }
      }, SLOW_GENERATION_NOTICE_MS);
      try {
        const result = await generateViable.execute(contours, config, {
          isCancelled: () => requestId !== requestIdRef.current,
        });
        // Solo la última generación puede escribir el estado: el worker puede
        // resolver antes una petición vieja.
        if (requestId !== requestIdRef.current) return;
        // Si la configuración cambió durante la generación, este resultado ya
        // no representa lo que pidió el usuario. No se aplica y se vuelve a
        // "pendiente" para que pueda regenerar cuando quiera.
        const current = useSettingsStore.getState().settings;
        if (!settingsValuesEqual(current.toJSON(), config.toJSON())) {
          setStatus("parsed");
          return;
        }
        setAssemblies(result.assemblies, result.settings.toJSON());
        useProjectStore.getState().setSkippedContours(result.skippedContours);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setStatus("error", toErrorMessage(err));
      } finally {
        clearTimeout(slowTimer);
        if (requestId === requestIdRef.current) {
          useProjectStore.getState().setSlowGeneration(false);
        }
      }
    },
    [generateViable, setStatus, setAssemblies],
  );

  // Nuevo SVG: solo parsear. La generación queda a cargo del usuario.
  useEffect(() => {
    if (!svgSource) return;
    // Invalida cualquier generación en vuelo del SVG anterior.
    requestIdRef.current++;
    try {
      const contours = parseSvg.execute(svgSource);
      setContours(contours);
      if (contours.length > 0) setStatus("parsed");
    } catch (err) {
      setStatus("error", toErrorMessage(err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svgSource]);

  const generateNow = useCallback(() => {
    const state = useProjectStore.getState();
    if (state.contours.length === 0) return;
    // Leer la configuración en el momento del clic evita generar con un valor
    // capturado antes de que React procese un cambio simultáneo.
    void generate(state.contours, useSettingsStore.getState().settings);
  }, [generate]);

  return { generateNow };
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
