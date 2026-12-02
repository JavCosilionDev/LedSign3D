# ADR-0008: Encaje tapa-base con apoyo en el suelo y guía central

## Estado

Aceptado (revisión de encaje v0.2). Sustituye el posicionamiento por apilado
de ADR-0006 y el cálculo de holguras unilateral anterior.

## Contexto

La v0.1 colocaba la tapa sobre el borde superior de la base y repartía la
holgura en un solo lado del labio. El resultado no representaba el encaje real:
el visor apilaba las piezas por bounding box y el panel y el rebaje compartían
la misma cota (holgura cero y labio de 0.2 mm).

Las decisiones de producto para v0.2 son:

1. La tapa apoya en el **suelo de la base**, no en el borde superior.
2. La base lleva una **guía central**; la pared de la tapa la rodea.
3. El **labio es la parte baja de la misma pared** de la tapa.
4. La holgura se reparte **a ambos lados** de la pared (centrada).
5. El panel queda **al ras** de la tapa.
6. El visor ofrece **vista ensamblada y explosionada** con un toggle.

## Decisión

### Modelo de encaje (`AssemblyFit`)

Se crea `src/domain/value-objects/AssemblyFit.ts` como **única fuente de
verdad** de todas las cotas de encaje. Los builders, el visor y las
advertencias de la UI consumen ese modelo; ninguno vuelve a calcular offsets
por su cuenta.

Convención: el contorno nominal `C` es la **cara exterior de la tapa**. Las
distancias positivas van hacia adentro; las negativas hacia afuera.

- **Tapa**: pared con cara exterior en `C`.
  - Labio: parte baja de la misma pared, espesor `espesorLabioTapa`, altura
    `profundidadLabioTapa`.
  - Pared superior: espesor `espesorParedTapa`, desde el labio hasta
    `alturaParedTapa` (altura total desde el suelo).
  - Si el labio es más grueso, la pared superior queda aliviada; el ajuste se
    produce en el labio.
- **Guía central**: pared interior de la base. Su cara exterior queda a
  `max(espesorParedTapa, espesorLabioTapa) + holgura` del contorno nominal.
- **Pared exterior de la base**: cara interior a `holgura` por fuera del
  contorno nominal. La tapa queda centrada entre ambas paredes con `holgura`
  a cada lado.
- **Suelo**: de `holgura + espesorParedExteriorBase` hacia afuera; es la
  superficie de apoyo de la tapa.
- **Panel**: al ras. El rebaje tiene un borde de ancho
  `max(0.2 mm, min(1 mm, espesorParedTapa - toleranciaPanelDifusor))`; el panel
  es `toleranciaPanelDifusor` más pequeño que el rebaje. El apoyo resultante es
  `espesorParedTapa - anchoBorde - toleranciaPanelDifusor`.

### Z del ensamblaje

- `zBase = 0`.
- `zTapa = espesorSueloBase` (la tapa apoya en el suelo).
- `zPanel = espesorSueloBase + alturaParedTapa - espesorPanelDifusor`.
- La guía no debe llegar a la cara inferior del panel; el modelo lo valida.

### Estados ilegales

`computeAssemblyFit` devuelve `issues` con severidad `warning` o `error` y un
método `assertValid()`. Los builders lanzan `ValidationError` si hay errores
(por ejemplo, panel que no cabe, guía que toca el panel, labio que no deja
pared superior). `ProjectSettings.assemblyWarnings()` devuelve los mismos
mensajes, de modo que la UI y la geometría no divergen.

### Visor

- **Ensamblado** (por defecto): offsets del `AssemblyFit`; la tapa apoya en el
  suelo y el panel queda al ras.
- **Explosionado**: las piezas se separan en Z con `EXPLODE_GAP`, conservando
  el orden base → tapa → panel.
- El toggle es un control de la vista, no un cambio de geometría. Los STL
  exportados son siempre la geometría ensamblada.

## Consecuencias

- `alturaParedTapa` pasa a ser la altura total de la pared desde el suelo.
- `espesorLabioTapa` y `profundidadLabioTapa` siguen siendo parámetros útiles:
  definen el labio inferior y el alivio de la pared superior.
- Los valores por defecto dejan de generar advertencias: son un encaje válido.
- Se elimina el apilado por bounding box; el visor usa superficies de apoyo.
- Tests nuevos: `AssemblyFit.test.ts`, volumen de tapa derivado del modelo y
  `assemblyPlacement.test.ts` para ambos modos.
- Riesgo pendiente: la calibración fina sigue necesitando una impresión real.
  El modelo acota las holguras, pero no sustituye la validación física.

## Alternativas consideradas

- **Tapa apoyada en el borde superior de la base** (v0.1): rechazada; ocultaba
  la holgura real y el visor no validaba el encaje.
- **Labio como pieza separada**: rechazada; el usuario pidió que sea la parte
  baja de la misma pared.
- **Holgura unilateral**: rechazada; descentra la tapa y produce contacto en
  una cara.
- **Solo vista explosionada**: rechazada; no valida el encaje.
