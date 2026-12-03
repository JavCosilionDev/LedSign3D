// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isWebGLAvailable } from "./webglSupport";

type GetContext = typeof HTMLCanvasElement.prototype.getContext;

function mockGetContext(impl: (contextId: string) => unknown): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    impl as unknown as GetContext,
  );
}

describe("isWebGLAvailable", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("devuelve true cuando el navegador ofrece WebGL2", () => {
    mockGetContext((contextId) => (contextId === "webgl2" ? {} : null));

    expect(isWebGLAvailable()).toBe(true);
  });

  it("acepta WebGL1 como alternativa", () => {
    mockGetContext((contextId) => (contextId === "webgl" ? {} : null));

    expect(isWebGLAvailable()).toBe(true);
  });

  it("devuelve false cuando no hay ningún contexto", () => {
    mockGetContext(() => null);

    expect(isWebGLAvailable()).toBe(false);
  });

  it("devuelve false si crear el contexto lanza", () => {
    mockGetContext(() => {
      throw new Error("sin GPU");
    });

    expect(isWebGLAvailable()).toBe(false);
  });
});
