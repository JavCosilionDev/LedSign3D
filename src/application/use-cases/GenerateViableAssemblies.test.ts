import { describe, it, expect } from "vitest";
import { GenerateViableAssemblies } from "./GenerateViableAssemblies";
import type { IGeometryGateway } from "../ports/IGeometryGateway";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";
import type { PartType } from "../../domain/entities/Part";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { ValidationError } from "../../domain/value-objects/ValidationError";

function tetrahedron(): Mesh3D {
  return {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
    volume: 1 / 6,
    triangleCount: 4,
  };
}

function openTetrahedron(): Mesh3D {
  const mesh = tetrahedron();
  return { ...mesh, triangles: mesh.triangles.slice(0, 9), triangleCount: 3 };
}

function part(type: PartType, mesh: Mesh3D) {
  return { type, contourId: "c1", mesh };
}

function assembly(viable: boolean): Assembly {
  return {
    contourId: "c1",
    base: part("base", viable ? tetrahedron() : openTetrahedron()),
    tapa: part("tapa", tetrahedron()),
    panelDifusor: part("panel-difusor", tetrahedron()),
  };
}

function contour(size = 10): Contour {
  return {
    id: "c1",
    name: "forma-1",
    outer: {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: size, y: 0 },
        { x: size, y: size },
        { x: 0, y: size },
      ],
    },
    holes: [],
    boundingBox: { minX: 0, minY: 0, maxX: size, maxY: size },
  };
}

function tinyContour(): Contour {
  return {
    id: "tiny",
    name: "tiny",
    outer: {
      isClosed: true,
      points: [
        { x: 0, y: 0 },
        { x: 0.6, y: 0 },
        { x: 0.6, y: 1000 },
        { x: 0, y: 1000 },
      ],
    },
    holes: [],
    boundingBox: { minX: 0, minY: 0, maxX: 0.6, maxY: 1000 },
  };
}

function effectiveSize(contours: readonly Contour[]): number {
  return Math.max(
    ...contours.map((c) =>
      Math.max(c.boundingBox.maxX - c.boundingBox.minX, c.boundingBox.maxY - c.boundingBox.minY),
    ),
  );
}

class ScriptedGateway implements IGeometryGateway {
  readonly calls: { requested: number; effective: number }[] = [];

  constructor(private readonly viableAt: (effective: number) => boolean) {}

  async generateAssemblies(
    contours: readonly Contour[],
    settings: ProjectSettings,
  ): Promise<Assembly[]> {
    const effective = effectiveSize(contours);
    this.calls.push({ requested: settings.get("svgMaxDimension"), effective });
    return contours.map(() => assembly(this.viableAt(effective)));
  }
}

describe("GenerateViableAssemblies", () => {
  it("no ajusta el tamaño si el primer intento ya es viable", async () => {
    const gateway = new ScriptedGateway(() => true);
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([contour()], ProjectSettings.create());

    expect(result.autoAdjusted).toBe(false);
    expect(result.settings.get("svgMaxDimension")).toBe(100);
    expect(gateway.calls).toEqual([{ requested: 100, effective: 100 }]);
  });

  it("sube al siguiente tamaño candidato hasta lograr piezas cerradas", async () => {
    const gateway = new ScriptedGateway((effective) => effective >= 125);
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([contour()], ProjectSettings.create());

    expect(result.autoAdjusted).toBe(true);
    expect(result.settings.get("svgMaxDimension")).toBe(125);
    expect(gateway.calls).toEqual([
      { requested: 100, effective: 100 },
      { requested: 125, effective: 125 },
    ]);
  });

  it("encoge un SVG grande hasta el tamaño pedido", async () => {
    const gateway = new ScriptedGateway(() => true);
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([contour(200)], ProjectSettings.create());

    expect(result.autoAdjusted).toBe(false);
    expect(result.settings.get("svgMaxDimension")).toBe(100);
    expect(gateway.calls).toEqual([{ requested: 100, effective: 100 }]);
  });

  it("descarta las formas demasiado estrechas y las cuenta", async () => {
    const gateway = new ScriptedGateway(() => true);
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([contour(100), tinyContour()], ProjectSettings.create());

    expect(result.skippedContours).toBe(1);
    expect(gateway.calls).toEqual([{ requested: 100, effective: 100 }]);
    expect(result.assemblies).toHaveLength(1);
  });

  it("lanza un error claro si todas las formas son demasiado estrechas", async () => {
    const gateway = new ScriptedGateway(() => true);
    const useCase = new GenerateViableAssemblies({ gateway });

    await expect(useCase.execute([tinyContour()], ProjectSettings.create())).rejects.toThrow(
      /demasiado estrechas/,
    );
    expect(gateway.calls).toHaveLength(0);
  });

  it("reintenta con el siguiente tamaño si la generación falla por geometría", async () => {
    let calls = 0;
    const gateway: IGeometryGateway = {
      async generateAssemblies(contours) {
        calls++;
        if (calls === 1) throw new Error("El contorno colapsa con el offset aplicado");
        return contours.map(() => assembly(true));
      },
    };
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([contour()], ProjectSettings.create());

    expect(result.autoAdjusted).toBe(true);
    expect(result.settings.get("svgMaxDimension")).toBe(125);
    expect(calls).toBe(2);
  });

  it("no reintenta ante un error de validación de parámetros", async () => {
    let calls = 0;
    const gateway: IGeometryGateway = {
      async generateAssemblies() {
        calls++;
        throw new ValidationError("La altura del borde no es válida");
      },
    };
    const useCase = new GenerateViableAssemblies({ gateway });

    await expect(useCase.execute([contour()], ProjectSettings.create())).rejects.toThrow(
      /altura del borde/i,
    );
    expect(calls).toBe(1);
  });

  it("no reintenta si el gateway no devuelve ensamblajes", async () => {
    let calls = 0;
    const gateway: IGeometryGateway = {
      async generateAssemblies() {
        calls++;
        return [];
      },
    };
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([contour()], ProjectSettings.create());

    expect(result.assemblies).toEqual([]);
    expect(calls).toBe(1);
  });

  it("lanza un error claro si ningún tamaño consigue piezas cerradas", async () => {
    const gateway = new ScriptedGateway(() => false);
    const useCase = new GenerateViableAssemblies({ gateway });

    await expect(useCase.execute([contour()], ProjectSettings.create())).rejects.toThrow(
      /No se pudo generar un letrero viable/,
    );
  });

  it("devuelve vacío sin llamar al gateway cuando no hay contornos", async () => {
    const gateway = new ScriptedGateway(() => true);
    const useCase = new GenerateViableAssemblies({ gateway });

    const result = await useCase.execute([], ProjectSettings.create());

    expect(result.assemblies).toEqual([]);
    expect(result.autoAdjusted).toBe(false);
    expect(gateway.calls).toHaveLength(0);
  });

  it("se detiene si la generación fue reemplazada por otra más reciente", async () => {
    let cancelled = false;
    let calls = 0;
    const gateway: IGeometryGateway = {
      async generateAssemblies(contours) {
        calls++;
        cancelled = true;
        return contours.map(() => assembly(false));
      },
    };
    const useCase = new GenerateViableAssemblies({ gateway });

    await expect(
      useCase.execute([contour()], ProjectSettings.create(), {
        isCancelled: () => cancelled,
      }),
    ).rejects.toThrow(/reemplazada/);
    expect(calls).toBe(1);
  });
});
