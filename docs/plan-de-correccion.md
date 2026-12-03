# Plan de corrección — LEDSign3D

> Revisión del plan original (2026-12-02), sobre el estado del repositorio en el
> commit `d12f7e4`. Este documento sustituye la lista inicial de correcciones:
> conserva sus fases, pero distingue lo ya implementado de lo pendiente y
> actualiza las preguntas abiertas con las decisiones tomadas.
>
> Las decisiones de encaje están en
> [ADR-0008](adr/0008-encaje-tapa-suelo-guia-central.md).

## Leyenda

- **Hecho:** implementado y cubierto por tests.
- **Parcial:** hay una base funcional, pero falta el alcance descrito.
- **Pendiente:** no implementado.

## Estado actual

| Indicador        | Valor                                                      |
| ---------------- | ---------------------------------------------------------- |
| Tests unitarios  | 249 verdes + 1 benchmark omitido (43 archivos)             |
| Tests e2e        | 10 verdes                                                  |
| Lint / typecheck | Verdes                                                     |
| Build            | Verde                                                      |
| Bundle (gzip)    | 273.8 KB JS / 2.0 KB CSS (presupuesto 512/32 KB)           |
| Modelo de encaje | `AssemblyFit` como fuente única (ADR-0008)                 |
| Worker           | Coalescing latest-wins, timeout y caché de piezas          |
| Exportación      | Bloqueada por configuración distinta o malla no watertight |

**Lectura rápida:** la Fase 0 está cerrada y su criterio de aceptación se
cumple. El único punto marcado como parcial es la cancelación cooperativa, que
se dejó fuera de forma consciente (coalescing + descarte). La Fase 1 está
cerrada salvo el cupón físico, que es una validación manual de impresión. Las
Fases 2 y 3 están cerradas; en la Fase 3 se descartó el LOD porque el benchmark
(100 contornos < 1 s) no lo justifica.

---

## Fase 0 — Contención

### 0.1 Versionado y single-flight de generaciones — **Parcial**

Archivos: `useModelPipeline.ts`, `GeometryWorkerGateway.ts`,
`geometry.worker.ts`, `geometryWorkerCore.ts`.

Hecho:

- `requestId` monotónico en `useModelPipeline`: un resultado viejo no puede
  pisar al nuevo.
- `GeometryWorkerGateway` mantiene **una sola generación en vuelo** y conserva
  únicamente la **última** solicitud pendiente. Las intermedias se rechazan con
  un mensaje claro.
- Tests: respuesta fuera de orden y coalescing con solicitudes encoladas.

Decisiones:

- **No se añade hash de entrada.** El `requestId` ya identifica la generación y
  `settingsValuesEqual` cubre la comparación de configuración. Un hash añadiría
  estado duplicado sin mejorar la corrección.
- **No se implementa cancelación cooperativa ahora.** Un Web Worker no se puede
  interrumpir a mitad de un cálculo de Manifold. Coalescing + descarte de
  resultados obsoletos evita el backlog; cancelar de verdad exigiría terminar y
  recrear el worker (recarga el WASM) o propagar un token por contorno con
  cambios invasivos en la geometría. Se pospone hasta medir el coste real.

Pendiente si se necesita cancelación real:

- [ ] Token de cancelación por contorno en `BuildAssembliesFromContours` y
      comprobación entre piezas/contornos.
- [ ] O terminación controlada del worker con recreación perezosa y promesa de
      init cacheada (ver Fase 3).

### 0.2 Bloquear exportación con cambios pendientes — **Hecho**

Archivos: `ExportPanel.tsx`, `projectStore.ts`, `useModelPipeline.ts`,
`ProjectSettings.ts`.

Hecho:

- `projectStore` guarda `geometrySettings` junto con las mallas.
- `ExportPanel` compara `geometrySettings` con la configuración visible y
  deshabilita la descarga mientras no coincidan (incluye el debounce).
- La comparación es síncrona por derivación (`settingsValuesEqual`), sin un flag
  `dirty` adicional que pudiera desincronizarse.
- Test: exportación deshabilitada tras cambiar un parámetro.

### 0.3 Limpiar estado/errores — **Hecho**

Archivos: `projectStore.ts`, `useModelPipeline.ts`, `Viewer.tsx`.

