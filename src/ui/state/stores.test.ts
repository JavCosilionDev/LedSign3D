import { describe, it, expect, beforeEach } from "vitest";
import { useSettingsStore } from "./settingsStore";
import { useProjectStore } from "./projectStore";
import {
  DEFAULT_PROJECT_SETTINGS,
  ProjectSettings,
} from "../../domain/value-objects/ProjectSettings";

describe("useSettingsStore", () => {
  beforeEach(() => {
    useSettingsStore.setState({ settings: useSettingsStore.getState().settings.reset() });
  });

  it("arranca con los valores por defecto del plan", () => {
    expect(useSettingsStore.getState().settings.toJSON()).toEqual(DEFAULT_PROJECT_SETTINGS);
  });

  it("setParam actualiza un parámetro y acota al rango", () => {
    useSettingsStore.getState().setParam("holgura", 99);
    expect(useSettingsStore.getState().settings.get("holgura")).toBe(5);

    useSettingsStore.getState().setParam("alturaParedTapa", 55);
    expect(useSettingsStore.getState().settings.get("alturaParedTapa")).toBe(55);
  });

  it("reset restablece los valores por defecto", () => {
    useSettingsStore.getState().setParam("espesorPanelDifusor", 6);
    useSettingsStore.getState().reset();
    expect(useSettingsStore.getState().settings.toJSON()).toEqual(DEFAULT_PROJECT_SETTINGS);
  });
});

describe("useProjectStore", () => {
  beforeEach(() => {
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
  });

  it("setSvgSource pone el estado en parsing y limpia la geometría anterior", () => {
    useProjectStore.getState().setSvgSource("<svg/>", "test.svg");
    const s = useProjectStore.getState();
    expect(s.svgSource).toBe("<svg/>");
    expect(s.fileName).toBe("test.svg");
    expect(s.status).toBe("parsing");
    expect(s.assemblies).toHaveLength(0);
    expect(s.geometrySettings).toBeNull();
  });

  it("setAssemblies pasa el estado a ready y guarda la configuración usada", () => {
    const settings = ProjectSettings.create().toJSON();
    useProjectStore.getState().setAssemblies([{ contourId: "c0" }], settings);
    const s = useProjectStore.getState();
    expect(s.status).toBe("ready");
    expect(s.geometrySettings).toEqual(settings);
    expect(s.error).toBeNull();
  });

  it("setSlowGeneration activa y desactiva el aviso de generación lenta", () => {
    useProjectStore.getState().setSlowGeneration(true);
    expect(useProjectStore.getState().slowGeneration).toBe(true);

    useProjectStore.getState().setStatus("ready");
    expect(useProjectStore.getState().slowGeneration).toBe(false);
  });

  it("setSvgSource limpia el aviso de generación lenta", () => {
    useProjectStore.getState().setSlowGeneration(true);
    useProjectStore.getState().setSvgSource("<svg/>", "a.svg");
    expect(useProjectStore.getState().slowGeneration).toBe(false);
  });

  it("setSkippedContours guarda las formas descartadas y se limpia al generar", () => {
    useProjectStore.getState().setSkippedContours(2);
    expect(useProjectStore.getState().skippedContours).toBe(2);

    useProjectStore.getState().setStatus("generating");
    expect(useProjectStore.getState().skippedContours).toBe(0);

    useProjectStore.getState().setSkippedContours(1);
    useProjectStore.getState().setSvgSource("<svg/>", "b.svg");
    expect(useProjectStore.getState().skippedContours).toBe(0);
  });

  it("clear reinicia todo el estado", () => {
    useProjectStore.getState().setSvgSource("<svg/>", "a.svg");
    useProjectStore
      .getState()
      .setAssemblies([{ contourId: "c0" }], ProjectSettings.create().toJSON());
    useProjectStore.getState().setSlowGeneration(true);
    useProjectStore.getState().setSkippedContours(3);
    useProjectStore.getState().clear();
    const s = useProjectStore.getState();
    expect(s.status).toBe("empty");
    expect(s.svgSource).toBeNull();
    expect(s.assemblies).toHaveLength(0);
    expect(s.geometrySettings).toBeNull();
    expect(s.slowGeneration).toBe(false);
    expect(s.skippedContours).toBe(0);
  });
});
