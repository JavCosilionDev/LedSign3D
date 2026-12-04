/** Información del renderizador WebGL que está usando el visor. */
export interface GpuInfo {
  /** Nombre comercial del renderizador, si el navegador lo expone. */
  readonly name: string | null;
  /** `true` cuando el contexto es un renderizador por software. */
  readonly software: boolean;
}

const SOFTWARE_PATTERN = /swiftshader|software|llvmpipe|softpipe|basic render|microsoft basic/i;

/** Heurística pura para reconocer renderizadores por software. */
export function isSoftwareRenderer(name: string | null | undefined): boolean {
  return typeof name === "string" && SOFTWARE_PATTERN.test(name);
}

/**
 * Lee el nombre del renderizador y decide si es software.
 *
 * `WEBGL_debug_renderer_info` es la única vía estándar para saber qué GPU usa
 * el navegador. Algunos navegadores la ocultan por privacidad; en ese caso se
 * devuelve `name: null` y se asume hardware (la app ya solicitó
 * `powerPreference: "high-performance"`).
 */
export function readGpuInfo(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuInfo {
  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const unmaskedName = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : null;
  const name = typeof unmaskedName === "string" ? unmaskedName : null;
  return { name, software: isSoftwareRenderer(name) };
}