Hecho:

- Al cargar un SVG se limpian contornos, mallas, `geometrySettings` y error.
- En éxito se limpia el error; en fallo siempre hay mensaje.
- `setAssemblies` con `[]` pasa a `error` con mensaje.
- `setContours` con `[]` pasa a `error` si no había uno.
- `Viewer` muestra el error y el estado de generación.
- Tests: transiciones de estado en `stores.test.ts`.

### 0.4 FileDrop y descarga — **Hecho**

Archivos: `FileDrop.tsx`, `FileDrop.test.tsx`, `download.ts`,
`download.test.ts`, `styles.css`.

Problema: el `<input type="file">` vivía dentro del `div` que llama a
`input.click()`; el click del input burbujeaba y volvía a abrir el diálogo.
Además, `downloadBlob` revocaba el object URL en el mismo tick del click.

Hecho:

- El input salió del área clicable (hermano del `div`, oculto con
  `.filedrop-input`). El click de la zona abre un único diálogo.
- `downloadBlob` revoca el object URL en `setTimeout(…, 0)`, después de
  `anchor.remove()`, para que el navegador consuma la URL.
- Tests: click en la zona = un solo `input.click()`; click nacido en el input
  no reabre el diálogo; `downloadBlob` crea un object URL, no lo revoca en el
  mismo tick y lo revoca exactamente una vez.

### 0.5 Quitar Bootstrap CDN — **Hecho**

Archivo: `index.html`, `styles.css`, `e2e/app.spec.ts`.

Hecho:

- Eliminados el CSS y el JS de Bootstrap 5.3.8 de `cdn.jsdelivr.net`; no queda
  ningún recurso externo en `index.html`.
- Añadido un reset mínimo (`button`, `input`, `select`, `textarea`
  heredan tipografía; `line-height` base) para conservar la apariencia que
  aportaba Bootstrap.
- e2e nuevo: intercepta todas las peticiones, aborta las externas y exige que
  la lista quede vacía al cargar la app.

### 0.6 Fallback WebGL y error boundary — **Hecho**

Archivos: `webglSupport.ts`, `webglSupport.test.ts`, `Viewer.tsx`,
`Viewer.test.tsx`, `ErrorBoundary.tsx`, `ErrorBoundary.test.tsx`, `App.tsx`.

Hecho:

- `isWebGLAvailable()` comprueba WebGL2 y, como alternativa, WebGL1; devuelve
  `false` si crear el contexto lanza.
- El `Viewer` evalúa la capacidad una sola vez al montar. Sin WebGL muestra un
  mensaje claro y no instancia la escena.
- Si `ViewerScene.init` falla pese a la comprobación, se libera la escena y el
  error se propaga al `ErrorBoundary`, que muestra el fallback sin tumbar la
  carga, los parámetros ni la exportación.
- Tests: detección de WebGL2/WebGL1/sin contexto/excepción; mensaje sin WebGL;
  renderer que lanza con `dispose()` y fallback visible; hijos normales
  renderizados sin error.

### 0.7 Tests de regresión de Fase 0 — **Hecho**

Hecho:

- Resultado de generación anterior ignorado (`useModelPipeline.test.tsx`).
- Exportación bloqueada con configuración distinta (`ExportPanel.test.tsx`).
- Transiciones de estado y limpieza (`stores.test.ts`).
- Un solo diálogo en FileDrop (`FileDrop.test.tsx`).
- Revocación diferida del object URL (`download.test.ts`).
- Ausencia de peticiones externas (`e2e/app.spec.ts`).
- Fallback WebGL y error boundary (`Viewer.test.tsx`,
  `ErrorBoundary.test.tsx`).

### Criterio de aceptación Fase 0

- Tests nuevos verdes y los 176 anteriores sin regresión: **187 unitarios**.
- `typecheck`, `lint`, `format:check`, `test`, `build` y **9 e2e** verdes.
- El visor nunca muestra geometría de una versión anterior.
- Exportar durante el debounce está bloqueado.
- El click de FileDrop abre un solo diálogo.
- No hay peticiones a `cdn.jsdelivr.net` ni a ningún host externo.

---

## Fase 1 — Modelo geométrico

### 1.1 Fit spec único — **Hecho**

