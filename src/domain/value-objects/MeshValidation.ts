import type { Mesh3D } from "../ports/IGeometryEngine";

/** Resultado de validar una malla: válida solo si no hay ningún problema. */
export interface MeshValidation {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

const VERTEX_COMPONENTS = 3;
const TRIANGLE_VERTICES = 3;
/** Área al cuadrado mínima para considerar un triángulo no degenerado. */
const MIN_AREA_SQUARED = 1e-12;

/**
 * Comprobaciones baratas de integridad: estructura, vértices finitos, índices
 * en rango y volumen positivo. No recorre la topología de aristas.
 */
export function validateMeshBasics(mesh: Mesh3D): MeshValidation {
  const issues: string[] = [];

  if (mesh.triangleCount <= 0 || mesh.triangles.length === 0) {
    issues.push("la malla está vacía");
  }
  if (mesh.triangles.length !== mesh.triangleCount * TRIANGLE_VERTICES) {
    issues.push(
      `la cuenta de índices (${mesh.triangles.length}) no coincide con ${mesh.triangleCount} triángulos`,
    );
  }
  if (!Number.isFinite(mesh.volume) || mesh.volume <= 0) {
    issues.push(`volumen no positivo (${mesh.volume})`);
  }

  const vertexCount = mesh.vertices.length / VERTEX_COMPONENTS;
  if (mesh.vertices.length === 0 || mesh.vertices.length % VERTEX_COMPONENTS !== 0) {
    issues.push("posiciones de vértice inválidas");
  } else if (!allFinite(mesh.vertices)) {
    issues.push("hay vértices no finitos");
  }

  if (vertexCount > 0 && hasOutOfRangeIndex(mesh.triangles, vertexCount)) {
    issues.push("hay índices de triángulo fuera de rango");
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Validación completa de un sólido: integridad básica más topología cerrada.
 * Cada arista debe pertenecer exactamente a dos triángulos y no puede haber
 * triángulos degenerados.
 */
export function validateMesh(mesh: Mesh3D): MeshValidation {
  const basics = validateMeshBasics(mesh);
  if (!basics.valid) return basics;

  const issues = [...basics.issues];
  collectTopologyIssues(mesh, issues);
  return { valid: issues.length === 0, issues };
}

/** `true` si la malla es un sólido cerrado y exportable. */
export function isWatertight(mesh: Mesh3D): boolean {
  return validateMesh(mesh).valid;
}

/** Lanza un error con el nombre de la pieza si la malla no es exportable. */
export function assertWatertight(mesh: Mesh3D, label: string): void {
  const { valid, issues } = validateMesh(mesh);
  if (!valid) {
    throw new Error(`La pieza ${label} no es una malla cerrada válida: ${issues.join("; ")}`);
  }
}

function allFinite(values: Float32Array): boolean {
  for (const value of values) {
    if (!Number.isFinite(value)) return false;
  }
  return true;
}

function hasOutOfRangeIndex(triangles: Uint32Array, vertexCount: number): boolean {
  for (const index of triangles) {
    if (index >= vertexCount) return true;
  }
  return false;
}

function collectTopologyIssues(mesh: Mesh3D, issues: string[]): void {
  const edges = new Map<string, number>();
  let degenerate = 0;

  for (let t = 0; t < mesh.triangleCount; t++) {
    const i0 = mesh.triangles[t * TRIANGLE_VERTICES];
    const i1 = mesh.triangles[t * TRIANGLE_VERTICES + 1];
    const i2 = mesh.triangles[t * TRIANGLE_VERTICES + 2];

    if (i0 === i1 || i1 === i2 || i0 === i2) {
      degenerate++;
      continue;
    }
    if (triangleAreaSquared(mesh.vertices, i0, i1, i2) <= MIN_AREA_SQUARED) {
      degenerate++;
      continue;
    }

    addEdge(edges, i0, i1);
    addEdge(edges, i1, i2);
    addEdge(edges, i2, i0);
  }

  if (degenerate > 0) {
    issues.push(`${degenerate} triángulo(s) degenerado(s)`);
  }

  let badEdges = 0;
  for (const count of edges.values()) {
    if (count !== 2) badEdges++;
  }
  if (badEdges > 0) {
    issues.push(`${badEdges} arista(s) no compartida(s) por exactamente 2 triángulos`);
  }
}

function addEdge(edges: Map<string, number>, a: number, b: number): void {
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  edges.set(key, (edges.get(key) ?? 0) + 1);
}

function triangleAreaSquared(vertices: Float32Array, a: number, b: number, c: number): number {
  const ax = vertices[a * 3];
  const ay = vertices[a * 3 + 1];
  const az = vertices[a * 3 + 2];
  const ux = vertices[b * 3] - ax;
  const uy = vertices[b * 3 + 1] - ay;
  const uz = vertices[b * 3 + 2] - az;
  const vx = vertices[c * 3] - ax;
  const vy = vertices[c * 3 + 1] - ay;
  const vz = vertices[c * 3 + 2] - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return nx * nx + ny * ny + nz * nz;
}
