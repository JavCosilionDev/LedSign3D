// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { ViewerScene } from "./ViewerScene";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";

/** Malla mínima desplazada del origen para poder comprobar el centrado. */
const MESH: Mesh3D = {
  vertices: new Float32Array([10, 0, 0, 30, 0, 0, 10, 10, 5]),
  triangles: new Uint32Array([0, 1, 2]),
  volume: 1,
  triangleCount: 1,
};

const ASSEMBLY: Assembly = {
  contourId: "c1",
  base: { type: "base", contourId: "c1", mesh: MESH },
};

interface SceneInternals {
  scene: THREE.Scene | null;
  root: THREE.Group;
}

function prepare(): { viewer: ViewerScene; internals: SceneInternals } {
  const viewer = new ViewerScene();
  const internals = viewer as unknown as SceneInternals;
  // `setAssemblies` solo necesita la escena para colgar la cuadrícula; la
  // cámara y los controles pueden ser nulos en este test.
  internals.scene = new THREE.Scene();
  return { viewer, internals };
}

describe("ViewerScene", () => {
  const fit = computeAssemblyFit(ProjectSettings.create());

  it("centra el modelo sobre la cuadrícula al reencuadrar", () => {
    const { viewer, internals } = prepare();

    viewer.setAssemblies([ASSEMBLY], fit, "assembled", { refit: true });

    expect(internals.root.position.x).toBeCloseTo(-20, 6);
    expect(internals.root.position.z).toBeCloseTo(5, 6);
  });

  it("conserva el centrado al cambiar solo de vista", () => {
    const { viewer, internals } = prepare();
    viewer.setAssemblies([ASSEMBLY], fit, "assembled", { refit: true });
    const centered = internals.root.position.clone();

    viewer.setAssemblies([ASSEMBLY], fit, "exploded", { refit: false });

    expect(internals.root.position.x).toBeCloseTo(centered.x, 6);
    expect(internals.root.position.z).toBeCloseTo(centered.z, 6);
  });
});
