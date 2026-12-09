// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { SLOW_GENERATION_NOTICE_MS, useModelPipeline } from "./useModelPipeline";
import { useProjectStore } from "./projectStore";
import { useSettingsStore } from "./settingsStore";
import type { IGeometryGateway } from "../../application/ports/IGeometryGateway";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";
import type { PartType } from "../../domain/entities/Part";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";

class FakeGateway implements IGeometryGateway {
  calls: { contours: readonly Contour[]; settings: ProjectSettings }[] = [];

  async generateAssemblies(
    contours: readonly Contour[],
    settings: ProjectSettings,
  ): Promise<Assembly[]> {
    this.calls.push({ contours, settings });
    return contours.map((c) => assemblyWithMeshes(c.id, true));
  }
}

class DeferredGateway implements IGeometryGateway {
  calls: { contours: readonly Contour[]; settings: ProjectSettings }[] = [];
  private readonly resolvers: ((assemblies: Assembly[]) => void)[] = [];

  generateAssemblies(contours: readonly Contour[], settings: ProjectSettings): Promise<Assembly[]> {
    this.calls.push({ contours, settings });
    return new Promise<Assembly[]>((resolve) => {
      this.resolvers.push(resolve);
    });
  }

  resolve(index: number, assemblies: Assembly[]): void {
    this.resolvers[index]?.(assemblies);
  }
}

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

function part(type: PartType, contourId: string, mesh: Mesh3D) {
  return { type, contourId, mesh };
}

function assemblyWithMeshes(contourId: string, viable: boolean): Assembly {
  return {
    contourId,
    base: part("base", contourId, viable ? tetrahedron() : openTetrahedron()),
    tapa: part("tapa", contourId, tetrahedron()),
    panelDifusor: part("panel-difusor", contourId, tetrahedron()),
  };
}

class ViabilityGateway implements IGeometryGateway {
  calls: number[] = [];

  async generateAssemblies(
    contours: readonly Contour[],
    settings: ProjectSettings,
  ): Promise<Assembly[]> {
    const size = settings.get("svgMaxDimension");
    this.calls.push(size);
    return contours.map((c) => assemblyWithMeshes(c.id, size >= 125));
  }
}

const SQUARE_SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>';

function resetStores(): void {
  useProjectStore.setState({
    status: "empty",
    fileName: null,
    svgSource: null,
    contours: [],
    assemblies: [],
    geometrySettings: null,
    error: null,
    slowGeneration: false,
    skippedContours: 0,
  });
  useSettingsStore.setState({ settings: useSettingsStore.getState().settings.reset() });
}

async function loadSvg(svg = SQUARE_SVG, name = "a.svg"): Promise<void> {
  await act(async () => {
    useProjectStore.getState().setSvgSource(svg, name);
  });
}

