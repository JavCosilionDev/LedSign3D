import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Assembly } from "../../domain/entities/Assembly";
import type { PartType } from "../../domain/entities/Part";
import type { Mesh3D } from "../../domain/ports/IGeometryEngine";
import type { AssemblyFit } from "../../domain/value-objects/AssemblyFit";
import { assemblyPlacements, type AssemblyViewMode } from "./assemblyPlacement";
import { toBufferGeometry } from "./threeMeshConversion";
import { readGpuInfo, type GpuInfo } from "./viewerGpu";

/** Colores por tipo de pieza (coherentes con la leyenda del plan: tapa=verde, panel=cian, base=gris). */
const PART_COLORS: Record<PartType, number> = {
  base: 0x5b6b7c,
  tapa: 0x2e8b57,
  "panel-difusor": 0x9fd8ff,
};

const PART_OPACITY: Record<PartType, number> = {
  base: 1,
  tapa: 1,
  // El panel es un difusor: se deja casi opaco para que el borde del rebaje
  // no se pierda detrás de una lámina demasiado transparente.
  "panel-difusor": 0.9,
};

const GRID_COLOR = 0x2a2f3a;
const GRID_COLOR2 = 0x1d2129;
const GRID_MARGIN = 1.3; // la cuadrícula cubre la huella del modelo con ~30 % de margen
const MIN_GRID_SIZE = 40;

const EDGE_COLOR = 0x0b0f14;
const EDGE_OPACITY = 0.55;
const EDGE_THRESHOLD_DEG = 24;

export type ProjectionMode = "perspective" | "orthographic";
export type PartFilter = PartType | "all";
export type SectionAxis = "x" | "y" | "z";

/** Estado del corte por plano de sección. `offset` va de 0 a 1 sobre el modelo. */
export interface SectionState {
  readonly enabled: boolean;
  readonly axis: SectionAxis;
  readonly offset: number;
}

export interface SetAssembliesOptions {
  /**
   * Recentrar la cuadrícula y reencuadrar la cámara. `false` conserva la vista
   * actual; se usa al alternar ensamblado/explosionado.
   */
  readonly refit?: boolean;
}

interface PartView {
  readonly type: PartType;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;
  readonly edges: THREE.LineSegments;
  readonly edgeMaterial: THREE.LineBasicMaterial;
}

/**
 * Gestor de la escena Three.js: renderizador, cámara, iluminación,
 * controles de órbita y sincronización con los ensamblajes del proyecto.
 * El eje Z del modelo (altura) se mapea a Y (arriba) en Three.js.
 *
 * El modelo se centra horizontalmente sobre el origen (centro de la
 * cuadrícula) y la cuadrícula se redimensiona para abarcar toda la huella
 * con margen, justo bajo la base del modelo.
 *
 * Render:
 *  - Solicita la GPU de alto rendimiento al navegador.
 *  - Normales con aristas duras (las ranuras no se suavizan).
 *  - Luces con sombras suaves, tone mapping ACES y entorno IBL.
 *  - Aristas de contorno como guía visual de ranuras y uniones.
 *  - Oclusión ambiental GTAO opcional.
 *  - Cámara perspectiva u ortográfica y plano de sección.
 */
export class ViewerScene {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private perspectiveCamera: THREE.PerspectiveCamera | null = null;
  private orthoCamera: THREE.OrthographicCamera | null = null;
  private camera: THREE.Camera | null = null;
  private controls: OrbitControls | null = null;
  private readonly root = new THREE.Group();
  private grid: THREE.GridHelper | null = null;
  private frameId = 0;
  private resizeObserver: ResizeObserver | null = null;

  private keyLight: THREE.DirectionalLight | null = null;
  private environmentTarget: THREE.WebGLRenderTarget | null = null;

  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private gtaoPass: GTAOPass | null = null;
  private outputPass: OutputPass | null = null;

  private readonly modelBounds = new THREE.Box3();
  private hasModelBounds = false;
  private readonly clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly clipPlanes = [this.clipPlane];