Archivo: `src/domain/value-objects/AssemblyFit.ts` (+ 11 tests).

Hecho:

- `computeAssemblyFit(settings)` centraliza cotas, Z, holguras y validaciones.
- `issues` con severidad `warning`/`error` y `assertValid()`.
- Builders, visor y `assemblyWarnings` consumen el mismo modelo.
- Los valores por defecto son un encaje válido y no generan advertencia.

Decisiones vigentes:

- La tapa apoya en el **suelo** de la base.
- La pared de la tapa rodea la **guía central**; el labio es la parte baja de
  esa misma pared.
- Holgura **centrada**: 0.5 mm por lado (`holgura`).
- Pared superior aliviada 0.5 mm respecto del labio (ajuste en el labio).
- Panel **a ras**, con 0.2 mm de holgura y 0.3 mm de apoyo; borde del rebaje
  0.2–1.0 mm derivado del espesor de pared.
- Z: base `0`, tapa `1.5`, panel `38.5`; explosionado con gap de 12 mm.

### 1.2 Refactorizar builders — **Hecho**

Archivos: `tapaBuilder.ts`, `panelDifusorBuilder.ts`, `baseBuilder.ts`,
`GeometryPipeline.ts`, `partBuilders.test.ts`.

Hecho:

- Base: suelo + pared exterior + guía central.
- Tapa: labio inferior + pared superior aliviada + rebaje superior.
- Panel: lámina al ras, menor que el rebaje.
- Tests de cotas y de volumen derivados del fit spec (labio, alivio, rebaje,
  guía y pared exterior).

### 1.3 Panel/pocket y casos límite — **Hecho**

Hecho:

- El panel es menor que la abertura y queda retenido por un borde.
- Holgura repartida y validada.
- `panelTolerance >= wallThickness` y `panelThickness >= upperHeight` producen
  error de validación con mensaje, no geometría silenciosamente inválida.
- Tests de errores en `AssemblyFit.test.ts`.

### 1.4 Validación de mallas y watertight — **Hecho**

Archivos: `MeshValidation.ts` y tests, `manifoldEngine.ts`, `ExportStlZip.ts`,
`ExportPanel.test.tsx`, tests de integración y de builders.

Hecho:

- `validateMeshBasics(mesh)` comprueba estructura, vértices finitos, índices en
  rango, volumen finito `> 0` y triángulos `> 0`.
- `validateMesh(mesh)` añade topología: cada arista pertenece exactamente a dos
  triángulos y no hay triángulos degenerados (índices repetidos o área nula).
- `isWatertight(mesh)` y `assertWatertight(mesh, pieza)` son la puerta única de
  validación.
- `ManifoldEngine.finalize` comprueba `status()` y `isEmpty()` de Manifold y
  valida la malla básica después de cada extrusión o booleano. La memoria WASM
  se libera en `finally` aunque la validación falle.
- `ExportStlZip` llama a `assertWatertight` antes de serializar cada pieza; si
  una malla está abierta o vacía, lanza un error con la ruta de la pieza
  (`base/forma-1`) y no crea el ZIP.
- Tests: tetraedro cerrado válido; una cara eliminada falla por aristas; malla
  vacía, vértices NaN, volumen cero y triángulos degenerados fallan; diferencia
  que produce un sólido vacío; las tres piezas reales y las integraciones
  SVG → ensamblaje son watertight; la UI muestra el error de exportación.

Decisión vigente: **watertight es obligatorio y bloquea la exportación**.

### 1.5 Visor con ensamblaje real — **Hecho**

Archivos: `assemblyPlacement.ts`, `ViewerScene.ts`, `Viewer.tsx`,
`viewerRefit.ts`, ADR-0006 y ADR-0008.

Hecho:

- Modos **Ensamblado** (por defecto) y **Explosionado** con toggle.
- Posicionamiento por superficies de apoyo del `AssemblyFit`, no por bounding
  box.
- Al alternar la vista se conserva la posición y el zoom de la cámara; solo un
  modelo nuevo reencuadra.
- e2e del toggle.

### 1.6 Advertencias derivadas del modelo — **Hecho**

- `ProjectSettings.assemblyWarnings()` devuelve los `issues` del fit.
- Tests: defaults sin advertencia; casos inválidos avisan.

### 1.7 Tests de sección transversal — **Parcial**

