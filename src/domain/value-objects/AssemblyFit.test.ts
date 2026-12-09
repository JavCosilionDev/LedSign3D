import { describe, it, expect } from "vitest";
import { computeAssemblyFit } from "./AssemblyFit";
import { ProjectSettings } from "./ProjectSettings";
import { ValidationError } from "./ValidationError";

describe("computeAssemblyFit", () => {
  it("los valores por defecto producen un encaje válido sin avisos", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());
    expect(fit.issues).toEqual([]);
  });

  it("centra la pared de la tapa entre la guía y la pared exterior", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());

    // Labio 2.0, pared 1.5, holgura 0.5.
    // Cara interior del labio en 2.0; cara exterior de la guía en 2.5.
    expect(fit.base.guideOuterInset - fit.tapa.lipThickness).toBeCloseTo(
      fit.tapa.guideClearance,
      6,
    );
    // Cara exterior de la tapa en 0; cara interior de la pared exterior a 0.5.
    expect(fit.base.outerWallOutset).toBeCloseTo(fit.tapa.outerClearance, 6);
  });

  it("la tapa apoya en el suelo de la base", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());
    expect(fit.z.tapaBottom).toBe(fit.z.baseFloorTop);
    expect(fit.z.tapaBottom).toBeCloseTo(1.5, 6);
  });

  it("el panel queda al ras de la tapa y con holgura en el rebaje", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());
    expect(fit.z.panelTop).toBeCloseTo(fit.z.tapaTop, 6);
    expect(fit.z.panelBottom).toBeCloseTo(fit.z.tapaTop - fit.panel.thickness, 6);
    expect(fit.panel.panelInset).toBeCloseTo(fit.panel.pocketInset + fit.panel.clearance, 6);
    expect(fit.panel.supportLedge).toBeGreaterThan(0);
  });

  it("la guía no llega a la cara inferior del panel", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());
    expect(fit.z.guideTop).toBeLessThanOrEqual(fit.z.panelBottom);
  });

  it("la parte superior de la tapa cabe por encima del labio", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());
    expect(fit.tapa.upperHeight).toBeCloseTo(fit.tapa.wallHeight - fit.tapa.lipHeight, 6);
    expect(fit.tapa.upperHeight).toBeGreaterThan(0);
  });

  it("reporta error si el panel no deja apoyo en la pared", () => {
    const settings = ProjectSettings.create().set("toleranciaPanelDifusor", 2);
    const fit = computeAssemblyFit(settings);
    const errors = fit.issues.filter((issue) => issue.severity === "error");
    expect(errors.some((issue) => issue.message.toLowerCase().includes("panel"))).toBe(true);
  });

  it("reporta error si la guía llega al panel", () => {
    const settings = ProjectSettings.create()
      .set("alturaParedInteriorBase", 200)
      .set("alturaParedTapa", 40)
      .set("espesorPanelDifusor", 3);
    const fit = computeAssemblyFit(settings);
    expect(fit.issues.some((issue) => issue.code === "guide-hits-panel")).toBe(true);
  });

  it("reporta error si el rebaje es más profundo que la parte superior", () => {
    const settings = ProjectSettings.create()
      .set("espesorPanelDifusor", 10)
      .set("alturaParedTapa", 12)
      .set("profundidadLabioTapa", 4);
    const fit = computeAssemblyFit(settings);
    expect(fit.issues.some((issue) => issue.code === "panel-pocket-too-deep")).toBe(true);
  });

  it("avisa si el labio es más delgado que la pared superior", () => {
    const settings = ProjectSettings.create()
      .set("espesorLabioTapa", 0.5)
      .set("espesorParedTapa", 1.5);
    const fit = computeAssemblyFit(settings);
    expect(fit.issues.some((issue) => issue.code === "lip-thinner-than-wall")).toBe(true);
  });

  it("assertValidFit lanza ValidationError con el primer error", () => {
    const settings = ProjectSettings.create().set("toleranciaPanelDifusor", 2);
    const fit = computeAssemblyFit(settings);
    expect(() => fit.assertValid()).toThrow(ValidationError);
  });

  it("por defecto el difusor es plano y no calcula borde", () => {
    const fit = computeAssemblyFit(ProjectSettings.create());
    expect(fit.panel.outlineMode).toBe(false);
    expect(fit.panel.borderHeight).toBe(0);
    expect(fit.panel.colorChangeZ).toBeCloseTo(fit.panel.thickness, 6);
  });

  it("en modo contorno calcula la altura del borde y el cambio de filamento", () => {
    const settings = ProjectSettings.create()
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 1)
      .set("espesorPanelDifusor", 3);
    const fit = computeAssemblyFit(settings);
    expect(fit.panel.outlineMode).toBe(true);
    expect(fit.panel.borderHeight).toBe(1);
    expect(fit.panel.colorChangeZ).toBeCloseTo(2, 6);
    expect(fit.issues).toEqual([]);
  });

  it("reporta error si el borde es tan alto como el panel", () => {
    const settings = ProjectSettings.create()
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 3)
      .set("espesorPanelDifusor", 3);
    const fit = computeAssemblyFit(settings);
    expect(fit.issues.some((issue) => issue.code === "panel-border-too-tall")).toBe(true);
  });

  it("avisa si el cambio de filamento no cae en capas de 0,2 mm", () => {
    const settings = ProjectSettings.create()
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 1)
      .set("espesorPanelDifusor", 2.5);
    const fit = computeAssemblyFit(settings);
    expect(fit.issues.some((issue) => issue.code === "panel-border-not-on-layer")).toBe(true);
  });

  it("avisa si el cuerpo del difusor queda demasiado fino", () => {
    const settings = ProjectSettings.create()
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 2.8)
      .set("espesorPanelDifusor", 3);
    const fit = computeAssemblyFit(settings);
    expect(fit.issues.some((issue) => issue.code === "panel-border-leaves-thin-body")).toBe(true);
  });
});
