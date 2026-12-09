# LEDSign3D

Convierte un **SVG monocromático** en modelos 3D (STL) listos para **impresión 3D**,
para construir letreros LED tipo "letra canal". Por cada forma del SVG se generan
tres piezas con encastres tipo "click":

- **Base** — bandeja inferior que aloja la tira LED (hueca por dentro, suelo cerrado).
- **Tapa** — canal con rebaje superior y labio inferior que encastra en la base.
- **Panel difusor** — lámina plana (transparente en uso) que encastra en la tapa.

![Arquitectura](https://img.shields.io/badge/architecture-clean--layers-4f8cff)
![License](https://img.shields.io/badge/license-MIT-green)
![Tests](https://img.shields.io/badge/tests-passing-blue)

## Características (v0.1)

- Carga de SVG por arrastrar-soltar (límite 10 MB, sanitizado contra XSS).
- Parseo de shapes y paths con curvas (Bézier/arcos), transformaciones, `viewBox`,
  `<svg>` anidado y agujeros con `fill-rule` **even-odd** y **nonzero**
  (default even-odd). Respeta `fill`, `fill-rule`, `fill-opacity`, `opacity`,
  `display` y `visibility`, incluida la herencia desde grupos.
- Límites de entrada para SVG adversariales (elementos, vértices, profundidad y
  comandos por path) con mensajes claros.
- **Configurar SVG**: ajusta el tamaño máximo del letrero (dimensión más larga,
  mínimo 100 mm). Un SVG pequeño se escala automáticamente para ser imprimible,
  pero el tamaño elegido nunca se modifica en silencio. El tamaño resultante se
  muestra en tiempo real.
- **Generación manual**: carga el SVG, ajusta los parámetros y pulsa **Generar**.
  Ni cargar el SVG ni cambiar parámetros regeneran el modelo por su cuenta.
- **13 parámetros editables** (espesores, alturas, tolerancias y holgura) con
  valores por defecto y advertencias de consistencia geométrica.
- **Vista 3D en tiempo real** (Three.js + OrbitControls) del ensamblaje completo,
  con cuadrícula adaptativa al tamaño del modelo y centrado automático.
  Modos **Ensamblado** (encaje real: tapa apoyada en el suelo y panel al ras) y
  **Explosionado** (inspección de las tres piezas).
- Generación de geometría en un **Web Worker** (no bloquea la UI), con Manifold
  (WASM) para extrusión/booleanos y cavalier-contours para offset 2D. Coalescing
  de solicitudes, timeout con mensaje claro y caché de piezas por contorno y
  configuración.
- Exportación **STL** (binario o ASCII) por pieza, organizada en un ZIP con
  subcarpetas `base/`, `tapa/` y `panel-difusor/`.
- 100% cliente-side: sin servidor, sin envío de datos.

> v0.1 solo exporta **STL** (impresión 3D). El corte láser / DXF queda pospuesto
> (ver [ADR-0005](docs/adr/0005-exportacion-stl-zip.md)).

## Requisitos

- Node.js **20+** y npm.
- Navegador moderno con WebGL2 (Chrome 110+, Firefox 115+, Edge 110+).

## Instalación y uso

```bash
npm install
npm run dev
```

Abre `http://localhost:5173`, arrastra un SVG monocromático, ajusta los
parámetros y pulsa **Generar** para crear el modelo. La vista 3D se actualiza al
generar; después pulsa **Exportar ZIP** para descargar los STL organizados.

## Desarrollo

```bash
npm run dev          # servidor de desarrollo (HMR)
npm test             # tests unitarios e integración (Vitest)
npm run test:watch   # modo watch
npm run test:coverage # cobertura (umbrales: >=80 % stmts/lines, >=75 % branches)
npm run test:e2e     # tests end-to-end (Playwright; construye y sirve la app)
npm run typecheck    # TypeScript estricto (app + configs de Node)
npm run lint         # ESLint (flat config)
npm run format:check # comprueba el formato con Prettier
npm run build        # build de producción
npm run check:bundle # presupuesto de bundle gzip (requiere build)
npm run preview      # sirve el build local
```

Benchmark manual de generación (1, 10 y 100 contornos):

```powershell
$env:RUN_BENCHMARK="1"; npx vitest run src/infrastructure/geometry/benchmark.test.ts
```

En bash: `RUN_BENCHMARK=1 npx vitest run src/infrastructure/geometry/benchmark.test.ts`.

> Los tests e2e requieren Chromium de Playwright:
> `npx playwright install chromium`.

### Pre-commit

Husky + lint-staged formatean y lintan los archivos modificados antes de cada
commit.

## Arquitectura

Monolito modular en capas (Clean Architecture), 100% cliente-side. El dominio y
la aplicación **no** dependen de Three.js ni del DOM, lo que permite testear la
geometría en Node.

```
src/
├── domain/                # Entidades, value-objects y puertos (interfaces)
│   ├── entities/          # Contour, Part, Assembly
│   ├── value-objects/     # ProjectSettings (13 parámetros), AssemblyFit, Polygon2D, GeometryUtils
│   └── ports/             # IOffsetService, IGeometryEngine, ISvgParser, IGeometryGateway…
├── application/           # Casos de uso
│   ├── use-cases/         # ParseSvg, BuildAssembliesFromContours, ExportStlZip
│   └── ports/             # IGeometryGateway
├── infrastructure/        # Implementaciones concretas
│   ├── svg-parser/        # SvgSanitizer (DOMPurify), SvgParser, contourBuilder, Matrix2D
│   ├── geometry/          # ManifoldEngine, cavalierContoursOffsetService, GeometryPipeline, partBuilders
│   ├── exporters/         # StlExporter, JsZipZipExporter
│   └── workers/           # geometry.worker.ts, GeometryWorkerGateway
└── ui/                    # React + Zustand + Three.js
    ├── components/        # FileDrop, ParameterPanel, ExportPanel, SvgPreview2D
    ├── state/             # settingsStore, projectStore, useModelPipeline
    ├── three-viewer/      # ViewerScene, Viewer (toggle ensamblado/explosionado), assemblyPlacement
    └── utils/             # download
```

### Flujo de datos

```
SVG → sanitizar/parsear (hilo principal) → Contour[]
   → Worker (offset + extrusión + booleanos) → Assembly[] (Mesh3D)
   → Store Zustand → Visor 3D y Exportación ZIP
```

### Decisiones de arquitectura

Los ADRs documentan las decisiones importantes:

| ADR                                                      | Decisión                                                 |
| -------------------------------------------------------- | -------------------------------------------------------- |
| [0001](docs/adr/0001-libreria-offset-2d-cavalier.md)     | Offset 2D con cavalier-contours-js (migrable a Clipper2) |
| [0002](docs/adr/0002-motor-geometria-manifold.md)        | Motor 3D con manifold-3d (WASM)                          |
| [0003](docs/adr/0003-modelo-datos-neutral-y-muestreo.md) | Modelo de datos neutral (polilíneas) y muestreo de arcos |
| [0004](docs/adr/0004-web-worker-y-wasm.md)               | Parseo en hilo principal + geometría en worker           |
| [0005](docs/adr/0005-exportacion-stl-zip.md)             | Exportación v0.1 solo STL + ZIP                          |
| [0006](docs/adr/0006-visor-threejs.md)                   | Visor Three.js y ensamblaje apilado                      |
| [0007](docs/adr/0007-tamano-svg-y-vista-centrada.md)     | Tamaño del letrero (Configurar SVG) y vista centrada     |
| [0008](docs/adr/0008-encaje-tapa-suelo-guia-central.md)  | Encaje tapa-suelo, guía central y vistas 3D              |

El estado de las correcciones pendientes y su prioridad se mantiene en el
[Plan de corrección](docs/plan-de-correccion.md).

## Stack

- **Lenguaje / Build:** TypeScript (estricto) + Vite
- **UI / Estado:** React 18 + Zustand
- **3D:** Three.js + OrbitControls (WebGL2)
- **Geometría:** manifold-3d (WASM) + cavalier-contours-js (offset)
- **SVG:** DOMPurify (sanitización) + DOMParser
- **Exportación:** STL propio + JSZip (carga bajo demanda)
- **Testing:** Vitest + @testing-library/react + Playwright
- **Calidad:** ESLint + Prettier + Husky + lint-staged

### Limitaciones conocidas del parser SVG

- `<text>`, `<use>`, `<image>` y `<foreignObject>` se ignoran (no generan
  geometría). El sanitizador elimina referencias externas.
- Un único subcamino `nonzero` auto-intersectado se trata como polígono simple;
  no se descompone en regiones disjuntas.
- El `viewBox` raíz se normaliza a sus propias unidades: el tamaño físico lo fija
  el parámetro _Configurar SVG_, no los atributos `width`/`height` de la raíz.

## Roadmap

- **v0.2+:** exportación DXF/corte láser, editor de texto tipográfico,
  calibración empírica de encastres, más materiales y tipos de pieza.

## Licencia

MIT — ver [LICENSE](LICENSE).

## Contribuir

Ver [CONTRIBUTING.md](CONTRIBUTING.md).