  private partViews: PartView[] = [];
  private projection: ProjectionMode = "perspective";
  private partFilter: PartFilter = "all";
  private edgesVisible = true;
  private ambientOcclusion = true;
  private section: SectionState = { enabled: false, axis: "y", offset: 0.5 };
  private orthoHeight = 100;
  private needsRender = true;
  private gpuInfo: GpuInfo = { name: null, software: false };
  private softwareRenderer = false;

  init(container: HTMLElement): void {
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      stencil: false,
    });
    const renderer = this.renderer;
    this.gpuInfo = readGpuInfo(renderer.getContext());
    this.softwareRenderer = this.gpuInfo.software;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.softwareRenderer ? 1 : 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.localClippingEnabled = true;
    renderer.shadowMap.enabled = !this.softwareRenderer;
    // En Three 0.185 `PCFSoftShadowMap` está obsoleto y se sustituye por PCF
    // con radio 1, que deja bordes duros y escalonados. Usamos PCF explícito
    // con un radio mayor para suavizar la penumbra.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Las sombras solo dependen de la luz y del modelo, no de la cámara: se
    // recalculan al cambiar el modelo/opciones, no en cada frame.
    renderer.shadowMap.autoUpdate = false;
    container.appendChild(renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.environmentIntensity = 0.35;
    this.createEnvironment(renderer);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x1b2430, 0.3));

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.castShadow = !this.softwareRenderer;
    const shadowSize = Math.min(4096, renderer.capabilities.maxTextureSize);
    key.shadow.mapSize.set(shadowSize, shadowSize);
    key.shadow.radius = 4;
    key.shadow.intensity = 0.9;
    key.target.position.set(0, 0, 0);
    this.scene.add(key);
    this.scene.add(key.target);
    this.keyLight = key;

    const fill = new THREE.DirectionalLight(0xbcd4ff, 0.55);
    fill.position.set(180, 90, -140);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffffff, 0.75);
    rim.position.set(40, 60, 240);
    this.scene.add(rim);

    this.grid = createGridHelper(MIN_GRID_SIZE);
    this.scene.add(this.grid);

    const aspect = this.aspectRatio();
    this.perspectiveCamera = new THREE.PerspectiveCamera(45, aspect, 0.1, 4000);
    this.orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 15000);
    this.camera = this.projection === "perspective" ? this.perspectiveCamera : this.orthoCamera;

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.addEventListener("change", () => this.requestRender());

    this.scene.add(this.root);

    this.createComposer(renderer);

    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);

    this.requestRender();
    this.render();
  }

  /** Reemplaza el contenido 3D por los ensamblajes dados, centra el modelo y encuadra la cámara. */
  setAssemblies(
    assemblies: readonly Assembly[],
    fit: AssemblyFit,
    mode: AssemblyViewMode = "assembled",
    options: SetAssembliesOptions = {},
  ): void {
    if (!this.scene) return;
    this.clearRoot();

    // Cada ensamblaje se coloca con el modelo de encaje: la tapa apoya en el
    // suelo y el panel queda al ras (o se separan en modo explosionado). Las
    // mallas conservan las coordenadas del SVG, así que las piezas mantienen
    // su disposición relativa original en XY.
    for (const assembly of assemblies) {
      for (const { part, zOffset } of assemblyPlacements(assembly, fit, mode)) {
        if (!part.mesh) continue;
        this.addPart(part.type, part.mesh, zOffset);
      }
    }

    this.applyPartVisibility();
    this.applySectionMode();

    // Al cambiar solo de vista, la huella en X/Z y el apoyo no cambian: se
    // reutilizan la cuadrícula y la cámara para no perder posición ni zoom.
    if (options.refit !== false) {
      this.centerAndSizeGrid();
    }

    // Las cotas se miden después de centrar la raíz: si se calcularan antes,
    // cámara, sombras, sección y AO usarían una posición obsoleta del modelo.
    this.updateModelBounds();
    if (options.refit !== false) {
      this.frameCamera();
    }

    this.updateShadowCamera();
    this.updateSectionPlane();
    this.updateGtao();
    this.updateGtaoBounds();
    this.markShadowsDirty();
    this.requestRender();
  }

  setEdgesVisible(visible: boolean): void {
    this.edgesVisible = visible;
    this.applyPartVisibility();
    this.requestRender();
  }

  setPartFilter(filter: PartFilter): void {
    this.partFilter = filter;
    this.applyPartVisibility();
    this.markShadowsDirty();
    this.requestRender();
  }

  setAmbientOcclusion(enabled: boolean): void {
    this.ambientOcclusion = enabled;
    this.updateGtao();
    this.requestRender();
  }

  setProjection(mode: ProjectionMode): void {
    if (mode === this.projection) return;
    this.projection = mode;
    if (!this.perspectiveCamera || !this.orthoCamera || !this.controls) return;

    const previous = this.camera;
    const target = this.controls.target.clone();
    const distance = previous ? previous.position.distanceTo(target) : 100;
    this.camera = mode === "perspective" ? this.perspectiveCamera : this.orthoCamera;
    const camera = this.camera;

    if (previous) {
      camera.position.copy(previous.position);
      camera.up.copy(previous.up);
    }
    camera.lookAt(target);

    if (mode === "orthographic") {
      this.applyOrthoFrustum(distance);
    } else {
      const perspective = this.perspectiveCamera;
      perspective.near = Math.max(distance / 1000, 0.01);
      perspective.far = Math.max(distance * 10, 100);
      perspective.aspect = this.aspectRatio();
      perspective.zoom = 1;
      perspective.updateProjectionMatrix();
    }

    this.controls.object = camera;
    this.controls.target.copy(target);
    this.updatePassCamera();
    this.controls.update();
    this.requestRender();
  }

  setSection(section: SectionState): void {
    const modeChanged = section.enabled !== this.section.enabled;
    this.section = {
      enabled: section.enabled,
      axis: section.axis,
      offset: THREE.MathUtils.clamp(section.offset, 0, 1),
    };
    if (modeChanged) this.applySectionMode();
    this.updateSectionPlane();
    this.updateGtao();
    this.markShadowsDirty();
    this.requestRender();
  }

  /** Nombre del renderizador activo, si el navegador lo expone. */
  getGpuName(): string | null {
    return this.gpuInfo.name;
  }

  /** `true` cuando el navegador está renderizando por software. */
  isSoftwareRenderer(): boolean {
    return this.gpuInfo.software;
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId);
    this.resizeObserver?.disconnect();
    this.clearRoot();
    this.disposeGrid();
    this.controls?.dispose();
    this.renderPass?.dispose();
    this.gtaoPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.environmentTarget?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.composer = null;
    this.renderPass = null;
    this.gtaoPass = null;
    this.outputPass = null;
    this.keyLight = null;
    this.environmentTarget = null;
    this.container = null;
  }

  private createEnvironment(renderer: THREE.WebGLRenderer): void {
    if (!this.scene) return;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    room.dispose();
    pmrem.dispose();
  }

  private createComposer(renderer: THREE.WebGLRenderer): void {
    if (!this.scene || !this.camera) return;
    const width = this.container?.clientWidth ?? 1;
    const height = this.container?.clientHeight ?? 1;
    const composer = new EffectComposer(renderer);
    composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    const gtaoPass = new GTAOPass(this.scene, this.camera, width, height);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.9;
    gtaoPass.enabled = false;
    const outputPass = new OutputPass();

    composer.addPass(renderPass);
    composer.addPass(gtaoPass);
    composer.addPass(outputPass);

    this.composer = composer;
    this.renderPass = renderPass;
    this.gtaoPass = gtaoPass;
    this.outputPass = outputPass;
  }

  private addPart(type: PartType, mesh3d: Mesh3D, zOffset: number): void {
    if (!mesh3d) return;
    const geometry = toBufferGeometry(mesh3d);
    const material = new THREE.MeshStandardMaterial({
      color: PART_COLORS[type],
      transparent: PART_OPACITY[type] < 1,
      opacity: PART_OPACITY[type],
      roughness: 0.55,
      metalness: 0.05,
      envMapIntensity: 0.65,
      clipShadows: true,
      side: this.section.enabled ? THREE.DoubleSide : THREE.FrontSide,
    });
    material.clippingPlanes = this.section.enabled ? this.clipPlanes : null;

    const mesh = new THREE.Mesh(geometry, material);
    // Mapear Z (altura del modelo) → Y (arriba) en el mundo de Three.js.
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, zOffset, 0);
    mesh.castShadow = !this.softwareRenderer;
    mesh.receiveShadow = !this.softwareRenderer;

    const edges = createEdges(geometry);
    edges.visible = this.edgesVisible;
    mesh.add(edges);
    this.root.add(mesh);

    this.partViews.push({
      type,
      mesh,
      material,
      edges,
      edgeMaterial: edges.material as THREE.LineBasicMaterial,
    });
  }

  private applyPartVisibility(): void {
    for (const view of this.partViews) {
      const visible = this.partFilter === "all" || this.partFilter === view.type;
      view.mesh.visible = visible;
      view.edges.visible = visible && this.edgesVisible;
    }
  }

  private applySectionMode(): void {
    const planes = this.section.enabled ? this.clipPlanes : null;
    for (const view of this.partViews) {
      view.material.clippingPlanes = planes;
      view.material.side = this.section.enabled ? THREE.DoubleSide : THREE.FrontSide;
      view.material.needsUpdate = true;
      view.edgeMaterial.clippingPlanes = planes;
      view.edgeMaterial.needsUpdate = true;
    }
  }

  private updateSectionPlane(): void {
    if (!this.hasModelBounds) return;
    const size = this.modelBounds.getSize(new THREE.Vector3());
    const min = this.modelBounds.min;
    const t = this.section.offset;
    const point = new THREE.Vector3(
      min.x + (this.section.axis === "x" ? size.x * t : size.x / 2),
      min.y + (this.section.axis === "y" ? size.y * t : size.y / 2),
      min.z + (this.section.axis === "z" ? size.z * t : size.z / 2),
    );
    const normal =
      this.section.axis === "x"
        ? new THREE.Vector3(1, 0, 0)
        : this.section.axis === "y"
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1);
    // La parte visible es la que queda por debajo del plano (lado opuesto a
    // la normal), así el corte deja ver el interior sin mover la cámara.
    this.clipPlane.setFromNormalAndCoplanarPoint(normal, point);
  }

  private updateGtao(): void {
    if (!this.gtaoPass) return;
    this.gtaoPass.enabled =
      this.ambientOcclusion && !this.section.enabled && !this.softwareRenderer;
    this.applyGtaoCamera();
  }

  private applyGtaoCamera(): void {
    if (!this.gtaoPass) return;
    const defines = this.gtaoPass.gtaoMaterial.defines ?? {};
    defines.PERSPECTIVE_CAMERA = this.camera instanceof THREE.PerspectiveCamera ? 1 : 0;
    this.gtaoPass.gtaoMaterial.defines = defines;
    this.gtaoPass.gtaoMaterial.needsUpdate = true;
    if (this.camera) this.gtaoPass.camera = this.camera;
  }

  private updatePassCamera(): void {
    if (this.renderPass && this.camera) this.renderPass.camera = this.camera;
    this.applyGtaoCamera();
  }

  /** Centra el modelo horizontalmente en el origen y dimensiona la cuadrícula a su huella. */
  private centerAndSizeGrid(): void {
    // Se parte de un origen limpio para que el centro medido no dependa del
    // desplazamiento anterior; al cambiar solo de vista no se llama a este
    // método y el centrado se conserva.
    this.root.position.set(0, 0, 0);
    this.root.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Centrar sobre el origen (centro de la cuadrícula) en X y Z; la base
    // permanece en Y (el grid se coloca justo bajo la base).
    this.root.position.set(-center.x, 0, -center.z);

    if (this.root.children.length > 0) {
      const footprint = Math.max(size.x, size.z);
      const gridSize = Math.max(MIN_GRID_SIZE, footprint * GRID_MARGIN);
      const gridY = box.min.y - 0.5;
      this.disposeGrid();
      this.grid = createGridHelper(gridSize);
      this.grid.position.y = gridY;
      this.scene?.add(this.grid);
    }
  }

  private updateModelBounds(): void {
    this.root.updateWorldMatrix(true, false);
    this.modelBounds.setFromObject(this.root);
    this.hasModelBounds = !this.modelBounds.isEmpty();
  }

  private updateShadowCamera(): void {
    if (!this.keyLight || !this.scene || !this.hasModelBounds) return;
    const size = this.modelBounds.getSize(new THREE.Vector3());
    const center = this.modelBounds.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1);
    const direction = new THREE.Vector3(-0.55, 1, -0.35).normalize();
    const distance = maxDim * 2.6;

    this.keyLight.position.copy(center).addScaledVector(direction, distance);
    this.keyLight.target.position.copy(center);
    this.keyLight.target.updateMatrixWorld(true);
    this.keyLight.updateMatrixWorld(true);

    // Encajar el frustum a la caja real del modelo proyectada sobre la luz.
    // Un frustum ajustado da muchos más texels por milímetro en piezas planas,
    // que es donde más se notaban las sombras dentadas dentro de la base.
    const shadowCamera = this.keyLight.shadow.camera;
    shadowCamera.position.copy(this.keyLight.position);
    shadowCamera.lookAt(center);
    shadowCamera.updateMatrixWorld(true);

    const viewMatrix = shadowCamera.matrixWorldInverse;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minDepth = Infinity;
    let maxDepth = -Infinity;

    for (const corner of boxCorners(this.modelBounds)) {
      corner.applyMatrix4(viewMatrix);
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y);
      maxY = Math.max(maxY, corner.y);
      const depth = -corner.z;
      minDepth = Math.min(minDepth, depth);
      maxDepth = Math.max(maxDepth, depth);
    }

    const padding = Math.max(0.5, maxDim * 0.02);
    shadowCamera.left = minX - padding;
    shadowCamera.right = maxX + padding;
    shadowCamera.top = maxY + padding;
    shadowCamera.bottom = minY - padding;
    shadowCamera.near = Math.max(0.1, minDepth - padding);
    shadowCamera.far = Math.max(shadowCamera.near + 0.1, maxDepth + padding);
    shadowCamera.updateProjectionMatrix();

    // El sesgo se escala con la pieza: un valor fijo producía acné en los
    // planos interiores o despegaba la sombra en modelos pequeños.
    this.keyLight.shadow.bias = -0.0001;
    this.keyLight.shadow.normalBias = Math.max(0.02, maxDim * 0.001);
  }

  private updateGtaoBounds(): void {
    if (!this.gtaoPass || !this.hasModelBounds) return;
    const size = this.modelBounds.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1);
    this.gtaoPass.updateGtaoMaterial({
      radius: THREE.MathUtils.clamp(maxDim * 0.02, 0.4, 12),
      distanceExponent: 1.5,
      thickness: THREE.MathUtils.clamp(maxDim * 0.06, 1, 24),
      distanceFallOff: 1,
      scale: 1,
      samples: 16,
    });
    this.gtaoPass.setSceneClipBox(this.modelBounds);
  }

  private markShadowsDirty(): void {
    if (!this.renderer) return;
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled;
    this.requestRender();
  }

  private disposeGrid(): void {
    if (!this.grid) return;
    this.scene?.remove(this.grid);
    this.grid.geometry.dispose();
    const material = this.grid.material as THREE.Material;
    material.dispose();
    this.grid = null;
  }

  private clearRoot(): void {
    for (const view of this.partViews) {
      view.mesh.remove(view.edges);
      view.edges.geometry.dispose();
      view.edgeMaterial.dispose();
      view.mesh.geometry.dispose();
      view.material.dispose();
      this.root.remove(view.mesh);
    }
    this.partViews = [];
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      disposeObject(child);
    }
  }

  private frameCamera(): void {
    if (!this.camera || !this.controls || !this.hasModelBounds) return;
    const center = this.modelBounds.getCenter(new THREE.Vector3());
    const size = this.modelBounds.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1);
    const distance = maxDim * 2.2;

    this.controls.target.copy(center);

    const position = new THREE.Vector3(
      center.x + distance * 0.75,
      center.y + distance * 0.85,
      center.z + distance * 0.95,
    );

    if (this.perspectiveCamera) {
      this.perspectiveCamera.position.copy(position);
      this.perspectiveCamera.near = Math.max(maxDim / 1000, 0.01);
      this.perspectiveCamera.far = Math.max(distance * 10, 100);
      this.perspectiveCamera.aspect = this.aspectRatio();
      this.perspectiveCamera.zoom = 1;
      this.perspectiveCamera.lookAt(center);
      this.perspectiveCamera.updateProjectionMatrix();
    }

    if (this.orthoCamera) {
      this.orthoCamera.position.copy(position);
      this.orthoCamera.near = 0.01;
      this.orthoCamera.far = 15000;
      this.applyOrthoFrustum(distance);
      this.orthoCamera.lookAt(center);
    }

    if (this.camera) {
      this.camera.position.copy(position);
      this.camera.lookAt(center);
    }
    this.controls.update();
  }

  private applyOrthoFrustum(distance: number): void {
    if (!this.orthoCamera) return;
    const fov = this.perspectiveCamera?.fov ?? 45;
    const height = 2 * distance * Math.tan(THREE.MathUtils.degToRad(fov / 2));
    this.orthoHeight = height;
    const halfHeight = height / 2;
    const halfWidth = halfHeight * this.aspectRatio();
    this.orthoCamera.top = halfHeight;
    this.orthoCamera.bottom = -halfHeight;
    this.orthoCamera.left = -halfWidth;
    this.orthoCamera.right = halfWidth;
    this.orthoCamera.zoom = 1;
    this.orthoCamera.updateProjectionMatrix();
  }

  private onResize(): void {
    if (!this.container || !this.renderer) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;

    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);

    if (this.perspectiveCamera) {
      this.perspectiveCamera.aspect = width / height;
      this.perspectiveCamera.updateProjectionMatrix();
    }
    if (this.orthoCamera) {
      this.orthoCamera.top = this.orthoHeight / 2;
      this.orthoCamera.bottom = -this.orthoHeight / 2;
      this.orthoCamera.left = -(this.orthoHeight / 2) * (width / height);
      this.orthoCamera.right = (this.orthoHeight / 2) * (width / height);
      this.orthoCamera.updateProjectionMatrix();
    }

    this.requestRender();
  }

  private aspectRatio(): number {
    if (!this.container) return 1;
    return this.container.clientWidth / Math.max(this.container.clientHeight, 1);
  }

  private requestRender(): void {
    this.needsRender = true;
  }

  private render = (): void => {
    this.frameId = requestAnimationFrame(this.render);
    const controlsChanged = this.controls?.update() ?? false;
    if (!this.needsRender && !controlsChanged) return;
    this.needsRender = false;

    if (!this.renderer || !this.scene || !this.camera) return;
    if (this.gtaoPass?.enabled) {
      this.composer?.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };
}

