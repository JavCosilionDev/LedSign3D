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
| Tests unitarios  | 199 verdes (36 archivos)                                   |
| Tests e2e        | 9 verdes                                                   |
| Lint / typecheck | Verdes                                                     |
| Build            | Verde                                                      |
| Modelo de encaje | `AssemblyFit` como fuente única (ADR-0008)                 |
| Worker           | Coalescing latest-wins; sin cancelación cooperativa        |
| Exportación      | Bloqueada por configuración distinta o malla no watertight |

**Lectura rápida:** la Fase 0 está cerrada y su criterio de aceptación se
cumple. El único punto marcado como parcial es la cancelación cooperativa, que
se dejó fuera de forma consciente (coalescing + descarte). La Fase 1 está
cerrada salvo el cupón físico, que es una validación manual de impresión. Las
Fases 2 y 3 siguen abiertas.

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

Estado: **Parcial**. Hay una base funcional (paths, transforms, `display:none`,
`visibility:hidden`, `viewBox` solo para tolerancia), pero falta el subconjunto
acordado y el endurecimiento.

### 2.1 Fill, fill-rule, opacity y display — **Parcial**

Situación:

- `display:none` y `visibility:hidden` se ignoran correctamente.
- `fill`, `fill-rule` y `opacity` no se leen: un `path fill="none"` se procesa
  igual, y `contourBuilder` asume siempre even-odd.
- `style` inline solo se usa para `display:none`.

Trabajo:

- [ ] Ignorar elementos con `fill="none"` (y `opacity: 0`/`fill-opacity: 0`).
- [ ] Soportar `fill-rule="evenodd"` y `"nonzero"`, o rechazar `nonzero` con
      mensaje claro si no se va a implementar.
- [ ] Herencia de `fill`/`fill-rule` desde `<g>` y `<svg>`.
- [ ] Tests con `fill="none"` y `nonzero`.

### 2.2 viewBox, preserveAspectRatio y `<svg>` anidado — **Parcial**

Situación:

- `viewBox` solo se usa para calcular la tolerancia de muestreo; no se aplica
  como transformación de coordenadas.
- `preserveAspectRatio` no se lee.
- `<svg>` anidado se recorre como contenedor, pero su viewport no se transforma.

Trabajo:

- [ ] Aplicar la matriz `viewBox`/`width`/`height` (y `preserveAspectRatio`) o
      rechazar los casos no soportados con error explícito.
- [ ] Tests: viewBox escalado, viewBox con offsets y `<svg>` anidado.

### 2.3 Detección de agujeros — **Parcial**

Situación: `contourBuilder` usa el primer punto del polígono y no prefiltrar por
bounding box; con contornos que comparten bordes o se tocan puede fallar y es
O(n²).

Trabajo:

- [ ] Elegir un punto interior robusto (no un vértice).
- [ ] Prefiltrar candidatos por bbox antes de `pointInPolygon`.
- [ ] Tests: contornos que se tocan, agujero que comparte borde e isla dentro de
      agujero.

### 2.4 Arcos — **Parcial**

Situación: el comando `A` funciona con flags separadas. El tokenizador no
interpreta flags compactas (por ejemplo `0110`), y `sampleArc` no maneja
`rx`/`ry` cero.

Trabajo:

- [ ] Parsear flags compactas de arco.
- [ ] Radios cero: tratar como línea (según SVG).
- [ ] Arco degenerado y tolerancia `> 0`.
- [ ] Tests de arcos compactos, radios cero y arco completo.

### 2.5 Límites y mensajes — **Pendiente**

Situación: solo existe el límite de 10 MB del archivo. `SvgParser.documentSize`
recorre el árbol con tolerancia gruesa y luego `parse` lo recorre otra vez cuando
no hay `viewBox` (doble recorrido).

Trabajo:

- [ ] Límites de elementos, vértices, profundidad y comandos por path.
- [ ] Mensajes claros y fallo rápido al superarlos.
- [ ] Evitar el doble recorrido reutilizando el barrido de estimación.
- [ ] Tests de SVG adversarial y de presupuesto de tiempo.

