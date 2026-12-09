import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

/**
 * Orquesta el flujo de generación del modelo:
 *  1. Al cargar un SVG → sanitiza y parsea en el hilo principal → contornos.
 *  2. Escala los contornos (hilo principal) según "Configurar SVG".
 *  3. Envía los contornos escalados + parámetros al worker → ensamblajes.
 *     Si alguna pieza no es cerrada, sube el tamaño máximo automáticamente.
 *  4. Ante cambios de parámetros → regenera (debounced 250 ms).
 */
export function useModelPipeline(gateway: IGeometryGateway): void {
  const svgSource = useProjectStore((s) => s.svgSource);
  const setContours = useProjectStore((s) => s.setContours);
  const setAssemblies = useProjectStore((s) => s.setAssemblies);
  const setStatus = useProjectStore((s) => s.setStatus);
  const settings = useSettingsStore((s) => s.settings);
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
        // Escalar y validar en el hilo principal evita reenviar el SVG al
        // cambiar solo el tamaño. Si las piezas no son cerradas, el caso de
        // uso sube el tamaño máximo y devuelve la configuración efectiva.
        const result = await generateViable.execute(contours, config, {
          isCancelled: () => requestId !== requestIdRef.current,
        });
        // Solo la última generación puede escribir el estado: el worker puede
        // resolver antes una petición vieja.
        if (requestId !== requestIdRef.current) return;
        // Si la configuración cambió durante la generación, este resultado ya
        // no representa lo que pidió el usuario; lo reemplaza el más reciente.
        const current = useSettingsStore.getState().settings;
        if (!settingsValuesEqual(current.toJSON(), config.toJSON())) return;
        setAssemblies(result.assemblies, result.settings.toJSON());
        useProjectStore.getState().setSkippedContours(result.skippedContours);
        const effectiveSize = result.settings.get("svgMaxDimension");
        if (effectiveSize !== config.get("svgMaxDimension")) {
          useSettingsStore.getState().setParam("svgMaxDimension", effectiveSize);
        }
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

  // Nuevo SVG: parsear (hilo principal) y generar.
  useEffect(() => {
    if (!svgSource) return;
    // Invalida cualquier generación en vuelo del SVG anterior.
    requestIdRef.current++;
    try {
      const contours = parseSvg.execute(svgSource);
      setContours(contours);
      // Leer la configuración actual evita generar con un valor capturado
      // antes de que React procese un cambio simultáneo de parámetros.
      void generate(contours, useSettingsStore.getState().settings);
    } catch (err) {
      setStatus("error", toErrorMessage(err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svgSource]);

  // Cambios de parámetros: regenerar con debounce. Si el ajuste automático ya
  // generó con esta misma configuración, no se repite el trabajo.
  const debouncedSettings = useDebouncedValue(settings, 250);
  useEffect(() => {
    const state = useProjectStore.getState();
    if (state.contours.length === 0) return;
    if (
      state.geometrySettings &&
      settingsValuesEqual(state.geometrySettings, debouncedSettings.toJSON())
    ) {
      return;
    }
    void generate(state.contours, debouncedSettings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSettings]);
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Devuelve el valor tras `delay` ms sin cambios. */
function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
