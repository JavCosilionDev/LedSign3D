import type { Point2D } from "../../domain/value-objects/Point2D";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";
import { sampleCubicBezier, sampleQuadraticBezier, sampleArc } from "../geometry/curveSampler";

/**
 * Parser del atributo `d` de SVG a polilíneas cerradas (contornos).
 * Soporta M/L/H/V/C/S/Q/T/A/Z (absolutos y relativos) con repetición
 * implícita de argumentos, flags de arco compactas y tolerancia de muestreo.
 */

export interface PathLimits {
  readonly maxCommands?: number;
  readonly maxVertices?: number;
}

const DEFAULT_MAX_COMMANDS = 100_000;
const DEFAULT_MAX_VERTICES = 200_000;

export function flattenPathData(d: string, tolerance = 0.1, limits: PathLimits = {}): Polygon2D[] {
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new Error("La tolerancia de muestreo debe ser mayor que 0");
  }

  const maxCommands = limits.maxCommands ?? DEFAULT_MAX_COMMANDS;
  const maxVertices = limits.maxVertices ?? DEFAULT_MAX_VERTICES;
  const scanner = new PathScanner(d, maxCommands);
  const polygons: Polygon2D[] = [];

  let vertexCount = 0;
  const addVertices = (count: number): void => {
    vertexCount += count;
    if (vertexCount > maxVertices) {
      throw new Error(`El path supera el límite de ${maxVertices} vértices`);
    }
  };

  let currentPoly: Point2D[] | null = null;
  let current: Point2D = { x: 0, y: 0 };
  let subpathStart: Point2D = { x: 0, y: 0 };
  let lastCmd = "";
  let lastCtrl: Point2D | null = null;

  const target = (p: Point2D, rel: boolean): Point2D =>
    rel ? { x: p.x + current.x, y: p.y + current.y } : p;

  const reflect = (p: Point2D, m: Point2D): Point2D => ({
    x: 2 * m.x - p.x,
    y: 2 * m.y - p.y,
  });

  const closePolygon = (): void => {
    if (!currentPoly) return;
    if (currentPoly.length > 0) {
      const first = currentPoly[0];
      const last = currentPoly[currentPoly.length - 1];
      if (first.x !== last.x || first.y !== last.y) {
        currentPoly.push(first);
        addVertices(1);
      }
    }
    polygons.push({ points: currentPoly, isClosed: true });
    currentPoly = null;
  };

  const pushPoint = (p: Point2D): void => {
    if (currentPoly) {
      currentPoly.push(p);
      addVertices(1);
    }
    current = p;
  };

  const readPair = (rel: boolean): Point2D =>
    target({ x: scanner.readNumber(), y: scanner.readNumber() }, rel);

  const emitCubic = (c1: Point2D, c2: Point2D, c3: Point2D): void => {
    const pts = sampleCubicBezier(current, c1, c2, c3, tolerance);
    if (currentPoly) {
      currentPoly.push(...pts.slice(1));
      addVertices(pts.length - 1);
    }
    current = c3;
    lastCtrl = c2;
  };

  const emitQuadratic = (c1: Point2D, c2: Point2D): void => {
    const pts = sampleQuadraticBezier(current, c1, c2, tolerance);
    if (currentPoly) {
      currentPoly.push(...pts.slice(1));
      addVertices(pts.length - 1);
    }
    current = c2;
    lastCtrl = c1;
  };

  while (!scanner.atEnd()) {
    const command = scanner.readCommand();
    const cmd = command.toUpperCase();
    const rel = command !== cmd;

    switch (cmd) {
      case "Z": {
        if (currentPoly) closePolygon();
        current = subpathStart;
        lastCmd = "Z";
        lastCtrl = null;
        break;
      }
      case "M": {
        closePolygon();
        const p0 = readPair(rel);
        currentPoly = [{ x: p0.x, y: p0.y }];
        addVertices(1);
        subpathStart = { x: p0.x, y: p0.y };
        current = { x: p0.x, y: p0.y };
        lastCtrl = null;
        let hasImplicitLine = false;
        while (scanner.hasNumber()) {
          pushPoint(readPair(rel));
          hasImplicitLine = true;
        }
        lastCmd = hasImplicitLine ? "L" : "M";
        break;
      }
      case "L": {
        while (scanner.hasNumber()) pushPoint(readPair(rel));
        lastCmd = "L";
        lastCtrl = null;
        break;
      }
      case "H": {
        while (scanner.hasNumber()) {
          pushPoint({ x: scanner.readNumber() + (rel ? current.x : 0), y: current.y });
        }
        lastCmd = "H";
        lastCtrl = null;
        break;
      }
      case "V": {
        while (scanner.hasNumber()) {
          pushPoint({ x: current.x, y: scanner.readNumber() + (rel ? current.y : 0) });
        }
        lastCmd = "V";
        lastCtrl = null;
        break;
      }
      case "C": {
        while (scanner.hasNumber()) {
          const c1 = readPair(rel);
          const c2 = readPair(rel);
          const c3 = readPair(rel);
          emitCubic(c1, c2, c3);
        }
        lastCmd = "C";
        break;
      }
      case "S": {
        while (scanner.hasNumber()) {
          const c1 =
            (lastCmd === "C" || lastCmd === "S") && lastCtrl ? reflect(lastCtrl, current) : current;
          const c2 = readPair(rel);
          const c3 = readPair(rel);
          emitCubic(c1, c2, c3);
        }
        lastCmd = "S";
        break;
      }
      case "Q": {
        while (scanner.hasNumber()) {
          const c1 = readPair(rel);
          const c2 = readPair(rel);
          emitQuadratic(c1, c2);
        }
        lastCmd = "Q";
        break;
      }
      case "T": {
        while (scanner.hasNumber()) {
          const c1 =
            (lastCmd === "Q" || lastCmd === "T") && lastCtrl ? reflect(lastCtrl, current) : current;
          const c2 = readPair(rel);
          emitQuadratic(c1, c2);
        }
        lastCmd = "T";
        break;
      }
      case "A": {
        while (scanner.hasNumber()) {
          const rx = scanner.readNumber();
          const ry = scanner.readNumber();
          const rot = scanner.readNumber();
          const large = scanner.readFlag();
          const sweep = scanner.readFlag();
          const end = readPair(rel);
          const pts = sampleArc(current, end, rx, ry, rot, large, sweep, tolerance);
          if (currentPoly) {
            currentPoly.push(...pts.slice(1));
            addVertices(pts.length - 1);
          }
          current = end;
        }
        lastCmd = "A";
        lastCtrl = null;
        break;
      }
      default:
        throw new Error(`Comando de path no soportado: ${command}`);
    }
  }

  closePolygon();
  return polygons;
}

