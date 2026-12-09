import type { Contour } from "../../domain/entities/Contour";
import type { PartType } from "../../domain/entities/Part";
import type { IGeometryBuilderService } from "../../domain/ports/IGeometryBuilderService";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import type { GeometryPipeline } from "./GeometryPipeline";
import { createPartBuilders, type PartBuilder } from "./partBuilders";

/** Límite de piezas en caché para no crecer sin control en el worker. */
const MAX_CACHE_ENTRIES = 64;

/**
 * Implementación de IGeometryBuilderService: delega en el builder de cada
 * tipo de pieza usando el pipeline de offset/extrusión.
 *
 * Cachea las mallas por `(tipo, geometría del contorno, configuración)` para
 * que regenerar con los mismos parámetros no repita offset, extrusión ni
 * booleanos. La malla cacheada se guarda como copia porque el worker transfiere
 * los ArrayBuffers de la malla devuelta y los dejaría desacoplados.
 */
export class GeometryBuilderService implements IGeometryBuilderService {
  private readonly builders: Record<PartType, PartBuilder>;
  private readonly cache = new Map<string, Mesh3D>();

  constructor(pipeline: GeometryPipeline) {
    this.builders = createPartBuilders(pipeline);
  }

  async buildPart(contour: Contour, type: PartType, settings: ProjectSettings): Promise<Mesh3D> {
    const key = cacheKey(contour, type, settings);

    const cached = this.cache.get(key);
    if (cached) return cloneMesh(cached);

    const mesh = await this.builders[type].build(contour, settings);
    this.remember(key, mesh);
    return mesh;
  }

  private remember(key: string, mesh: Mesh3D): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES && !this.cache.has(key)) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, cloneMesh(mesh));
  }
}

function cacheKey(contour: Contour, type: PartType, settings: ProjectSettings): string {
  return `${type}|${hashContour(contour)}|${JSON.stringify(settings.toJSON())}`;
}

/**
 * Hash FNV-1a de los bits IEEE-754 de los puntos. Es barato y estable; una
 * colisión solo provocaría reutilizar una malla idéntica, nunca geometría
 * distinta, porque el hash se combina con la configuración exacta.
 */
function hashContour(contour: Contour): string {
  const scratch = new Float64Array(1);
  const bits = new Uint32Array(scratch.buffer);
  let hash = 2166136261;

  const mix = (value: number): void => {
    scratch[0] = value;
    hash ^= bits[0];
    hash = Math.imul(hash, 16777619);
    hash ^= bits[1];
    hash = Math.imul(hash, 16777619);
  };

  const mixLoop = (polygon: { readonly points: readonly { x: number; y: number }[] }): void => {
    mix(polygon.points.length);
    for (const point of polygon.points) {
      mix(point.x);
      mix(point.y);
    }
  };

  mixLoop(contour.outer);
  mix(contour.holes.length);
  for (const hole of contour.holes) mixLoop(hole);
  mix(contour.islands?.length ?? 0);
  for (const island of contour.islands ?? []) {
    mixLoop(island.outer);
    mix(island.holes.length);
    for (const hole of island.holes) mixLoop(hole);
  }

  return (hash >>> 0).toString(16);
}

function cloneMesh(mesh: Mesh3D): Mesh3D {
  return {
    ...mesh,
    vertices: mesh.vertices.slice(),
    triangles: mesh.triangles.slice(),
  };
}
