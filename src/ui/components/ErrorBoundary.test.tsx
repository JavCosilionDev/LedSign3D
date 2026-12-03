// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "./ErrorBoundary";

function Boom(): JSX.Element {
  throw new Error("fallo de render");
}

describe("ErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renderiza a sus hijos cuando no hay errores", () => {
    render(
      <ErrorBoundary>
        <p>contenido</p>
      </ErrorBoundary>,
    );

    expect(screen.getByText("contenido")).toBeInTheDocument();
  });

  it("muestra el fallback del visor si un hijo lanza durante el render", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/visor 3D/i);
    expect(screen.getByText(/resto de la aplicación sigue/i)).toBeInTheDocument();
  });
});
