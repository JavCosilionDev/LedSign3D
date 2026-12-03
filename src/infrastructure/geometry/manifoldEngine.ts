import manifoldFactory, {
  type ManifoldToplevel,
  type SimplePolygon,
  type Mesh as ManifoldMesh,
  type Manifold as ManifoldType,
} from "manifold-3d";
// URL del binario WASM resuelta por Vite como asset (funciona en dev y build).
// Sin esto, en desarrollo el worker falla al resolver "manifold.wasm" dentro
// del bundle optimizado (optimizeDeps) y recibe HTML en lugar del binario.
// En Node (tests) la resolución por defecto de manifold-3d ya es correcta,
// por lo que solo se usa esta URL en el navegador/worker.
import wasmUrl from "manifold-3d/manifold.wasm?url";
import type { IGeometryEngine, Mesh3D, FillRule } from "../../domain/ports/IGeometryEngine";
import type { OffsetShapeInput } from "../../domain/ports/IOffsetService";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";
import { validateMeshBasics } from "../../domain/value-objects/MeshValidation";

const IS_NODE = typeof process !== "undefined" && Boolean(process.versions?.node);

/**
 * Implementación de IGeometryEngine con manifold-3d (WASM).
 *
 * El WASM se inicializa una sola vez (módulo cargado vía `await init()`).
 * Esta clase es agnóstica del renderizador: devuelve Mesh3D con arrays
 * neutrales (Float32Array/Uint32Array) consumibles por Three.js, STL, etc.
 */
export class ManifoldEngine implements IGeometryEngine {
  private static initPromise: Promise<ManifoldToplevel> | null = null;

  /**
   * Inicializa el WASM de Manifold (idempotente).
   *
   * La promesa se cachea para que dos generaciones concurrentes no inicialicen
   * el módulo dos veces. Si la inicialización falla, se limpia para permitir
   * un reintento en la siguiente generación.
   */
  static init(): Promise<ManifoldToplevel> {
    if (!ManifoldEngine.initPromise) {
      ManifoldEngine.initPromise = createToplevel().catch((err: unknown) => {
        ManifoldEngine.initPromise = null;
        throw err;
      });
    }
    return ManifoldEngine.initPromise;
  }

  async extrudeLoops(
    loops: readonly Polygon2D[],
    height: number,
    fillRule: FillRule = "EvenOdd",
  ): Promise<Mesh3D> {
    if (height <= 0) {
      throw new Error("La altura de extrusión debe ser mayor que 0");
    }
    const simple: SimplePolygon[] = [];
    for (const loop of loops) addPolygon(simple, loop);
    if (simple.length === 0) {
      throw new Error("No hay contornos para extruir");
    }

    const m = await ManifoldEngine.init();
    const crossSection = m.CrossSection.ofPolygons(simple, fillRule);
    try {
      return this.finalize(m.Manifold.extrude(crossSection, height));
    } finally {
      crossSection.delete();
    }
  }

  async extrude(
    shape: OffsetShapeInput,
    height: number,
    fillRule: FillRule = "EvenOdd",
  ): Promise<Mesh3D> {
    return this.extrudeLoops([shape.outer, ...shape.holes], height, fillRule);
  }

  async union(a: Mesh3D, b: Mesh3D): Promise<Mesh3D> {
    return this.boolean(a, b, (ma, mb) => ma.add(mb));
  }

  async difference(a: Mesh3D, b: Mesh3D): Promise<Mesh3D> {
    return this.boolean(a, b, (ma, mb) => ma.subtract(mb));
  }

  private async boolean(
    a: Mesh3D,
    b: Mesh3D,
    operation: (ma: ManifoldType, mb: ManifoldType) => ManifoldType,
  ): Promise<Mesh3D> {
    const m = await ManifoldEngine.init();
    const ma = this.meshToManifold(m, a);
    let mb: ManifoldType | null = null;
    try {
      mb = this.meshToManifold(m, b);
      return this.finalize(operation(ma, mb));
    } finally {
      ma.delete();
      mb?.delete();
    }
  }

  private meshToManifold(m: ManifoldToplevel, mesh3d: Mesh3D): ManifoldType {
    const mesh = new m.Mesh({
      numProp: 3,
      vertProperties: mesh3d.vertices,
      triVerts: mesh3d.triangles,
    });
    return m.Manifold.ofMesh(mesh as ManifoldMesh);
  }

  /** Extrae posiciones/índices/volumen de un sólido y libera su memoria WASM. */
  private finalize(solid: ManifoldType): Mesh3D {
    try {
      const status = solid.status();
      if (status !== "NoError") {
        throw new Error(`El motor de geometría falló: ${status}`);
      }
      if (solid.isEmpty()) {
        throw new Error("El motor de geometría produjo un sólido vacío");
      }

      const mesh = solid.getMesh();
      const numProp = mesh.numProp;
      const positions = new Float32Array(mesh.numVert * 3);
      for (let v = 0; v < mesh.numVert; v++) {
        positions[v * 3] = mesh.vertProperties[v * numProp];
        positions[v * 3 + 1] = mesh.vertProperties[v * numProp + 1];
        positions[v * 3 + 2] = mesh.vertProperties[v * numProp + 2];
      }
      const result: Mesh3D = {
        vertices: positions,
        triangles: mesh.triVerts.slice(),
        volume: solid.volume(),
        triangleCount: mesh.numTri,
      };

      const validation = validateMeshBasics(result);
      if (!validation.valid) {
        throw new Error(
          `El motor de geometría produjo una malla inválida: ${validation.issues.join("; ")}`,
        );
      }
      return result;
    } finally {
      solid.delete();
    }
  }
}

function addPolygon(out: SimplePolygon[], polygon: Polygon2D): void {
  const sp: SimplePolygon = polygon.points.map((p) => [p.x, p.y]);
  if (sp.length >= 3) out.push(sp);
}

async function createToplevel(): Promise<ManifoldToplevel> {
  const m = IS_NODE
    ? await manifoldFactory()
    : await manifoldFactory({ locateFile: () => wasmUrl });
  m.setup();
  return m;
}
