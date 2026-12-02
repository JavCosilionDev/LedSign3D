import { describe, it, expect } from "vitest";
import { assemblyPlacements, EXPLODE_GAP } from "./assemblyPlacement";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";

/** Malla mínima: el posicionamiento no debe depender de su bounding box. */
function mesh(): Mesh3D {
  return {
    vertices: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
    triangles: new Uint32Array([0, 1, 2]),
    volume: 1,
    triangleCount: 1,
  };
}

const assembly: Assembly = {
  contourId: "c1",
  base: { type: "base", contourId: "c1", mesh: mesh() },
  tapa: { type: "tapa", contourId: "c1", mesh: mesh() },
  panelDifusor: { type: "panel-difusor", contourId: "c1", mesh: mesh() },
};

describe("assemblyPlacements", () => {
  const fit = computeAssemblyFit(ProjectSettings.create());

  it("ensamblado: la tapa apoya en el suelo y el panel queda al ras", () => {
    const placements = assemblyPlacements(assembly, fit, "assembled");
    expect(placements).toHaveLength(3);

    expect(placements[0].zOffset).toBeCloseTo(0);
    expect(placements[1].zOffset).toBeCloseTo(fit.z.tapaBottom, 6);
    expect(placements[2].zOffset).toBeCloseTo(fit.z.panelBottom, 6);
  });

  it("explosionado: separa las piezas sin perder el orden", () => {
    const placements = assemblyPlacements(assembly, fit, "exploded");
    expect(placements).toHaveLength(3);

    const [base, tapa, panel] = placements;
    expect(base.zOffset).toBeCloseTo(0);
    expect(tapa.zOffset).toBeCloseTo(
      fit.z.baseFloorTop + Math.max(fit.base.outerWallHeight, fit.base.guideHeight) + EXPLODE_GAP,
      6,
    );
    expect(panel.zOffset).toBeCloseTo(tapa.zOffset + fit.tapa.wallHeight + EXPLODE_GAP, 6);
    expect(tapa.zOffset).toBeGreaterThan(base.zOffset);
    expect(panel.zOffset).toBeGreaterThan(tapa.zOffset);
  });

  it("ignora piezas sin malla", () => {
    const withoutMesh: Assembly = { contourId: "c1", base: { type: "base", contourId: "c1" } };
    expect(assemblyPlacements(withoutMesh, fit)).toEqual([]);
  });
});
