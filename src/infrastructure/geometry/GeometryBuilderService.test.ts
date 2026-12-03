import { describe, expect, it } from "vitest";
import { GeometryBuilderService } from "./GeometryBuilderService";
import { GeometryPipeline } from "./GeometryPipeline";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import type { Contour } from "../../domain/entities/Contour";
import type { IOffsetService, OffsetShapeInput } from "../../domain/ports/IOffsetService";
import type { IGeometryEngine, Mesh3D } from "../../domain/ports/IGeometryEngine";
import type { Polygon2D } from "../../domain/value-objects/Polygon2D";

const SQUARE: Polygon2D = {
  isClosed: true,
  points: [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ],
};

const CONTOUR: Contour = {
  id: "c1",
  name: "forma-1",
  outer: SQUARE,
  holes: [],
  boundingBox: { minX: 0, minY: 0, maxX: 20, maxY: 20 },
};

function mesh(size: number): Mesh3D {
  return {
    vertices: new Float32Array([0, 0, 0, size, 0, 0, 0, size, 0]),
    triangles: new Uint32Array([0, 1, 2]),
    volume: 1,
    triangleCount: 1,
  };
}

class FakeOffset implements IOffsetService {
  calls = 0;
  offsetShape(shape: OffsetShapeInput): { outer: Polygon2D; holes: readonly Polygon2D[] } {
    this.calls++;
    return { outer: shape.outer, holes: shape.holes };
  }
}

class FakeEngine implements IGeometryEngine {
  extrudes = 0;

  async extrudeLoops(loops: readonly Polygon2D[], height: number): Promise<Mesh3D> {
    this.extrudes++;
    return mesh(loops.length + height);
  }
  extrude(shape: OffsetShapeInput, height: number): Promise<Mesh3D> {
    return this.extrudeLoops([shape.outer, ...shape.holes], height);
  }
  async union(a: Mesh3D): Promise<Mesh3D> {
    return a;
  }
  async difference(a: Mesh3D): Promise<Mesh3D> {
    return a;
  }
}

function setup(): {
  service: GeometryBuilderService;
  engine: FakeEngine;
} {
  const engine = new FakeEngine();
  const pipeline = new GeometryPipeline(new FakeOffset(), engine);
  return { service: new GeometryBuilderService(pipeline), engine };
}

describe("GeometryBuilderService (caché por pieza)", () => {
  const settings = ProjectSettings.create();

  it("reutiliza una pieza idéntica sin volver a calcularla", async () => {
    const { service, engine } = setup();

    const first = await service.buildPart(CONTOUR, "base", settings);
    const computed = engine.extrudes;
    const second = await service.buildPart(CONTOUR, "base", settings);

    expect(engine.extrudes).toBe(computed);
    expect(second).not.toBe(first);
    expect(Array.from(second.vertices)).toEqual(Array.from(first.vertices));
  });

  it("calcula de nuevo si cambia un parámetro", async () => {
    const { service, engine } = setup();

    await service.buildPart(CONTOUR, "base", settings);
    const computed = engine.extrudes;
    await service.buildPart(CONTOUR, "base", settings.set("holgura", 1));

    expect(engine.extrudes).toBeGreaterThan(computed);
  });

  it("calcula de nuevo si cambia el contorno", async () => {
    const { service, engine } = setup();

    await service.buildPart(CONTOUR, "base", settings);
    const computed = engine.extrudes;
    const moved: Contour = {
      ...CONTOUR,
      outer: { ...SQUARE, points: SQUARE.points.map((p) => ({ x: p.x + 1, y: p.y })) },
      boundingBox: { minX: 1, minY: 0, maxX: 21, maxY: 20 },
    };
    await service.buildPart(moved, "base", settings);

    expect(engine.extrudes).toBeGreaterThan(computed);
  });

  it("no comparte caché entre tipos de pieza", async () => {
    const { service, engine } = setup();

    await service.buildPart(CONTOUR, "base", settings);
    const computed = engine.extrudes;
    await service.buildPart(CONTOUR, "panel-difusor", settings);

    expect(engine.extrudes).toBeGreaterThan(computed);
  });
});
