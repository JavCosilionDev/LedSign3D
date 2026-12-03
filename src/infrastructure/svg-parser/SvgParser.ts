import type { Contour } from "../../domain/entities/Contour";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";
import type { ISvgParser } from "../../domain/ports/ISvgParser";
import { Matrix2D, parseTransform } from "./Matrix2D";
import { shapeToPath } from "./shapesToPath";
import { flattenPathData } from "./pathDataParser";
import { buildContours, type FillRule } from "./contourBuilder";

/** Etiquetas que agrupan y propagan el sistema de coordenadas. */
const CONTAINER_TAGS = new Set(["svg", "g", "a"]);

/** Etiquetas que no generan geometría y no deben recorrer sus hijos. */
const SKIP_TAGS = new Set([
  "defs",
  "clipPath",
  "mask",
  "pattern",
  "symbol",
  "title",
  "desc",
  "metadata",
  "style",
  "script",
  "text",
  "image",
  "use",
  "foreignObject",
  "line",
  "switch",
]);

/** Segmentos objetivo por vuelta completa de círculo (suavizado uniforme). */
const CIRCLE_SEGMENTS = 256;
/** Tolerancia gruesa para estimar el tamaño del documento (fallback sin viewBox). */
const COARSE_TOLERANCE = 1;
/** Tamaño de documento por defecto si no se puede estimar. */
const DEFAULT_DOC_SIZE = 100;

/**
 * Estilo heredable que afecta a la geometría extraída. `fill` no oculta a los
 * hijos (pueden sobrescribirlo), pero `opacity`, `display` y `visibility` sí
 * condicionan el subárbol.
 */
interface StyleState {
  readonly fill: string;
  readonly fillRule: FillRule;
  readonly fillOpacity: number;
  readonly visibility: string;
  readonly subtreeVisible: boolean;
}

/** Valores iniciales del documento: relleno negro y even-odd (compatibilidad v0.1). */
const DEFAULT_STYLE: StyleState = {
  fill: "black",
  fillRule: "evenodd",
  fillOpacity: 1,
  visibility: "visible",
  subtreeVisible: true,
};

/**
 * Parser de SVG a contornos 2D cerrados.
 *
 * - Requiere un SVG ya SANITIZADO (ver SvgSanitizer).
 * - Se ejecuta en el hilo principal (DOMParser no está garantizado en
 *   Web Workers); los contornos resultantes son datos neutrales que se
 *   envían al worker para la generación de geometría.
 * - Aplica transformaciones de grupos y elementos (translate/scale/rotate/...).
 * - Convierte del sistema de coordenadas de SVG (Y hacia abajo) al estándar
 *   (Y hacia arriba) para que la geometría 3D y el STL no queden espejados.
 * - Respeta `fill`, `fill-rule`, `fill-opacity`, `opacity`, `display` y
 *   `visibility`, incluyendo la herencia desde grupos y la raíz.
 * - Muestrea las curvas con tolerancia adaptativa al tamaño del documento,
 *   dando un suavizado uniforme (~256 segmentos por círculo) en todos los SVGs.
 * - v0.1: ignora texto, imágenes y referencias externas.
 */
export class SvgParser implements ISvgParser {
  parse(svgSource: string): Contour[] {
    const doc = new DOMParser().parseFromString(svgSource, "image/svg+xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("El archivo no es un SVG (XML) válido");
    }
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== "svg") {
      throw new Error("El archivo no contiene un elemento <svg> raíz");
    }

