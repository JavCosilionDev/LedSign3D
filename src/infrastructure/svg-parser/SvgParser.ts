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
/** Tamaño de documento por defecto si no se puede estimar. */
const DEFAULT_DOC_SIZE = 100;
/** Límites de entrada para fallar rápido ante SVG adversariales. */
const MAX_SOURCE_LENGTH = 10 * 1024 * 1024;
const MAX_ELEMENTS = 10_000;
const MAX_VERTICES = 200_000;
const MAX_DEPTH = 64;

interface ParseBudget {
  elements: number;
  vertices: number;
}

/** Límites de entrada configurables (los tests usan valores pequeños). */
export interface SvgParserOptions {
  readonly maxSourceLength?: number;
  readonly maxElements?: number;
  readonly maxVertices?: number;
  readonly maxDepth?: number;
}

const DEFAULT_LIMITS: Required<SvgParserOptions> = {
  maxSourceLength: MAX_SOURCE_LENGTH,
  maxElements: MAX_ELEMENTS,
  maxVertices: MAX_VERTICES,
  maxDepth: MAX_DEPTH,
};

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
  private readonly limits: Required<SvgParserOptions>;

  constructor(options: SvgParserOptions = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...options };
  }

  parse(svgSource: string): Contour[] {
    if (svgSource.length > this.limits.maxSourceLength) {
      throw new Error(`El SVG supera el límite de ${formatBytes(this.limits.maxSourceLength)}`);
    }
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
      const rootMatrix = parseTransform(root.getAttribute("transform")).multiply(
        viewportMatrix(root, true),
      );
      const budget: ParseBudget = { elements: 0, vertices: 0 };
      this.walk(root, rootMatrix, polygonsByRule, tolerance, rootStyle, budget, 0);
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

  /**
   * Dimensión representativa del documento. Usa el viewBox o los atributos
   * width/height de la raíz; no recorre el árbol, así que la estimación y el
   * parseo no hacen doble barrido.
   */
  private documentSize(root: Element): number {
    const viewBox = parseViewBox(root.getAttribute("viewBox"));
    if (viewBox) return viewBox;
    const width = parseLength(root.getAttribute("width")) ?? 0;
    const height = parseLength(root.getAttribute("height")) ?? 0;
    const size = Math.max(width, height);
    return size > 0 ? size : DEFAULT_DOC_SIZE;
  }

  private walk(
    el: Element,
    matrixToRoot: Matrix2D,
    out: Map<FillRule, Polygon2D[]>,
    tolerance: number,
    inherited: StyleState,
    budget: ParseBudget,
    depth: number,
  ): void {
    if (depth > this.limits.maxDepth) {
      throw new Error(`El SVG supera la profundidad máxima de ${this.limits.maxDepth} niveles`);
    }
    for (const child of Array.from(el.children)) {
      budget.elements++;
      if (budget.elements > this.limits.maxElements) {
        throw new Error(`El SVG supera el límite de ${this.limits.maxElements} elementos`);
      }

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
          budget.vertices += poly.points.length;
          if (budget.vertices > this.limits.maxVertices) {
            throw new Error(`El SVG supera el límite de ${this.limits.maxVertices} vértices`);
          }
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
        const containerMatrix =
          tag === "svg" ? childMatrix.multiply(viewportMatrix(child, false)) : childMatrix;
        this.walk(child, containerMatrix, out, tolerance, style, budget, depth + 1);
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
  const rect = parseViewBoxRect(value);
  return rect ? Math.max(rect.width, rect.height, 1) : null;
}

interface ViewBoxRect {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

function parseViewBoxRect(value: string | null): ViewBoxRect | null {
  if (!value) return null;
  const parts = value
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [minX, minY, width, height] = parts;
  if (width <= 0 || height <= 0) return null;
  return { minX, minY, width, height };
}

/**
 * Matriz que mapea las coordenadas del viewBox al viewport del elemento.
 *
 * En la raíz se normaliza a las unidades del viewBox: el tamaño físico final
 * lo decide `svgMaxDimension`, así que un `width="800px"` no debe convertirse
 * en un letrero de 800 mm. Los `<svg>` anidados sí aplican su viewport real,
 * porque forma parte del sistema de coordenadas del documento.
 */
function viewportMatrix(svg: Element, isRoot: boolean): Matrix2D {
  const viewBox = parseViewBoxRect(svg.getAttribute("viewBox"));
  const x = isRoot ? 0 : (parseLength(svg.getAttribute("x")) ?? 0);
  const y = isRoot ? 0 : (parseLength(svg.getAttribute("y")) ?? 0);

  if (!viewBox) {
    return isRoot ? Matrix2D.identity() : Matrix2D.translate(x, y);
  }

  const width = isRoot
    ? viewBox.width
    : (positiveOrUndefined(parseLength(svg.getAttribute("width"))) ?? viewBox.width);
  const height = isRoot
    ? viewBox.height
    : (positiveOrUndefined(parseLength(svg.getAttribute("height"))) ?? viewBox.height);

  let scaleX = width / viewBox.width;
  let scaleY = height / viewBox.height;
  let offsetX = 0;
  let offsetY = 0;

  const { align, slice } = parsePreserveAspectRatio(svg.getAttribute("preserveAspectRatio"));
  if (align !== "none") {
    const scale = slice ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
    scaleX = scale;
    scaleY = scale;
    const [fx, fy] = alignFactors(align);
    offsetX = (width - viewBox.width * scale) * fx;
    offsetY = (height - viewBox.height * scale) * fy;
  }

  return Matrix2D.translate(x + offsetX, y + offsetY)
    .multiply(Matrix2D.scale(scaleX, scaleY))
    .multiply(Matrix2D.translate(-viewBox.minX, -viewBox.minY));
}

function parseLength(value: string | null): number | undefined {
  if (!value) return undefined;
  const match = /^[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?/.exec(value.trim());
  if (!match) return undefined;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${bytes} bytes`;
}

function positiveOrUndefined(value: number | undefined): number | undefined {
  return value !== undefined && value > 0 ? value : undefined;
}

function parsePreserveAspectRatio(value: string | null): { align: string; slice: boolean } {
  if (!value) return { align: "xMidYMid", slice: false };
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  const index = tokens[0]?.toLowerCase() === "defer" ? 1 : 0;
  const alignToken = tokens[index]?.toLowerCase();
  if (alignToken === "none") return { align: "none", slice: false };
  const align = /^x(min|mid|max)y(min|mid|max)$/.test(alignToken ?? "") ? alignToken! : "xMidYMid";
  const slice = tokens[index + 1]?.toLowerCase() === "slice";
  return { align, slice };
}

function alignFactors(align: string): [number, number] {
  const match = /^x(min|mid|max)y(min|mid|max)$/.exec(align);
  if (!match) return [0.5, 0.5];
  return [alignFactor(match[1]), alignFactor(match[2])];
}

function alignFactor(token: string): number {
  if (token === "min") return 0;
  if (token === "max") return 1;
  return 0.5;
}

function readAttrs(el: Element): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    attrs[attr.name] = attr.value;
  }
  return attrs;
}