function createEdges(geometry: THREE.BufferGeometry): THREE.LineSegments {
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, EDGE_THRESHOLD_DEG),
    new THREE.LineBasicMaterial({
      color: EDGE_COLOR,
      transparent: true,
      opacity: EDGE_OPACITY,
      depthWrite: false,
    }),
  );
  edges.renderOrder = 1;
  return edges;
}

function createGridHelper(size: number): THREE.GridHelper {
  const divisions = Math.max(10, Math.min(80, Math.round(size / 10)));
  return new THREE.GridHelper(size, divisions, GRID_COLOR, GRID_COLOR2);
}

/** Ocho esquinas de una caja, para proyectarlas sobre la cámara de sombras. */
function boxCorners(box: THREE.Box3): THREE.Vector3[] {
  const { min, max } = box;
  return [
    new THREE.Vector3(min.x, min.y, min.z),
    new THREE.Vector3(max.x, min.y, min.z),
    new THREE.Vector3(min.x, max.y, min.z),
    new THREE.Vector3(max.x, max.y, min.z),
    new THREE.Vector3(min.x, min.y, max.z),
    new THREE.Vector3(max.x, min.y, max.z),
    new THREE.Vector3(min.x, max.y, max.z),
    new THREE.Vector3(max.x, max.y, max.z),
  ];
}

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) material.dispose();
    }
  });
}
