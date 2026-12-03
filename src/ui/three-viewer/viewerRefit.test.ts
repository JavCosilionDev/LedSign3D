import { describe, it, expect } from "vitest";
import { shouldRefitView } from "./viewerRefit";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import { computeAssemblyFit } from "../../domain/value-objects/AssemblyFit";
import type { Assembly } from "../../domain/entities/Assembly";

describe("shouldRefitView", () => {
  const fit = computeAssemblyFit(ProjectSettings.create());
  const assemblies: readonly Assembly[] = [];

  it("reencuadra la primera vez que se muestra el modelo", () => {
    expect(shouldRefitView(null, { assemblies, fit })).toBe(true);
  });

  it("conserva la vista al cambiar solo el modo de vista", () => {
    const model = { assemblies, fit };
    expect(shouldRefitView(model, { assemblies, fit })).toBe(false);
  });

  it("reencuadra cuando llegan mallas nuevas", () => {
    const previous = { assemblies, fit };
    const nextAssemblies: readonly Assembly[] = [{ contourId: "c1" }];
    expect(shouldRefitView(previous, { assemblies: nextAssemblies, fit })).toBe(true);
  });

  it("reencuadra cuando cambia el modelo de encaje", () => {
    const previous = { assemblies, fit };
    const nextFit = computeAssemblyFit(ProjectSettings.create().set("holgura", 1));
    expect(shouldRefitView(previous, { assemblies, fit: nextFit })).toBe(true);
  });
});
