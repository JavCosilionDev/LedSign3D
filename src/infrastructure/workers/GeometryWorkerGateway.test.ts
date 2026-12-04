import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { DEFAULT_GENERATION_TIMEOUT_MS, GeometryWorkerGateway } from "./GeometryWorkerGateway";
import { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import type { Contour } from "../../domain/entities/Contour";
import type { Assembly } from "../../domain/entities/Assembly";

class FakeWorker {
  onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  posted: unknown[] = [];
  terminated = false;

  postMessage(data: unknown): void {
    this.posted.push(data);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const contour: Contour = {
  id: "c1",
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

function respond(
  worker: FakeWorker,
  payload: { id: number; type: "result" | "error"; assemblies?: Assembly[]; error?: string },
): void {
  worker.onmessage?.({ data: payload } as MessageEvent<unknown>);
}

describe("GeometryWorkerGateway", () => {
  let worker: FakeWorker;
  let createWorker: () => Worker;
  let gateway: GeometryWorkerGateway;

  beforeEach(() => {
    worker = new FakeWorker();
    createWorker = () => worker as unknown as Worker;
    gateway = new GeometryWorkerGateway(createWorker);
  });

  it("no crea el worker hasta la primera generación", () => {
    expect(worker.posted).toHaveLength(0);
  });

  it("usa un límite amplio para geometrías complejas", () => {
    expect(DEFAULT_GENERATION_TIMEOUT_MS).toBeGreaterThanOrEqual(120_000);
  });

  it("envía la solicitud de generación con la configuración serializada", () => {
    const settings = ProjectSettings.create();
    void gateway.generateAssemblies([contour], settings);

    expect(worker.posted).toHaveLength(1);
    expect(worker.posted[0]).toMatchObject({ id: 1, type: "generate", contours: [contour] });
    expect((worker.posted[0] as { settings: Record<string, number> }).settings).toEqual(
      settings.toJSON(),
    );
  });

  it("resuelve con los ensamblajes al recibir un resultado", async () => {
    const promise = gateway.generateAssemblies([contour], ProjectSettings.create());
    const assemblies: Assembly[] = [{ contourId: "c1" }];
    respond(worker, { id: 1, type: "result", assemblies });

    await expect(promise).resolves.toEqual(assemblies);
  });

  it("rechaza con el mensaje de error del worker", async () => {
    const promise = gateway.generateAssemblies([contour], ProjectSettings.create());
    respond(worker, { id: 1, type: "error", error: "boom" });

    await expect(promise).rejects.toThrow("boom");
  });

  it("rechaza las solicitudes pendientes ante un error no capturado del worker", async () => {
    const promise = gateway.generateAssemblies([contour], ProjectSettings.create());
    worker.onerror?.(new Event("error"));
    await expect(promise).rejects.toThrow();
  });

  it("termina el worker al hacer dispose", async () => {
    const promise = gateway.generateAssemblies([contour], ProjectSettings.create());
    gateway.dispose();
    expect(worker.terminated).toBe(true);
    await expect(promise).rejects.toThrow();
  });

  it("serializa las generaciones y solo conserva la última pendiente", async () => {
    const settings = ProjectSettings.create();
    const first = gateway.generateAssemblies([contour], settings);
    expect(worker.posted).toHaveLength(1);

    const superseded = gateway.generateAssemblies([contour], settings);
    expect(worker.posted).toHaveLength(1);

    const latest = gateway.generateAssemblies([contour], settings);
    expect(worker.posted).toHaveLength(1);
    await expect(superseded).rejects.toThrow(/reemplaz/i);

    respond(worker, { id: 1, type: "result", assemblies: [{ contourId: "a" }] });
    await expect(first).resolves.toEqual([{ contourId: "a" }]);

    // Al terminar la generación en vuelo se envía solo la última pendiente.
    expect(worker.posted).toHaveLength(2);
    expect(worker.posted[1]).toMatchObject({ id: 3 });

    respond(worker, { id: 3, type: "result", assemblies: [{ contourId: "c" }] });
    await expect(latest).resolves.toEqual([{ contourId: "c" }]);
  });

  it("dispose rechaza también la solicitud en cola", async () => {
    const settings = ProjectSettings.create();
    const inFlight = gateway.generateAssemblies([contour], settings);
    const queued = gateway.generateAssemblies([contour], settings);

    gateway.dispose();

    await expect(inFlight).rejects.toThrow();
    await expect(queued).rejects.toThrow();
    expect(worker.terminated).toBe(true);
    expect(worker.posted).toHaveLength(1);
  });

  it("recrea el worker tras dispose (doble montaje de StrictMode)", async () => {
    // Primer uso crea el worker; dispose lo termina (simula el desmontaje).
    const first = gateway.generateAssemblies([contour], ProjectSettings.create());
    gateway.dispose();
    await expect(first).rejects.toThrow();

    // La siguiente generación debe recrear el worker y responder con normalidad.
    const second = gateway.generateAssemblies([contour], ProjectSettings.create());
    respond(worker, { id: 2, type: "result", assemblies: [{ contourId: "c1" }] });
    await expect(second).resolves.toEqual([{ contourId: "c1" }]);
    expect(worker.posted).toHaveLength(2);
  });

  describe("timeout", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("rechaza y limpia la cola si una generación excede el límite", async () => {
      const timed = new GeometryWorkerGateway(() => worker as unknown as Worker, 50);
      const inFlight = timed.generateAssemblies([contour], ProjectSettings.create());
      const queued = timed.generateAssemblies([contour], ProjectSettings.create());

      vi.advanceTimersByTime(50);

      await expect(inFlight).rejects.toThrow(/límite de 50 ms/i);
      await expect(queued).rejects.toThrow(/límite de 50 ms/i);
      expect(worker.terminated).toBe(true);
      expect(worker.posted).toHaveLength(1);
    });

    it("cancela el temporizador cuando llega el resultado", async () => {
      const timed = new GeometryWorkerGateway(() => worker as unknown as Worker, 50);
      const promise = timed.generateAssemblies([contour], ProjectSettings.create());

      respond(worker, { id: 1, type: "result", assemblies: [{ contourId: "c1" }] });
      await expect(promise).resolves.toEqual([{ contourId: "c1" }]);

      vi.advanceTimersByTime(100);
      expect(worker.terminated).toBe(false);
    });

    it("vuelve a aceptar generaciones tras un timeout", async () => {
      const timed = new GeometryWorkerGateway(() => worker as unknown as Worker, 50);
      const first = timed.generateAssemblies([contour], ProjectSettings.create());
      vi.advanceTimersByTime(50);
      await expect(first).rejects.toThrow(/límite/i);

      const second = timed.generateAssemblies([contour], ProjectSettings.create());
      respond(worker, { id: 2, type: "result", assemblies: [{ contourId: "c2" }] });

      await expect(second).resolves.toEqual([{ contourId: "c2" }]);
      expect(worker.posted).toHaveLength(2);
    });
  });
});
