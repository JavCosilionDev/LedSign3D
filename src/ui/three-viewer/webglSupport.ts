/**
 * Comprueba si el navegador puede crear un contexto WebGL (2 o 1).
 * Se usa antes de instanciar Three.js para mostrar un mensaje claro en lugar
 * de romper el resto de la aplicación cuando no hay aceleración gráfica.
 */
export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}