Hecho:

- Medidas de labio, pared, guía, rebaje, panel, apoyo y Z.
- Volumen de tapa y base derivado de las áreas del fit.
- Errores de guía que toca el panel, panel que no cabe y apoyo insuficiente.

Pendiente:

- [ ] **Cupón físico**: imprimir una sección de prueba y validar el click real.
      Es una comprobación manual; no se puede automatizar en CI.

### Criterio de aceptación Fase 1

- Tests de sección pasan.
- Los defaults no generan advertencia de interferencia.
- El visor muestra labio insertado y panel asentado.
- Exportar una malla vacía o no watertight falla con mensaje y no genera ZIP.
- Cupón impreso manualmente valida el click (pendiente, validación manual).

---

## Fase 2 — Parser y robustez de entrada

Estado: **Hecho**. El parser soporta el subconjunto SVG acordado (fill,
fill-rule, opacidad, viewBox, `<svg>` anidado, arcos), detecta agujeros de forma
robusta y falla rápido ante entradas adversariales.

### 2.1 Fill, fill-rule, opacity y display — **Hecho**

Hecho:

- `fill="none"`, `fill-opacity:0` y `opacity:0` no generan geometría;
  `display:none` y `visibility:hidden` ocultan el subárbol.
- `fill`, `fill-rule`, `fill-opacity`, `opacity`, `display` y `visibility` se
  heredan desde `<g>`/`<svg>`; el `style` inline tiene prioridad sobre el
  atributo de presentación.
- `fill-rule` se agrupa por regla y `buildContours` resuelve `evenodd` y
  `nonzero` por separado.

Decisiones:

- **Default `evenodd`**, no el `nonzero` del estándar. Es deliberado para
  conservar la semántica de los SVG existentes (la letra O usa even-odd sin
  declararlo). Los SVG que necesiten `nonzero` deben declararlo.
- **`nonzero` por orientación acumulada** de la cadena de anidamiento: una región
  es agujero cuando la suma de sentidos de giro es cero. Una región rellena
  contenida en otra región rellena no genera un contorno duplicado.
- **Limitación conocida:** un único subcamino `nonzero` auto-intersectado no se
  descompone en regiones; se trata como un polígono simple. Resolverlo exigiría
  un booleano 2D (`cavalier-contours-js` expone `polylineBoolean`, no integrado).

### 2.2 viewBox, preserveAspectRatio y `<svg>` anidado — **Hecho**

Hecho:

- El `viewBox` raíz se aplica como transformación (offset y escala normalizada).
- Los `<svg>` anidados aplican su viewport completo (`x`/`y`/`width`/`height` +
  `viewBox`) con `preserveAspectRatio` (`meet`, `slice`, `none` y alineaciones
  `xMin|xMid|xMax` / `YMin|YMid|YMax`).

Decisiones:

- **El `viewBox` raíz se normaliza a sus propias unidades**: se ignora la escala
  de `width`/`height` de la raíz porque el tamaño físico lo fija
  `svgMaxDimension`. Un `width="800px"` no debe producir un letrero de 800 mm.
  Los `<svg>` anidados sí respetan su viewport real, que forma parte del sistema
  de coordenadas del documento.

### 2.3 Detección de agujeros — **Hecho**

Hecho:

- Punto interior robusto por barrido horizontal (varias alturas, punto medio de
  un intervalo interior), sin usar vértices.
- Prefiltro por bounding box (con epsilon) antes de `pointInPolygon`.
- Un contorno que toca o comparte borde no se trata como agujero: se mantiene
  como contorno independiente para no generar regiones no manifold.

### 2.4 Arcos — **Hecho**

Hecho:

- Flags de arco compactas (`A 5 5 0 0110 10`).
- Radios cero o inválidos se tratan como línea recta (SVG F.6.6.1).
- Arco degenerado (inicio == fin) no añade puntos.
- Tolerancia de muestreo validada (`> 0`) en parser y sampler.

### 2.5 Límites y mensajes — **Hecho**

Hecho:

- Límites por defecto: 10 MB de fuente, 10 000 elementos, 200 000 vértices y 64
  niveles de profundidad; por path, 100 000 comandos y 200 000 vértices.