### 2.6 Fixtures — **Pendiente**

- [ ] Icono con `fill="none"`.
- [ ] Path `nonzero` auto-intersectado.
- [ ] `viewBox` escalado y con offsets.
- [ ] Arcos compactos.
- [ ] Contornos que se tocan.
- [ ] SVG adversarial de 10 MB.

### Criterio de aceptación Fase 2

- Cada fixture produce el conteo y área esperados.
- Las entradas fuera de límites fallan rápido con mensaje.
- No hay congelación superior al presupuesto acordado.
- Tests nuevos verdes.

---

## Fase 3 — Rendimiento, arquitectura y CI

### 3.1 Cola, coalescing, cancelación y timeout — **Parcial**

Hecho:

- Coalescing latest-wins y una sola generación en vuelo.
- Descarte de resultados obsoletos en la UI (`requestId`).

Pendiente:

- [ ] Promesa de init cacheada en `ManifoldEngine` para evitar dobles
      inicializaciones concurrentes del WASM.
- [ ] Timeout de generación con mensaje claro y limpieza de la cola.
- [ ] Cancelación cooperativa solo si las métricas la justifican.

### 3.2 Caché, LOD y benchmark — **Pendiente**

- [ ] Caché por pieza con clave `(hash de contorno, hash de settings)`.
- [ ] LOD de preview para el visor y geometría completa para exportar.
- [ ] Benchmark de 100 contornos en hardware objetivo.
- [ ] Medir slider con 1, 10 y 100 contornos.

Situación actual: el e2e procesa 24 contornos con un límite de 20 s; no hay
medición de 100 ni separación preview/export.

Decisión pendiente: fijar el objetivo y el hardware de referencia (ver
“Preguntas abiertas”).

### 3.3 Arquitectura — **Pendiente**

- [ ] Mover `meshBounds` fuera de `application`: hoy
      `BuildAssembliesFromContours` importa
      `infrastructure/geometry/MeshUtils`. Llevarlo a dominio o inyectarlo.
- [ ] Resolver la duplicación de `GenerateModelFromSvg`: la producción usa
      `useModelPipeline` + `ParseSvg` + gateway; el caso de uso repite la
      orquestación para tests/Node. Decidir si se conserva como helper de
      integración o se consolida.
- [ ] Arreglar `tsconfig.node.json`: no está referenciado por `tsconfig.json`,
      así que `tsc -b` no comprueba `vite.config.ts` ni `playwright.config.ts`.
      Añadir `references` e incluir ambos configs.
- [ ] Dejar de trackear `tsconfig.tsbuildinfo` y `tsconfig.node.tsbuildinfo`
      (artefactos de build).

### 3.4 Higiene de dependencias — **Pendiente**

- [ ] Mover `@vitejs/plugin-react` a `devDependencies`.
- [ ] Alinear `@types/three` con `three` (`^0.185`).
- [ ] Añadir `engines` (Node `>=20`).
- [ ] Ejecutar `npm audit` y resolver lo razonable.

### 3.5 CI — **Parcial**

Hecho: `.github/workflows/ci.yml` ejecuta `typecheck`, `lint`,
`test:coverage`, `build` y e2e en Chromium.

Pendiente:

- [ ] `format:check`.
- [ ] Presupuesto de bundle.
- [ ] e2e que abra el ZIP y verifique nombres, conteo y cabecera STL real.
- [ ] Presupuesto de rendimiento en CI.
- [ ] Cobertura explícita de UI crítica (o umbral por directorio).
- [ ] Soak test de regeneraciones para detectar fugas de memoria WASM.

### Criterio de aceptación Fase 3

- Benchmark de 100 contornos dentro del objetivo acordado.
- Slider con respuesta percibida `< 500 ms` en el caso típico.
- Sin backlog de worker.
- CI completo verde.
- Documentación actualizada.

---

## Decisiones que actualizan las preguntas abiertas

