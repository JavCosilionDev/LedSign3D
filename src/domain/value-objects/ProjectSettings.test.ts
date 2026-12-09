import { describe, it, expect } from "vitest";
import {
  ProjectSettings,
  DEFAULT_PROJECT_SETTINGS,
  PARAM_DEFINITIONS,
  PARAM_GROUPS,
  clampParamValue,
} from "./ProjectSettings";
import { ValidationError } from "./ValidationError";

describe("ProjectSettings", () => {
  it("expone todos los parámetros editables con sus valores por defecto", () => {
    expect(PARAM_DEFINITIONS).toHaveLength(16);
    expect(DEFAULT_PROJECT_SETTINGS).toEqual({
      svgMaxDimension: 100,
      camaImpresion: 255,
      espesorPanelDifusor: 3,
      toleranciaPanelDifusor: 0.2,
      svgSoloBorde: 0,
      alturaBordeDifusor: 1,
      espesorParedTapa: 1.5,
      alturaParedTapa: 40,
      profundidadLabioTapa: 4,
      espesorLabioTapa: 2,
      espesorSueloBase: 1.5,
      espesorParedExteriorBase: 1.5,
      alturaParedExteriorBase: 3,
      espesorParedInteriorBase: 1.5,
      alturaParedInteriorBase: 30,
      holgura: 0.5,
    });
  });

  it("agrupa los parámetros en los 5 grupos del menú", () => {
    const groupIds = PARAM_GROUPS.map((g) => g.id);
    expect(groupIds).toEqual(["svg", "panelDifusor", "tapa", "base", "toleranciaGeneral"]);
    for (const g of PARAM_GROUPS) {
      expect(PARAM_DEFINITIONS.some((d) => d.group === g.id)).toBe(true);
    }
  });

  it("svgMaxDimension tiene mínimo 100 mm y máximo razonable", () => {
    expect(clampParamValue("svgMaxDimension", 10)).toBe(100);
    expect(clampParamValue("svgMaxDimension", 5000)).toBe(1000);
    expect(ProjectSettings.create().get("svgMaxDimension")).toBe(100);
  });

  it("el borde del difusor se controla con un toggle y una altura en pasos de 0,2 mm", () => {
    const toggle = PARAM_DEFINITIONS.find((d) => d.id === "svgSoloBorde");
    expect(toggle?.kind).toBe("toggle");
    expect(toggle?.min).toBe(0);
    expect(toggle?.max).toBe(1);

    const height = PARAM_DEFINITIONS.find((d) => d.id === "alturaBordeDifusor");
    expect(height?.step).toBe(0.2);
    expect(height?.defaultValue).toBe(1);

    expect(clampParamValue("camaImpresion", 300)).toBe(300);
  });

  it("cada definición tiene rango válido (min <= default <= max)", () => {
    for (const d of PARAM_DEFINITIONS) {
      expect(d.min).toBeLessThanOrEqual(d.defaultValue);
      expect(d.defaultValue).toBeLessThanOrEqual(d.max);
      expect(d.step).toBeGreaterThan(0);
    }
  });

  it("crea la configuración por defecto al no pasar valores", () => {
    const s = ProjectSettings.create();
    expect(s.toJSON()).toEqual(DEFAULT_PROJECT_SETTINGS);
  });

  it("rellena los parámetros ausentes con defaults al recibir un parcial", () => {
    const s = new ProjectSettings({ holgura: 1 });
    expect(s.get("holgura")).toBe(1);
    expect(s.get("espesorPanelDifusor")).toBe(3);
  });

  it("set devuelve una instancia nueva e inmutable", () => {
    const s = ProjectSettings.create();
    const s2 = s.set("alturaParedTapa", 50);
    expect(s.get("alturaParedTapa")).toBe(40);
    expect(s2.get("alturaParedTapa")).toBe(50);
    expect(s2).not.toBe(s);
  });

  it("setMany actualiza varios parámetros", () => {
    const s = ProjectSettings.create().setMany({ holgura: 0.2, espesorPanelDifusor: 4 });
    expect(s.get("holgura")).toBe(0.2);
    expect(s.get("espesorPanelDifusor")).toBe(4);
  });

  it("reset devuelve los valores por defecto", () => {
    const s = ProjectSettings.create().set("alturaParedInteriorBase", 100);
    expect(s.reset().toJSON()).toEqual(DEFAULT_PROJECT_SETTINGS);
  });

  it("rechaza valores fuera de rango", () => {
    expect(() => new ProjectSettings({ holgura: -1 })).toThrow(ValidationError);
    expect(() => new ProjectSettings({ alturaParedTapa: 500 })).toThrow(ValidationError);
    expect(() => ProjectSettings.create().set("espesorPanelDifusor", 0)).toThrow(ValidationError);
  });

  it("rechaza valores no numéricos", () => {
    expect(() => new ProjectSettings({ holgura: Number.NaN })).toThrow(ValidationError);
  });

  it("clampParamValue acota al rango de la definición", () => {
    expect(clampParamValue("holgura", 99)).toBe(5);
    expect(clampParamValue("holgura", -9)).toBe(0);
    expect(clampParamValue("holgura", 0.5)).toBe(0.5);
  });

  it("fromJSON completa los valores ausentes y toJSON hace roundtrip", () => {
    const s = ProjectSettings.fromJSON({ holgura: 0.7 });
    const roundtrip = ProjectSettings.fromJSON(s.toJSON());
    expect(roundtrip.toJSON()).toEqual(s.toJSON());
    expect(roundtrip.get("espesorSueloBase")).toBe(1.5);
  });

  it("assemblyWarnings avisa si el labio es más delgado que la pared superior", () => {
    const s = ProjectSettings.create().set("espesorLabioTapa", 0.5).set("espesorParedTapa", 1.5);
    expect(s.assemblyWarnings().some((w) => w.includes("labio"))).toBe(true);
  });

  it("assemblyWarnings avisa si la tolerancia del panel no deja apoyo", () => {
    const s = ProjectSettings.create()
      .set("toleranciaPanelDifusor", 2)
      .set("espesorParedTapa", 1.5);
    expect(s.assemblyWarnings().some((w) => w.includes("panel"))).toBe(true);
  });

  it("assemblyWarnings no avisa con los valores por defecto", () => {
    expect(ProjectSettings.create().assemblyWarnings()).toEqual([]);
  });
});