- `SvgParserOptions` permite inyectar límites en tests y contextos concretos.
- Mensajes claros y fallo rápido al superarlos.
- Eliminado el doble recorrido: `documentSize` usa `viewBox` o `width`/`height`
  de la raíz, sin volver a recorrer el árbol.

### 2.6 Fixtures — **Hecho**

Fixtures en `src/test/svg/` con conteo, área y bbox esperados:

- `fill-none.svg` — `fill="none"` y override por elemento.
- `nonzero-nested.svg` y `evenodd-nested.svg` — mismo par de rectángulos con
  distinta regla.
- `viewbox-offset.svg` — `viewBox` con offset.
- `nested-viewbox.svg` — `<svg>` anidado con viewport.
- `arcs-compact.svg` — flags de arco compactas.
- `touching-contours.svg` — contornos que comparten borde.

### Subconjunto SVG soportado

- Shapes: `path`, `rect`, `circle`, `ellipse`, `polygon`, `polyline` cerrada.
- Paths: `M/L/H/V/C/S/Q/T/A/Z`, absolutos y relativos, repetición implícita.
- Transformaciones: `translate`, `scale`, `rotate`, `matrix`, `skewX`, `skewY`.
- Presentación: `fill`, `fill-rule`, `fill-opacity`, `opacity`, `display`,
  `visibility`, con herencia y `style` inline.
- Contenedores: `<svg>` (raíz y anidado), `<g>`, `<a>`.
- **Ignorados deliberadamente** (sin error): `<text>`, `<image>`, `<use>`,
  `<foreignObject>`, `<switch>`, `line`, `defs`, `clipPath`, `mask`, `pattern`,
  `symbol` y metadatos. El sanitizador ya elimina referencias externas; no se
  resuelven `<use>` ni texto porque no forman parte del subconjunto v0.1. Si en
  el futuro se soportan, deberá hacerse con un error claro o implementación
  real, nunca con geometría silenciosamente incorrecta.

### Criterio de aceptación Fase 2

- Cada fixture produce el conteo y área esperados. ✅
- Las entradas fuera de límites fallan rápido con mensaje. ✅
- No hay congelación superior al presupuesto acordado. ✅
- Tests nuevos verdes. ✅

---

## Fase 3 — Rendimiento, arquitectura y CI

Estado: **Hecho**, con dos decisiones explícitas: no se implementa LOD y la
cancelación cooperativa queda descartada mientras el benchmark no muestre
necesidad.

### 3.1 Cola, coalescing, cancelación y timeout — **Hecho**

Hecho:

- Coalescing latest-wins y una sola generación en vuelo.
- Descarte de resultados obsoletos en la UI (`requestId`).
- Promesa de init cacheada en `ManifoldEngine`: dos generaciones concurrentes
  inicializan el WASM una sola vez; un fallo limpia la promesa para reintentar.
- Timeout de generación configurable (30 s por defecto). Al superarlo se termina
  el worker, se rechazan todas las solicitudes pendientes con mensaje claro y la
  siguiente generación recrea el worker.

Decisión:

- **No se implementa cancelación cooperativa.** Manifold no se puede interrumpir
  a mitad de cálculo; el timeout con terminación del worker es la cancelación
  real disponible y solo se paga en el caso excepcional. Coalescing + descarte
  cubren el flujo normal.

### 3.2 Caché, LOD y benchmark — **Hecho (LOD descartado)**

Hecho:

- Caché por pieza en `GeometryBuilderService` con clave
  `(tipo, hash de geometría del contorno, configuración completa)`. La malla se
  guarda como copia porque el worker transfiere los ArrayBuffers de la malla
  devuelta; límite de 64 piezas con evicción FIFO.
- Benchmark manual reproducible con `RUN_BENCHMARK=1` (ver README).
- Medición en hardware de desarrollo (2026-12-03, un solo hilo):
  **1 contorno: 79 ms; 10: 127 ms; 100: 873 ms**. El caso típico queda muy por
  debajo de 500 ms y el stress de 100 contornos por debajo de 1 s.

Decisión:

- **No se implementa LOD preview/export.** Con 100 contornos por debajo de 1 s y
  caché + coalescing, separar preview y export añadiría una segunda ruta de
  geometría (riesgo de divergencia) sin beneficio medido. Se reconsiderará solo
  si el benchmark en hardware objetivo muestra un problema real.

