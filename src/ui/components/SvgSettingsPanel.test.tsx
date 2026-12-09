// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SvgSettingsPanel } from "./SvgSettingsPanel";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";

const RECT_10 = {
  id: "contour-1",
  name: "forma-1",
  outer: {
    isClosed: true,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
  },
  holes: [],
  boundingBox: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
};

const RECT_300 = {
  ...RECT_10,
  outer: {
    isClosed: true,
    points: [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 300 },
      { x: 0, y: 300 },
    ],
  },
  boundingBox: { minX: 0, minY: 0, maxX: 300, maxY: 300 },
};

describe("SvgSettingsPanel", () => {
  beforeEach(() => {
    useProjectStore.setState({ contours: [], status: "empty", skippedContours: 0 });
    useSettingsStore.setState({ settings: useSettingsStore.getState().settings.reset() });
  });

  it("muestra el control de tamaño y un mensaje sin SVG cargado", () => {
    render(<SvgSettingsPanel />);
    expect(screen.getByText("Configurar SVG")).toBeInTheDocument();
    expect(screen.getByLabelText("Tamaño máximo")).toBeInTheDocument();
    expect(screen.getByText(/Carga un SVG/)).toBeInTheDocument();
  });

  it("muestra las dimensiones escaladas a 100 mm para un SVG pequeño", () => {
    useProjectStore.setState({ contours: [RECT_10] });
    render(<SvgSettingsPanel />);
    expect(screen.getByRole("status").textContent).toContain("Ancho: 100 mm");
    expect(screen.getByRole("status").textContent).toContain("Alto: 100 mm");
    expect(screen.getByRole("status").textContent).toContain("×10.00");
  });

  it("cambiar el tamaño máximo actualiza las dimensiones mostradas", () => {
    useProjectStore.setState({ contours: [RECT_10] });
    render(<SvgSettingsPanel />);

    const slider = screen.getByLabelText("Tamaño máximo") as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "200" } });

    expect(useSettingsStore.getState().settings.get("svgMaxDimension")).toBe(200);
    expect(screen.getByRole("status").textContent).toContain("Ancho: 200 mm");
  });

  it("acota automáticamente a 100 mm si se introduce un valor menor", () => {
    useProjectStore.setState({ contours: [RECT_10] });
    render(<SvgSettingsPanel />);

    const number = screen.getByLabelText("Tamaño máximo (valor)") as HTMLInputElement;
    fireEvent.change(number, { target: { value: "10" } });

    expect(useSettingsStore.getState().settings.get("svgMaxDimension")).toBe(100);
  });

  it("muestra la reducción de un SVG grande y avisa si no cabe en la cama", () => {
    useSettingsStore.setState({
      settings: useSettingsStore.getState().settings.set("svgMaxDimension", 300),
    });
    useProjectStore.setState({ contours: [RECT_300] });
    render(<SvgSettingsPanel />);

    const status = screen.getByRole("status").textContent ?? "";
    expect(status).toContain("Ancho: 300 mm");
    expect(status).toContain("No cabe en 255 mm");
  });

  it("muestra las formas descartadas por ser demasiado estrechas", () => {
    useProjectStore.setState({ contours: [RECT_10], skippedContours: 2 });
    render(<SvgSettingsPanel />);
    expect(screen.getByText(/Se ignoraron 2 formas/)).toBeInTheDocument();
  });
});