/**
 * Escáner del atributo `d`. A diferencia de un tokenizador genérico, sabe
 * leer los flags de arco como caracteres sueltos (`0`/`1`), de modo que
 * `A 5 5 0 0110 10` se interpreta como large=0, sweep=1, x=10, y=10.
 */
class PathScanner {
  private readonly numberPattern = /[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?/y;
  private pos = 0;
  private commandCount = 0;

  constructor(
    private readonly data: string,
    private readonly maxCommands: number,
  ) {}

  atEnd(): boolean {
    this.skipSeparators();
    return this.pos >= this.data.length;
  }

  hasNumber(): boolean {
    this.skipSeparators();
    const ch = this.data[this.pos];
    return ch !== undefined && /[0-9.+-]/.test(ch);
  }

  readCommand(): string {
    this.skipSeparators();
    const ch = this.data[this.pos];
    if (ch === undefined || !/[a-zA-Z]/.test(ch)) {
      throw new Error("Se esperaba un comando de path");
    }
    this.commandCount++;
    if (this.commandCount > this.maxCommands) {
      throw new Error(`El path supera el límite de ${this.maxCommands} comandos`);
    }
    this.pos++;
    return ch;
  }

  readNumber(): number {
    this.skipSeparators();
    this.numberPattern.lastIndex = this.pos;
    const match = this.numberPattern.exec(this.data);
    if (!match) {
      throw new Error("Faltan argumentos numéricos en el atributo d");
    }
    this.pos = this.numberPattern.lastIndex;
    return Number(match[0]);
  }

  readFlag(): boolean {
    this.skipSeparators();
    const ch = this.data[this.pos];
    if (ch !== "0" && ch !== "1") {
      throw new Error("Se esperaba un flag de arco (0 o 1) en el atributo d");
    }
    this.pos++;
    return ch === "1";
  }

  private skipSeparators(): void {
    while (this.pos < this.data.length) {
      const ch = this.data[this.pos];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") {
        this.pos++;
      } else {
        break;
      }
    }
  }
}