### 3.3 Arquitectura — **Hecho**

- `meshBounds` vive en `domain/value-objects/MeshBounds.ts`; la aplicación ya no
  importa infraestructura.
- `GenerateModelFromSvg` se conserva como helper de integración y reutiliza
  `ParseSvg`, sin duplicar sanitización/parseo.
- `tsconfig.json` referencia `tsconfig.node.json`, que incluye `vite.config.ts` y
  `playwright.config.ts`. `tsc -b` comprueba ambos sin emitir junto al código.
- `tsconfig.tsbuildinfo` y `tsconfig.node.tsbuildinfo` dejan de trackearse (ya
  estaban en `.gitignore`).

### 3.4 Higiene de dependencias — **Hecho**

- `@vitejs/plugin-react` movido a `devDependencies`.
- `@types/three` alineado con `three` (`^0.185`, instalado 0.185.4).
- `engines.node >= 20`.
- `npm audit --omit=dev`: **0 vulnerabilidades** en dependencias de producción.
  Quedan vulnerabilidades solo de tooling de desarrollo (vitest/vite y
  transitivas); resolverlas exige actualizaciones mayores y se deja como tarea
  separada.

### 3.5 CI — **Hecho**

Hecho: `.github/workflows/ci.yml` ejecuta `typecheck`, `lint`, `format:check`,
`test:coverage`, `build`, `check:bundle` y e2e en Chromium.

- `format:check` añadido.
- Presupuesto de bundle gzip: 512 KB JS / 32 KB CSS (`scripts/check-bundle.mjs`).
  Actual: 273.8 KB JS / 2.0 KB CSS.
- e2e abre el ZIP descargado y verifica nombres, conteo y cabecera/triángulos de
  STL binario real.
- Presupuesto de rendimiento e2e: 24 contornos < 20 s en el runner de CI.
- Cobertura incluye UI crítica (`src/ui/state`, placement/refit del visor,
  conversión de malla y detección de WebGL); cobertura global 91.64 %.
- Soak e2e de 8 regeneraciones consecutivas sin errores. La detección de fugas
  de memoria WASM sigue siendo una revisión manual (heap snapshot), no un gate
  automático.

### Criterio de aceptación Fase 3

- Benchmark de 100 contornos dentro del objetivo: 873 ms en hardware de
  desarrollo (objetivo < 10 s en CI y < 3 s en portátil de referencia). ✅
- Slider con respuesta percibida `< 500 ms` en el caso típico: 1–10 contornos,
  79–127 ms de generación. ✅
- Sin backlog de worker: coalescing + timeout. ✅
- CI completo verde: gates actualizados y verificados en local. ✅
- Documentación actualizada. ✅

---

## Decisiones que actualizan las preguntas abiertas

| Pregunta original                       | Estado   | Decisión / siguiente paso                                                                                                                                                                         |
| --------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Superficie de asiento de la tapa        | Resuelta | Apoya en el **suelo** de la base; la pared exterior y la guía central centran la tapa (ADR-0008).                                                                                                 |
| Holgura del labio                       | Resuelta | **Centrada**, 0.5 mm por lado; labio = parte baja de la pared; pared superior aliviada.                                                                                                           |
| Panel: a ras o rehundido                | Resuelta | **A ras**. Borde del rebaje derivado (0.2–1.0 mm); no se añaden parámetros nuevos.                                                                                                                |
| Visor: ensamblado, explosionado o ambos | Resuelta | **Ambos con toggle**; ensamblado por defecto; la cámara se conserva al alternar.                                                                                                                  |
| Exportar con cambios pendientes         | Resuelta | **Bloquear** hasta que la configuración visible coincida con las mallas.                                                                                                                          |
| ¿Hash de entrada además de requestId?   | Resuelta | **No**: `requestId` + comparación de settings es suficiente; el hash duplicaría estado.                                                                                                           |
| ¿Cancelación cooperativa del worker?    | Decidida | **No por ahora**: coalescing + descarte. Revisar solo si el benchmark muestra backlog real.                                                                                                       |
| ¿Watertight obligatorio en v0.1?        | Resuelta | **Sí**, y bloquea la exportación. Implementado en Fase 1.4.                                                                                                                                       |
| Subconjunto SVG                         | Resuelta | **Sí** a `fill-rule` even-odd/nonzero, `fill="none"`, `viewBox` y `<svg>` anidado. `<use>`, texto e imágenes se ignoran (no hay error) y el sanitizador elimina referencias externas. Ver Fase 2. |
| Objetivo de rendimiento                 | Resuelta | Presupuesto: típico 1–10 contornos `< 500 ms`; stress 100 contornos `< 10 s` en CI y `< 3 s` en portátil. Medido: 79/127/873 ms. LOD descartado por no ser necesario.                             |
| Cupón físico                            | Abierta  | Validación manual antes de declarar el encaje “listo para imprimir”.                                                                                                                              |

