import { describe, it, expect } from "vitest";
import { isSoftwareRenderer, readGpuInfo } from "./viewerGpu";

function fakeGl(renderer: string | null): WebGLRenderingContext {
  return {
    getExtension: () =>
      renderer === null ? null : { UNMASKED_RENDERER_WEBGL: "UNMASKED_RENDERER_WEBGL" },
    getParameter: () => renderer,
  } as unknown as WebGLRenderingContext;
}

describe("isSoftwareRenderer", () => {
  it("reconoce SwiftShader, llvmpipe y el renderizador básico de Windows", () => {
    expect(isSoftwareRenderer("Google SwiftShader")).toBe(true);
    expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRenderer("Microsoft Basic Render Driver")).toBe(true);
  });

  it("no marca como software una GPU real ni un nombre desconocido", () => {
    expect(isSoftwareRenderer("NVIDIA GeForce RTX 4070")).toBe(false);
    expect(isSoftwareRenderer("Apple M3 Pro")).toBe(false);
    expect(isSoftwareRenderer(null)).toBe(false);
    expect(isSoftwareRenderer(undefined)).toBe(false);
  });
});

describe("readGpuInfo", () => {
  it("devuelve el nombre y marca software cuando el navegador lo expone", () => {
    expect(readGpuInfo(fakeGl("Google SwiftShader"))).toEqual({
      name: "Google SwiftShader",
      software: true,
    });
    expect(readGpuInfo(fakeGl("NVIDIA GeForce RTX 4070"))).toEqual({
      name: "NVIDIA GeForce RTX 4070",
      software: false,
    });
  });

  it("asume hardware cuando el navegador oculta el renderizador", () => {
    expect(readGpuInfo(fakeGl(null))).toEqual({ name: null, software: false });
  });
});
