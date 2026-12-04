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

interface PartViewInternals {
  readonly type: string;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;
  readonly edges: THREE.LineSegments;
}

interface SceneInternals {
  scene: THREE.Scene | null;
  root: THREE.Group;
  partViews: PartViewInternals[];
}

interface ShadowInternals {
  keyLight: THREE.DirectionalLight | null;
  hasModelBounds: boolean;
  readonly modelBounds: THREE.Box3;
  updateShadowCamera(): void;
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

  it("muestra y oculta las aristas sin borrar la geometría", () => {
    const { viewer, internals } = prepare();
    viewer.setAssemblies([ASSEMBLY], fit);

    expect(internals.partViews).toHaveLength(1);
    expect(internals.partViews[0].edges.visible).toBe(true);

    viewer.setEdgesVisible(false);
    expect(internals.partViews[0].edges.visible).toBe(false);

    viewer.setEdgesVisible(true);
    expect(internals.partViews[0].edges.visible).toBe(true);
  });

  it("filtra por tipo de pieza", () => {
    const { viewer, internals } = prepare();
    viewer.setAssemblies([ASSEMBLY], fit);

    viewer.setPartFilter("tapa");
    expect(internals.partViews[0].mesh.visible).toBe(false);

    viewer.setPartFilter("base");
    expect(internals.partViews[0].mesh.visible).toBe(true);
  });

  it("activa el plano de sección y recorta las caras", () => {
    const { viewer, internals } = prepare();
    viewer.setAssemblies([ASSEMBLY], fit);
    expect(internals.partViews[0].material.clippingPlanes).toBeNull();

    viewer.setSection({ enabled: true, axis: "y", offset: 0.4 });

    const material = internals.partViews[0].material;
    expect(material.clippingPlanes).toHaveLength(1);
    expect(material.side).toBe(THREE.DoubleSide);

    viewer.setSection({ enabled: false, axis: "y", offset: 0.4 });
    expect(material.clippingPlanes).toBeNull();
    expect(material.side).toBe(THREE.FrontSide);
  });

  it("encaja el frustum de sombras a la caja real del modelo", () => {
    const { viewer } = prepare();
    const internals = viewer as unknown as ShadowInternals;
    internals.keyLight = new THREE.DirectionalLight();
    internals.modelBounds.set(new THREE.Vector3(-10, -2, -5), new THREE.Vector3(30, 8, 15));
    internals.hasModelBounds = true;

    internals.updateShadowCamera();

    const shadow = internals.keyLight.shadow;
    const camera = shadow.camera;
    const maxDim = 40;
    // El frustum anterior cubría ±1.35 · maxDim; el ajustado debe ser más
    // estrecho para ganar texels por milímetro.
    expect(camera.right - camera.left).toBeLessThan(2 * 1.35 * maxDim);
    expect(camera.top - camera.bottom).toBeLessThan(2 * 1.35 * maxDim);
    expect(camera.far).toBeGreaterThan(camera.near);
    expect(shadow.normalBias).toBeCloseTo(maxDim * 0.001, 6);
  });
});
