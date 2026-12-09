// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GeneratePanel } from "./GeneratePanel";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import type { Contour } from "../../domain/entities/Contour";
import type { Assembly } from "../../domain/entities/Assembly";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";

const CONTOUR: Contour = {
  id: "contour-1",
  name: "forma-1",
  outer: { isClosed: true, points: [{ x: 0, y: 0 }] },
  holes: [],
  boundingBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
};

const ASSEMBLY = { contourId: "contour-1" } as Assembly;

function resetStores(): void {
  useSettingsStore.setState({ settings: ProjectSettings.create() });
  useProjectStore.setState({
    status: "empty",
    fileName: null,
    contours: [],
    assemblies: [],
    geometrySettings: null,
    error: null,
    slowGeneration: false,
    skippedContours: 0,
  });
}

describe("GeneratePanel", () => {
  beforeEach(resetStores);

  it("deshabilita el botón y pide un SVG cuando no hay contornos", () => {
    render(<GeneratePanel onGenerate={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Generar" })).toBeDisabled();
    expect(screen.getByText(/Carga un SVG/i)).toBeInTheDocument();
  });

  it("permite generar en cuanto hay contornos y avisa al hacer clic", () => {
    useProjectStore.setState({ status: "parsed", contours: [CONTOUR] });
    const onGenerate = vi.fn();
    render(<GeneratePanel onGenerate={onGenerate} />);

    const button = screen.getByRole("button", { name: "Generar" });
    expect(button).toBeEnabled();
    expect(screen.getByText(/Pulsa Generar para crear/i)).toBeInTheDocument();

    fireEvent.click(button);
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("señala que hay cambios sin aplicar cuando la configuración no coincide", () => {
    const settings = ProjectSettings.create();
    useProjectStore.setState({
      status: "ready",
      contours: [CONTOUR],
      assemblies: [ASSEMBLY],
      geometrySettings: settings.toJSON(),
    });
    useSettingsStore.setState({ settings: settings.set("holgura", 1) });

    render(<GeneratePanel onGenerate={vi.fn()} />);

    expect(screen.getByText(/cambios sin aplicar/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generar" })).toBeEnabled();
  });

  it("se deshabilita y muestra el progreso mientras genera", () => {
    useProjectStore.setState({ status: "generating", contours: [CONTOUR] });

    render(<GeneratePanel onGenerate={vi.fn()} />);

    expect(screen.getByRole("button", { name: /generando/i })).toBeDisabled();
    expect(screen.getByText(/Calculando la geometría/i)).toBeInTheDocument();
  });
});
