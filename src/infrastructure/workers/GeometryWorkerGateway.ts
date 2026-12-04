import type { Assembly } from "../../domain/entities/Assembly";
import type { Contour } from "../../domain/entities/Contour";
import type { ProjectSettings } from "../../domain/value-objects/ProjectSettings";
import type { IGeometryGateway } from "../../application/ports/IGeometryGateway";
import type { WorkerRequest, WorkerResponse } from "./geometryWorkerCore";

interface PendingGeneration {
  readonly request: WorkerRequest;
  readonly resolve: (assemblies: Assembly[]) => void;
  readonly reject: (err: Error) => void;
}

/**
 * Tiempo máximo de una generación antes de descartar el worker y limpiar la
 * cola. Los SVG con muchas formas o paredes estrechas pueden tardar bastante;
 * 120 s deja margen sin bloquear indefinidamente la UI.
 */
export const DEFAULT_GENERATION_TIMEOUT_MS = 120_000;

/**
 * Implementación de IGeometryGateway mediante un Web Worker de módulo.
 *
 * Envía los contornos (ya parseados en el hilo principal) y la configuración;
 * recibe los ensamblajes con las mallas transferidas por ArrayBuffer.
 *
 * Coalescing: solo hay una generación en vuelo. Las solicitudes que llegan
 * mientras tanto no se envían al worker; se conserva únicamente la última y las
 * anteriores se rechazan. Así, mover un slider no acumula trabajos obsoletos ni
 * retrasa la configuración más reciente.
 *
 * Timeout: si una generación excede el límite, se termina el worker y se
 * rechazan todas las solicitudes pendientes con un mensaje claro. No es posible
 * interrumpir Manifold a mitad de cálculo; terminar el worker es la única
 * cancelación real disponible y deja el sistema en un estado limpio.
 *
 * El worker se crea de forma DIFERIDA (en la primera generación) y `dispose()`
 * lo libera y lo deja en `null`. Así, el doble montaje de React StrictMode en
 * desarrollo (montar → desmontar → montar, que invoca `dispose()` durante el
 * desmontaje simulado) no deja al gateway apuntando a un worker ya terminado.
 * La factoría de worker es inyectable para poder testear el transporte.
 */
export class GeometryWorkerGateway implements IGeometryGateway {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingGeneration>();
  private inFlightId: number | null = null;
  private queuedId: number | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly createWorker: () => Worker = defaultWorkerFactory,
    private readonly timeoutMs: number = DEFAULT_GENERATION_TIMEOUT_MS,
  ) {}

  generateAssemblies(contours: readonly Contour[], settings: ProjectSettings): Promise<Assembly[]> {
    this.ensureWorker();
    const id = this.nextId++;
    const request: WorkerRequest = {
      id,
      type: "generate",
      contours,
      settings: settings.toJSON(),
    };
    return new Promise<Assembly[]>((resolve, reject) => {
      this.pending.set(id, { request, resolve, reject });

      if (this.inFlightId === null) {
        this.post(id);
        return;
      }

      // Latest wins: se descarta la espera anterior y se conserva esta.
      if (this.queuedId !== null) {
        const superseded = this.pending.get(this.queuedId);
        this.pending.delete(this.queuedId);
        superseded?.reject(new Error("Solicitud de geometría reemplazada por una más reciente"));
      }
      this.queuedId = id;
    });
  }

  dispose(): void {
    this.clearTimeout();
    this.worker?.terminate();
    this.worker = null;
    this.inFlightId = null;
    this.queuedId = null;
    this.rejectAll(new Error("Worker finalizado"));
  }

  private post(id: number): void {
    const entry = this.pending.get(id);
    if (!entry || !this.worker) return;
    this.inFlightId = id;
    this.worker.postMessage(entry.request);
    this.startTimeout();
  }

  private startTimeout(): void {
    this.clearTimeout();
    this.timeout = setTimeout(() => this.onTimeout(), this.timeoutMs);
  }

  private clearTimeout(): void {
    if (this.timeout === null) return;
    globalThis.clearTimeout(this.timeout);
    this.timeout = null;
  }

  private onTimeout(): void {
    this.timeout = null;
    const limit =
      this.timeoutMs >= 1000 ? `${Math.round(this.timeoutMs / 1000)} s` : `${this.timeoutMs} ms`;
    const message = `La generación de geometría superó el límite de ${limit}`;
    this.worker?.terminate();
    this.worker = null;
    this.inFlightId = null;
    this.queuedId = null;
    this.rejectAll(new Error(message));
  }

  /** Envía la solicitud en cola cuando el worker queda libre. */
  private pump(): void {
    if (this.inFlightId !== null || this.queuedId === null) return;
    const id = this.queuedId;
    this.queuedId = null;
    this.post(id);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = this.createWorker();
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.clearTimeout();
      this.pending.delete(msg.id);
      if (this.inFlightId === msg.id) this.inFlightId = null;
      if (msg.type === "result") {
        entry.resolve(msg.assemblies);
      } else {
        entry.reject(new Error(msg.error));
      }
      this.pump();
    };
    worker.onerror = (event) => {
      this.clearTimeout();
      this.inFlightId = null;
      this.queuedId = null;
      this.rejectAll(new Error(event.message || "Error en el worker de geometría"));
    };

    this.worker = worker;
    return worker;
  }

  private rejectAll(err: Error): void {
    for (const entry of this.pending.values()) entry.reject(err);
    this.pending.clear();
  }
}

function defaultWorkerFactory(): Worker {
  return new Worker(new URL("./geometry.worker.ts", import.meta.url), {
    type: "module",
  });
}