describe("useModelPipeline", () => {
  beforeEach(resetStores);
  afterEach(() => vi.useRealTimers());

  it("al cargar un SVG parsea los contornos pero no genera automáticamente", async () => {
    const gateway = new FakeGateway();
    renderHook(() => useModelPipeline(gateway));

    await loadSvg();

    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));
    expect(useProjectStore.getState().contours).toHaveLength(1);
    expect(useProjectStore.getState().assemblies).toHaveLength(0);
    expect(gateway.calls).toHaveLength(0);
  });

  it("genera bajo demanda al pulsar Generar y escala al tamaño pedido", async () => {
    const gateway = new FakeGateway();
    const { result } = renderHook(() => useModelPipeline(gateway));
    await loadSvg();
    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));

    await act(async () => {
      result.current.generateNow();
    });

    await waitFor(() => expect(gateway.calls).toHaveLength(1));
    // El rect 10×10 se escala a 100×100 (mínimo viable). Con Y invertida, el
    // bounding box queda en x 0..100, y -100..0.
    expect(gateway.calls[0].contours[0].boundingBox.maxX).toBeCloseTo(100, 6);
    expect(Math.abs(gateway.calls[0].contours[0].boundingBox.minY)).toBeCloseTo(100, 6);
    await waitFor(() => expect(useProjectStore.getState().status).toBe("ready"));
    expect(useProjectStore.getState().assemblies).toHaveLength(1);
    expect(useProjectStore.getState().geometrySettings).toEqual(
      useSettingsStore.getState().settings.toJSON(),
    );
  });

  it("no cambia el tamaño elegido cuando las piezas no son cerradas; marca error", async () => {
    const gateway = new ViabilityGateway();
    const { result } = renderHook(() => useModelPipeline(gateway));
    await loadSvg();
    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));

    await act(async () => {
      result.current.generateNow();
    });

    await waitFor(() => expect(useProjectStore.getState().status).toBe("error"));
    // El tamaño es una elección del usuario: no se sube a 125 ni a ningún otro.
    expect(useSettingsStore.getState().settings.get("svgMaxDimension")).toBe(100);
    expect(gateway.calls).toEqual([100]);
    expect(useProjectStore.getState().error).toMatch(/a 100 mm/i);

    // Un error no debe disparar regeneraciones en bucle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(gateway.calls).toEqual([100]);
  });

  it("avisa cuando la generación tarda más de lo habitual", async () => {
    vi.useFakeTimers();
    const gateway = new DeferredGateway();
    const { result } = renderHook(() => useModelPipeline(gateway));
    await loadSvg();
    expect(useProjectStore.getState().status).toBe("parsed");

    await act(async () => {
      result.current.generateNow();
    });
    expect(gateway.calls).toHaveLength(1);
    expect(useProjectStore.getState().slowGeneration).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(SLOW_GENERATION_NOTICE_MS + 1);
    });
    expect(useProjectStore.getState().slowGeneration).toBe(true);

    await act(async () => {
      gateway.resolve(0, [assemblyWithMeshes("c1", true)]);
    });
    expect(useProjectStore.getState().slowGeneration).toBe(false);
    expect(useProjectStore.getState().status).toBe("ready");
  });

  it("no regenera al cambiar el tamaño y aplica la nueva escala al pulsar Generar", async () => {
    const gateway = new FakeGateway();
    const { result } = renderHook(() => useModelPipeline(gateway));
    await loadSvg();
    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));

    await act(async () => {
      result.current.generateNow();
    });
    await waitFor(() => expect(gateway.calls).toHaveLength(1));

    await act(async () => {
      useSettingsStore.getState().setParam("svgMaxDimension", 200);
    });
    // Sin pulsar Generar no se genera nada, aunque cambie el tamaño.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(gateway.calls).toHaveLength(1);

    await act(async () => {
      result.current.generateNow();
    });
    await waitFor(() => expect(gateway.calls).toHaveLength(2));
    expect(gateway.calls[1].contours[0].boundingBox.maxX).toBeCloseTo(200, 6);
  });

  it("no regenera al cambiar otros parámetros hasta pulsar Generar", async () => {
    const gateway = new FakeGateway();
    const { result } = renderHook(() => useModelPipeline(gateway));
    await loadSvg();
    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));

    await act(async () => {
      result.current.generateNow();
    });
    await waitFor(() => expect(gateway.calls).toHaveLength(1));

    await act(async () => {
      useSettingsStore.getState().setParam("holgura", 1);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(gateway.calls).toHaveLength(1);

    await act(async () => {
      result.current.generateNow();
    });
    await waitFor(() => expect(gateway.calls).toHaveLength(2));
    expect(gateway.calls[1].settings.get("holgura")).toBe(1);
  });

  it("ante un SVG sin formas, marca error sin llamar al gateway", async () => {
    const gateway = new FakeGateway();
    renderHook(() => useModelPipeline(gateway));

    await loadSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="0" x2="5" y2="5"/></svg>',
      "b.svg",
    );

    await waitFor(() => expect(useProjectStore.getState().status).toBe("error"));
    expect(gateway.calls).toHaveLength(0);
  });

  it("ignora el resultado de una generación anterior", async () => {
    const gateway = new DeferredGateway();
    const { result } = renderHook(() => useModelPipeline(gateway));

    const svg = (x: number) =>
      `<svg xmlns="http://www.w3.org/2000/svg"><rect x="${x}" width="10" height="10"/></svg>`;

    await loadSvg(svg(0), "a.svg");
    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));
    await act(async () => {
      result.current.generateNow();
    });
    await waitFor(() => expect(gateway.calls).toHaveLength(1));

    // Cargar otro SVG invalida la generación en vuelo del anterior.
    await loadSvg(svg(20), "b.svg");
    await waitFor(() => expect(useProjectStore.getState().status).toBe("parsed"));
    await act(async () => {
      result.current.generateNow();
    });
    await waitFor(() => expect(gateway.calls).toHaveLength(2));

    // La primera generación termina después de lanzarse la segunda: su
    // resultado ya no debe aplicarse.
    await act(async () => {
      gateway.resolve(0, [assemblyWithMeshes("old", true)]);
    });
    expect(useProjectStore.getState().assemblies).toEqual([]);

    await act(async () => {
      gateway.resolve(1, [assemblyWithMeshes("new", true)]);
    });
    expect(useProjectStore.getState().assemblies.map((a) => a.contourId)).toEqual(["new"]);
  });
});
