// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useProjectStore } from "../state/projectStore";

const mocks = vi.hoisted(() => ({
  webglAvailable: vi.fn(() => true),
  init: vi.fn(),
  dispose: vi.fn(),
  setAssemblies: vi.fn(),
}));

vi.mock("./webglSupport", () => ({
  isWebGLAvailable: mocks.webglAvailable,
}));

vi.mock("./ViewerScene", () => ({
  ViewerScene: class {
    init = mocks.init;
    dispose = mocks.dispose;
    setAssemblies = mocks.setAssemblies;
  },
}));

import { Viewer } from "./Viewer";

describe("Viewer", () => {
  beforeEach(() => {
    mocks.webglAvailable.mockReturnValue(true);
    mocks.init.mockReset();
    mocks.dispose.mockReset();
    mocks.setAssemblies.mockReset();
    useProjectStore.setState({
      status: "empty",
      fileName: null,
      svgSource: null,
      contours: [],
      assemblies: [],
      geometrySettings: null,
      error: null,
    });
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
});
