import { describe, it, expect, vi } from "vitest";
import JSZip from "jszip";
import { ExportStlZip } from "./ExportStlZip";
import { StlExporter } from "../../infrastructure/exporters/StlExporter";
import { JsZipZipExporter } from "../../infrastructure/exporters/JsZipZipExporter";
import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";

/** Tetraedro cerrado y válido para exportar. */
function mesh(): Mesh3D {
  return {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
    volume: 1 / 6,
    triangleCount: 4,
  };
}

function assemblyWith(partMesh: Mesh3D): Assembly {
  return {
    contourId: "contour-1",
    base: { type: "base", contourId: "contour-1", mesh: partMesh },
  };
}

const contours: Contour[] = [
  {
    id: "contour-1",
    name: "forma-1",
    outer: { isClosed: true, points: [{ x: 0, y: 0 }] },
    holes: [],
    boundingBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  },
];

const assemblies: Assembly[] = [
  {
    contourId: "contour-1",
    base: { type: "base", contourId: "contour-1", mesh: mesh() },
    tapa: { type: "tapa", contourId: "contour-1", mesh: mesh() },
    panelDifusor: { type: "panel-difusor", contourId: "contour-1", mesh: mesh() },
  },
];

describe("ExportStlZip", () => {
  const exporter = new ExportStlZip({
    stl: new StlExporter(),
    zip: new JsZipZipExporter(),
  });

  it("genera un ZIP con las tres subcarpetas por tipo", async () => {
    const blob = await exporter.execute(contours, assemblies);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);

    expect(paths).toEqual(
      expect.arrayContaining(["base/forma-1.stl", "tapa/forma-1.stl", "panel-difusor/forma-1.stl"]),
    );
    // Contenido STL binario: tamaño mínimo 84 + 50 por triángulo.
    const stl = await zip.file("base/forma-1.stl")!.async("arraybuffer");
    expect(stl.byteLength).toBe(84 + 50 * 4);
  });

  it("exporta en ASCII si se solicita", async () => {
    const blob = await exporter.execute(contours, assemblies, { format: "ascii" });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const text = await zip.file("tapa/forma-1.stl")!.async("text");
    expect(text).toContain("solid forma-1_tapa");
  });

  it("incluye LEEME.txt con la altura de cambio de filamento del borde", async () => {
    const settings = ProjectSettings.create()
      .set("svgSoloBorde", 1)
      .set("alturaBordeDifusor", 1)
      .set("espesorPanelDifusor", 3)
      .toJSON();

    const blob = await exporter.execute(contours, assemblies, { settings });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const readme = await zip.file("LEEME.txt")!.async("text");

    expect(readme).toContain("DIFUSOR A DOS COLORES (SIN AMS)");
    expect(readme).toContain("Cambia al filamento del borde");
    expect(readme).toContain("2.00 mm");
    expect(readme).toContain("5 capas de 0.2 mm");
  });

  it("lanza error si no hay piezas con malla", async () => {
    await expect(exporter.execute(contours, [{ contourId: "contour-1" }])).rejects.toThrow(
      /No hay piezas/,
    );
  });

  it("rechaza una pieza no watertight antes de crear el ZIP", async () => {
    const zip = { createZip: vi.fn(async () => new Blob(["zip"])) };
    const guarded = new ExportStlZip({ stl: new StlExporter(), zip });
    const closed = mesh();
    const open: Mesh3D = {
      ...closed,
      triangles: closed.triangles.slice(0, 9),
      triangleCount: 3,
    };

    await expect(guarded.execute(contours, [assemblyWith(open)])).rejects.toThrow(
      /base\/forma-1.*arista/i,
    );
    expect(zip.createZip).not.toHaveBeenCalled();
  });

  it("rechaza una pieza vacía antes de crear el ZIP", async () => {
    const zip = { createZip: vi.fn(async () => new Blob(["zip"])) };
    const guarded = new ExportStlZip({ stl: new StlExporter(), zip });
    const empty: Mesh3D = {
      vertices: new Float32Array(),
      triangles: new Uint32Array(),
      volume: 0,
      triangleCount: 0,
    };

    await expect(guarded.execute(contours, [assemblyWith(empty)])).rejects.toThrow(/vac[ií]a/i);
    expect(zip.createZip).not.toHaveBeenCalled();
  });
});
