import { beforeEach, describe, expect, it, vi } from "vitest";

const factory = vi.hoisted(() => vi.fn());

vi.mock("manifold-3d", () => ({ default: factory }));
vi.mock("manifold-3d/manifold.wasm?url", () => ({ default: "manifold.wasm" }));

async function loadEngine(): Promise<typeof import("./manifoldEngine").ManifoldEngine> {
  vi.resetModules();
  return (await import("./manifoldEngine")).ManifoldEngine;
}

describe("ManifoldEngine.init (cache de inicialización)", () => {
  beforeEach(() => {
    factory.mockReset();
  });

  it("reutiliza una sola inicialización concurrente del WASM", async () => {
    const setup = vi.fn();
    factory.mockResolvedValue({ setup });
    const ManifoldEngine = await loadEngine();

    const [first, second] = await Promise.all([ManifoldEngine.init(), ManifoldEngine.init()]);

    expect(factory).toHaveBeenCalledTimes(1);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
  });

  it("permite reintentar si la inicialización falla", async () => {
    factory.mockRejectedValueOnce(new Error("wasm roto"));
    const ManifoldEngine = await loadEngine();

    await expect(ManifoldEngine.init()).rejects.toThrow("wasm roto");

    const setup = vi.fn();
    factory.mockResolvedValue({ setup });
    const toplevel = await ManifoldEngine.init();

    expect(factory).toHaveBeenCalledTimes(2);
    expect(toplevel).toMatchObject({ setup });
  });
});
