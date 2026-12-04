// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useProjectStore } from "../state/projectStore";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";

const MESH: Mesh3D = {
  vertices: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
  triangles: new Uint32Array([0, 1, 2]),
  volume: 1,
  triangleCount: 1,
};

const ASSEMBLY: Assembly = {
  contourId: "c1",
  base: { type: "base", contourId: "c1", mesh: MESH },
};

const mocks = vi.hoisted(() => ({
  webglAvailable: vi.fn(() => true),
  init: vi.fn(),
  dispose: vi.fn(),
  setAssemblies: vi.fn(),
  getGpuName: vi.fn(() => "Test GPU"),
  isSoftwareRenderer: vi.fn(() => false),
  setProjection: vi.fn(),
  setEdgesVisible: vi.fn(),
  setAmbientOcclusion: vi.fn(),
  setPartFilter: vi.fn(),
  setSection: vi.fn(),
}));

vi.mock("./webglSupport", () => ({
  isWebGLAvailable: mocks.webglAvailable,
}));

vi.mock("./ViewerScene", () => ({
  ViewerScene: class {
    init = mocks.init;
    dispose = mocks.dispose;
    setAssemblies = mocks.setAssemblies;
    getGpuName = mocks.getGpuName;
    isSoftwareRenderer = mocks.isSoftwareRenderer;
    setProjection = mocks.setProjection;
    setEdgesVisible = mocks.setEdgesVisible;
    setAmbientOcclusion = mocks.setAmbientOcclusion;
    setPartFilter = mocks.setPartFilter;
    setSection = mocks.setSection;
  },
}));

import { Viewer } from "./Viewer";

function resetState(): void {
  useProjectStore.setState({
    status: "empty",
    fileName: null,
    svgSource: null,
    contours: [],
    assemblies: [],
    geometrySettings: null,
    error: null,
  });
}

describe("Viewer", () => {
  beforeEach(() => {
    mocks.webglAvailable.mockReturnValue(true);
    mocks.init.mockReset();
    mocks.dispose.mockReset();
    mocks.setAssemblies.mockReset();
    mocks.getGpuName.mockReset();
    mocks.getGpuName.mockReturnValue("Test GPU");
    mocks.isSoftwareRenderer.mockReset();
    mocks.isSoftwareRenderer.mockReturnValue(false);
    mocks.setProjection.mockReset();
    mocks.setEdgesVisible.mockReset();
    mocks.setAmbientOcclusion.mockReset();
    mocks.setPartFilter.mockReset();
    mocks.setSection.mockReset();
    resetState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("muestra un mensaje claro si el navegador no soporta WebGL", async () => {
    mocks.webglAvailable.mockReturnValue(false);

    render(<Viewer />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/no soporta WebGL/i);
    expect(mocks.init).not.toHaveBeenCalled();
  });

  it("delega en el ErrorBoundary y libera la escena si el renderer no inicia", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.init.mockImplementation(() => {
      throw new Error("sin contexto gráfico");
    });

    render(
      <ErrorBoundary>
        <Viewer />
      </ErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/visor 3D/i);
    expect(screen.getByText(/resto de la aplicación sigue/i)).toBeInTheDocument();
    expect(mocks.dispose).toHaveBeenCalledTimes(1);
  });

  it("muestra la GPU detectada y permite alternar las aristas", async () => {
    useProjectStore.setState({ status: "ready", assemblies: [ASSEMBLY] });

    render(<Viewer />);

    expect(await screen.findByText(/GPU: Test GPU/)).toBeInTheDocument();
    const edges = screen.getByRole("button", { name: "Aristas" });
    expect(edges).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(edges);

    expect(edges).toHaveAttribute("aria-pressed", "false");
    expect(mocks.setEdgesVisible).toHaveBeenCalledWith(false);
  });

  it("desactiva la oclusión cuando el render es por software", async () => {
    mocks.isSoftwareRenderer.mockReturnValue(true);
    useProjectStore.setState({ status: "ready", assemblies: [ASSEMBLY] });

    render(<Viewer />);

    expect(await screen.findByText("Render por software")).toBeInTheDocument();
    const occlusion = screen.getByRole("button", { name: "Oclusión" });
    expect(occlusion).toBeDisabled();
    expect(occlusion).toHaveAttribute("aria-pressed", "false");
  });
});