    const tolerance = this.computeTolerance(root);
    const polygonsByRule = new Map<FillRule, Polygon2D[]>();
    const rootStyle = styleFor(root, DEFAULT_STYLE);
    if (rootStyle.subtreeVisible) {
      this.walk(
        root,
        parseTransform(root.getAttribute("transform")),
        polygonsByRule,
        tolerance,
        rootStyle,
      );
    }
    return this.buildContoursByRule(polygonsByRule);
  }

  /** Construye contornos por regla de relleno y renumera para evitar ids repetidos. */
  private buildContoursByRule(polygonsByRule: ReadonlyMap<FillRule, Polygon2D[]>): Contour[] {
    const contours: Contour[] = [];
    for (const [fillRule, polygons] of polygonsByRule) {
      for (const contour of buildContours(polygons, fillRule)) {
        const index = contours.length + 1;
        contours.push({ ...contour, id: `contour-${index}`, name: `forma-${index}` });
      }
    }
    return contours;
  }

  /** Tolerancia de muestreo para ~CIRCLE_SEGMENTS segmentos por vuelta de círculo. */
  private computeTolerance(root: Element): number {
    const docSize = this.documentSize(root);
    return (docSize * Math.PI ** 2) / (4 * CIRCLE_SEGMENTS ** 2);
  }

  /** Dimensión representativa del documento (viewBox o estimación por barrido). */
  private documentSize(root: Element): number {
    const viewBox = parseViewBox(root.getAttribute("viewBox"));
    if (viewBox) return viewBox;
    const coarse: Polygon2D[] = [];
    const byRule = new Map<FillRule, Polygon2D[]>();
    this.walk(
      root,
      parseTransform(root.getAttribute("transform")),
      byRule,
      COARSE_TOLERANCE,
      styleFor(root, DEFAULT_STYLE),
    );
    for (const polygons of byRule.values()) coarse.push(...polygons);
    const size = boundingBoxMaxDimension(coarse);
    return size > 0 ? size : DEFAULT_DOC_SIZE;
  }

  private walk(
    el: Element,
    matrixToRoot: Matrix2D,
    out: Map<FillRule, Polygon2D[]>,
    tolerance: number,
    inherited: StyleState,
  ): void {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag)) continue;

      const style = styleFor(child, inherited);
      if (!style.subtreeVisible) continue;

      // Matriz que mapea las coordenadas locales del hijo a la raíz,
      // combinando la del padre con el transform propio del hijo.
      const childMatrix = matrixToRoot.multiply(parseTransform(child.getAttribute("transform")));

      const d = shapeToPath(tag, readAttrs(child));
      if (d) {
        if (!isPaintable(style)) continue;
        const bucket = bucketFor(out, style.fillRule);
        for (const poly of flattenPathData(d, tolerance)) {
          bucket.push({
            points: poly.points.map((p) => {
              const t = childMatrix.apply(p);
              // SVG usa Y hacia abajo; se invierte para coordenadas estándar.
              return { x: t.x, y: -t.y };
            }),
            isClosed: poly.isClosed,
          });
        }
        continue;
      }

      if (CONTAINER_TAGS.has(tag)) {
        this.walk(child, childMatrix, out, tolerance, style);
      }
    }
  }
}

function bucketFor(out: Map<FillRule, Polygon2D[]>, fillRule: FillRule): Polygon2D[] {
  let bucket = out.get(fillRule);
  if (!bucket) {
    bucket = [];
    out.set(fillRule, bucket);
  }
  return bucket;
}

/** ¿El elemento pinta una región rellena con el estilo efectivo? */
function isPaintable(style: StyleState): boolean {
  return (
    style.subtreeVisible &&
    style.visibility !== "hidden" &&
    style.fill.trim().toLowerCase() !== "none" &&
    style.fillOpacity > 0
  );
}

/**
 * Combina los atributos de presentación y el `style` inline del elemento con
 * el estilo heredado. El estilo inline tiene prioridad sobre el atributo.
 */
function styleFor(el: Element, inherited: StyleState): StyleState {
  const inline = parseInlineStyle(el.getAttribute("style") ?? "");
  const own = (name: string): string | undefined => {
    const value = inline[name] ?? el.getAttribute(name) ?? undefined;
    return value === undefined || value.trim() === "" ? undefined : value;
  };

  const fill = own("fill")?.trim() ?? inherited.fill;
  const fillRule = parseFillRule(own("fill-rule")) ?? inherited.fillRule;
  const fillOpacity = parseOpacity(own("fill-opacity")) ?? inherited.fillOpacity;
  const ownOpacity = parseOpacity(own("opacity")) ?? 1;
  const display = (own("display") ?? "").trim().toLowerCase();
  const visibility = (own("visibility") ?? inherited.visibility).trim().toLowerCase();

  return {
    fill,
    fillRule,
    fillOpacity,
    visibility,
    subtreeVisible: inherited.subtreeVisible && ownOpacity > 0 && display !== "none",
  };
}

/** Parsea declaraciones CSS inline de forma tolerante (`prop: valor; ...`). */
function parseInlineStyle(style: string): Record<string, string> {
  const declarations: Record<string, string> = {};
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon === -1) continue;
    const name = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration
      .slice(colon + 1)
      .replace(/\s*!important\s*$/i, "")
      .trim();
    if (name) declarations[name] = value;
  }
  return declarations;
}

function parseFillRule(value: string | undefined): FillRule | undefined {
  switch (value?.trim().toLowerCase()) {
    case "evenodd":
    case "even-odd":
      return "evenodd";
    case "nonzero":
    case "non-zero":
      return "nonzero";
    default:
      return undefined;
  }
}

function parseOpacity(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.min(1, Math.max(0, parsed));
}

/** Lee el viewBox "minX minY width height" y devuelve la dimensión más larga. */
function parseViewBox(value: string | null): number | null {
  if (!value) return null;
  const parts = value
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 4 || parts.some((n) => Number.isNaN(n))) return null;
  return Math.max(parts[2], parts[3], 1);
}

function boundingBoxMaxDimension(polygons: readonly Polygon2D[]): number {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const poly of polygons) {
    for (const p of poly.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return 0;
  return Math.max(maxX - minX, maxY - minY);
}

function readAttrs(el: Element): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    attrs[attr.name] = attr.value;
  }
  return attrs;
}