| Pregunta original                       | Estado   | Decisión / siguiente paso                                                                                                                          |
| --------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Superficie de asiento de la tapa        | Resuelta | Apoya en el **suelo** de la base; la pared exterior y la guía central centran la tapa (ADR-0008).                                                  |
| Holgura del labio                       | Resuelta | **Centrada**, 0.5 mm por lado; labio = parte baja de la pared; pared superior aliviada.                                                            |
| Panel: a ras o rehundido                | Resuelta | **A ras**. Borde del rebaje derivado (0.2–1.0 mm); no se añaden parámetros nuevos.                                                                 |
| Visor: ensamblado, explosionado o ambos | Resuelta | **Ambos con toggle**; ensamblado por defecto; la cámara se conserva al alternar.                                                                   |
| Exportar con cambios pendientes         | Resuelta | **Bloquear** hasta que la configuración visible coincida con las mallas.                                                                           |
| ¿Hash de entrada además de requestId?   | Resuelta | **No**: `requestId` + comparación de settings es suficiente; el hash duplicaría estado.                                                            |
| ¿Cancelación cooperativa del worker?    | Decidida | **No por ahora**: coalescing + descarte. Revisar solo si el benchmark muestra backlog real.                                                        |
| ¿Watertight obligatorio en v0.1?        | Resuelta | **Sí**, y bloquea la exportación. Falta implementarlo (Fase 1.4).                                                                                  |
| Subconjunto SVG                         | Abierta  | Propuesta: soportar `fill-rule` even-odd y nonzero, `fill="none"`, `viewBox` y `<svg>` anidado; rechazar `<use>`/texto con error claro. Confirmar. |
| Objetivo de rendimiento                 | Abierta  | Mantener 100 contornos como caso stress, pero definir hardware y presupuesto. Hoy el e2e permite 20 s para 24 contornos.                           |
| Cupón físico                            | Abierta  | Validación manual antes de declarar el encaje “listo para imprimir”.                                                                               |

### Propuesta para las decisiones abiertas

- **Rendimiento:** separar dos presupuestos.
  - Caso típico (1–10 contornos): regeneración percibida `< 500 ms`.
  - Caso stress (100 contornos): `< 10 s` en el runner de CI (2 vCPU) y `< 3 s`
    en un portátil de referencia. Confirmar hardware antes de fijarlo como gate.
- **Subconjunto SVG:** soportar lo listado arriba y rechazar explícitamente
  `<use>`, `<text>`, imágenes y referencias externas con un mensaje que indique
  qué función falta. Es preferible un error claro a una geometría incorrecta.

---

## Orden recomendado de trabajo

1. **Parser (Fase 2)**: fixtures primero, luego fill/viewBox, agujeros, arcos y
   límites.
2. **Rendimiento y CI (Fase 3)**: caché/LOD, benchmark, arquitectura,
   dependencias y gates de CI.
3. **Cupón físico y decisiones abiertas**: validar el encaje impreso y fijar el
   subconjunto SVG y el presupuesto de rendimiento.

## Definición de “corrección terminada”

- Todos los tests y gates verdes, incluidos los nuevos de cada fase.
- Ninguna geometría obsoleta visible ni exportable.
- Exportación bloqueada si la configuración no coincide o la malla no es válida.
- Sin peticiones externas en runtime.
- Parser con subconjunto documentado y errores claros para lo no soportado.
- Presupuesto de rendimiento medido y protegido en CI.
- ADR y README actualizados con las decisiones finales.

## Historial

- **2026-12-03 (cierre de Fase 1.4):** validación básica tras cada operación de
  Manifold, utilidad watertight pura y exportación bloqueada para mallas
  abiertas o vacías. 199 tests unitarios y 9 e2e verdes.
- **2026-12-02 (cierre de Fase 0):** FileDrop abre un solo diálogo, descarga con
  revocación diferida, Bootstrap eliminado con e2e de red y fallback
  WebGL/ErrorBoundary. 187 tests unitarios y 9 e2e verdes.
- **2026-12-02:** revisión tras `1c190b9` (zoom conservado al alternar vista) y
  `d12f7e4` (coalescing del worker). Se actualizan Fase 0, Fase 1 y las
  preguntas abiertas; se añade el estado real y el orden recomendado.