### Propuesta para las decisiones abiertas

- **Rendimiento:** presupuesto fijado y medido.
  - Caso típico (1–10 contornos): generación 79–127 ms, por debajo de `< 500 ms`.
  - Caso stress (100 contornos): 873 ms en hardware de desarrollo; el e2e de CI
    mantiene 24 contornos con límite de 20 s.
  - LOD descartado: no hay problema medido que lo justifique.
- **Subconjunto SVG:** implementado según lo listado arriba. `<use>`, `<text>`,
  imágenes y referencias externas se ignoran; el sanitizador ya las elimina.
  Documentar como limitación conocida es suficiente para v0.1; un error
  explícito solo sería necesario si se quisiera avisar al usuario de que parte
  de su SVG no se procesa.

---

## Orden recomendado de trabajo

1. ~~**Parser (Fase 2)**: fixtures primero, luego fill/viewBox, agujeros, arcos y
   límites.~~ Hecho.
2. ~~**Rendimiento y CI (Fase 3)**: caché/LOD, benchmark, arquitectura,
   dependencias y gates de CI.~~ Hecho (LOD descartado con datos).
3. **Cupón físico**: validar el encaje impreso antes de declarar v0.1 listo.

## Definición de “corrección terminada”

- Todos los tests y gates verdes, incluidos los nuevos de cada fase.
- Ninguna geometría obsoleta visible ni exportable.
- Exportación bloqueada si la configuración no coincide o la malla no es válida.
- Sin peticiones externas en runtime.
- Parser con subconjunto documentado y errores claros para lo no soportado.
- Presupuesto de rendimiento medido y protegido en CI.
- ADR y README actualizados con las decisiones finales.

## Historial

- **2026-12-03 (cierre de Fase 3):** init del WASM cacheada, timeout de
  generación con terminación del worker, caché de piezas por contorno y
  configuración, `meshBounds` en dominio, `ParseSvg` compartido, configs de Node
  comprobadas por `tsc -b`, higiene de dependencias, CI con `format:check` y
  presupuesto de bundle, e2e de ZIP/STL y soak. Benchmark: 79/127/873 ms para
  1/10/100 contornos; LOD descartado con datos. 249 tests unitarios + 1
  benchmark omitido (43 archivos) y 10 e2e verdes.
- **2026-12-03 (cierre de Fase 2):** fill/fill-rule/opacidad con herencia,
  viewBox y `<svg>` anidado con `preserveAspectRatio`, agujeros robustos por
  punto interior y bbox, arcos compactos y degenerados, límites de entrada
  configurables y fixtures de regresión. Default `evenodd` documentado;
  limitaciones de `nonzero` auto-intersectado y `<use>`/texto documentadas. 237
  tests unitarios (38 archivos) y 9 e2e verdes.
- **2026-12-03 (cierre de Fase 1.4):** validación básica tras cada operación de
  Manifold, utilidad watertight pura y exportación bloqueada para mallas
  abiertas o vacías. 199 tests unitarios y 9 e2e verdes.
- **2026-12-02 (cierre de Fase 0):** FileDrop abre un solo diálogo, descarga con
  revocación diferida, Bootstrap eliminado con e2e de red y fallback
  WebGL/ErrorBoundary. 187 tests unitarios y 9 e2e verdes.
- **2026-12-02:** revisión tras `1c190b9` (zoom conservado al alternar vista) y
  `d12f7e4` (coalescing del worker). Se actualizan Fase 0, Fase 1 y las
  preguntas abiertas; se añade el estado real y el orden recomendado.
