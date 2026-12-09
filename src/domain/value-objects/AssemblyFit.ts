import type { ProjectSettings } from "./ProjectSettings";
import { ValidationError } from "./ValidationError";

/**
 * Modelo de encaje del ensamblaje (base + tapa + panel difusor).
 *
 * Una sola fuente de verdad para todos los desplazamientos. Decisiones de
 * diseño v0.2:
 *  - La tapa apoya en el suelo de la base, no en el borde superior.
 *  - La pared de la tapa rodea la guía central de la base.
 *  - El labio es la parte baja de la misma pared de la tapa.
 *  - La holgura se reparte a ambos lados de la pared (centrada).
 *  - El panel queda al ras de la tapa, dentro de un rebaje con holgura.
 *
 * Convención de distancias: positivas = hacia ADENTRO del contorno nominal;
 * negativas = hacia AFUERA. El contorno nominal es la cara exterior de la
 * tapa (`inset = 0`).
 */
export type FitIssueSeverity = "warning" | "error";

export interface FitIssue {
  readonly severity: FitIssueSeverity;
  readonly code: string;
  readonly message: string;
}

export interface BaseFit {
  readonly outerWallThickness: number;
  readonly outerWallHeight: number;
  /** Distancia hacia afuera de la cara interior de la pared exterior. */
  readonly outerWallOutset: number;
  /** Distancia hacia afuera del borde exterior del suelo. */
  readonly floorOuterOutset: number;
  readonly guideThickness: number;
  readonly guideHeight: number;
  /** Distancia hacia adentro de la cara exterior de la guía central. */
  readonly guideOuterInset: number;
}

export interface TapaFit {
  /** Espesor de la pared superior. */
  readonly wallThickness: number;
  /** Espesor del labio (parte baja de la misma pared). */
  readonly lipThickness: number;
  /** Altura del labio. */
  readonly lipHeight: number;
  /** Altura total de la pared, desde el suelo de la base hasta la tapa. */
  readonly wallHeight: number;
  /** Altura de la pared por encima del labio. */
  readonly upperHeight: number;
  /** Espesor que define el ajuste con la guía (el mayor de pared y labio). */
  readonly tightThickness: number;
  /** Alivio de la pared superior respecto del labio. */
  readonly relief: number;
  /** Holgura entre la pared y la guía central (a cada lado). */
  readonly guideClearance: number;
  /** Holgura entre la pared y la pared exterior de la base. */
  readonly outerClearance: number;
}

export interface PanelFit {
  readonly thickness: number;
  readonly clearance: number;
  /** Ancho del borde de tapa que retiene el panel. */
  readonly rimWidth: number;
  /** Distancia hacia adentro del borde del rebaje. */
  readonly pocketInset: number;
  /** Distancia hacia adentro del borde del panel. */
  readonly panelInset: number;
  /** Borde de apoyo que queda bajo el panel. */
  readonly supportLedge: number;
  /** Modo "el SVG dibuja solo el borde": los huecos se rellenan. */
  readonly outlineMode: boolean;
  /** Altura del borde elevado sobre el cuerpo del difusor (0 = sin borde). */
  readonly borderHeight: number;
  /** Altura local a la que se cambia de filamento (borde hacia arriba). */
  readonly colorChangeZ: number;
}

export interface FitZ {
  readonly baseFloorTop: number;
  readonly tapaBottom: number;
  readonly lipTop: number;
  readonly tapaTop: number;
  readonly panelBottom: number;
  readonly panelTop: number;
  readonly guideTop: number;
  readonly outerWallTop: number;
}

export interface AssemblyFit {
  readonly floorThickness: number;
  readonly base: BaseFit;
  readonly tapa: TapaFit;
  readonly panel: PanelFit;
  readonly z: FitZ;
  readonly issues: readonly FitIssue[];
  /** Lanza ValidationError si hay algún problema de severidad "error". */
  assertValid(): void;
}

const MIN_RIM_WIDTH = 0.2;
const MAX_RIM_WIDTH = 1;
const MIN_SUPPORT_LEDGE = 0.2;
/** Altura de capa recomendada para el cambio de filamento del difusor. */
export const DIFFUSER_LAYER_HEIGHT_MM = 0.2;
/** Espesor mínimo imprimible del cuerpo del difusor bajo el borde. */
const MIN_DIFFUSER_BODY = 0.4;

/**
 * Calcula el modelo de encaje a partir de los parámetros editables.
 * Es una función pura: no toca geometría, DOM ni librerías.
 */
export function computeAssemblyFit(settings: ProjectSettings): AssemblyFit {
  const floorThickness = settings.get("espesorSueloBase");

  const outerWallThickness = settings.get("espesorParedExteriorBase");
  const outerWallHeight = settings.get("alturaParedExteriorBase");
  const guideThickness = settings.get("espesorParedInteriorBase");
  const guideHeight = settings.get("alturaParedInteriorBase");

  const wallThickness = settings.get("espesorParedTapa");
  const lipThickness = settings.get("espesorLabioTapa");
  const lipHeight = settings.get("profundidadLabioTapa");
  const wallHeight = settings.get("alturaParedTapa");

  const panelThickness = settings.get("espesorPanelDifusor");
  const panelClearance = settings.get("toleranciaPanelDifusor");
  const clearance = settings.get("holgura");
  const outlineMode = settings.get("svgSoloBorde") === 1;
  const borderHeight = outlineMode ? settings.get("alturaBordeDifusor") : 0;
  const colorChangeZ = panelThickness - borderHeight;

  const tightThickness = Math.max(wallThickness, lipThickness);
  const relief = tightThickness - wallThickness;
  const guideOuterInset = tightThickness + clearance;
  const outerWallOutset = clearance;
  const floorOuterOutset = clearance + outerWallThickness;

  // El panel se apoya en el borde que queda bajo el rebaje. Se elige un borde
  // de tapa razonable y se deja el resto como apoyo; el usuario controla el
  // ajuste con la tolerancia del panel.
  const rimWidth = Math.max(MIN_RIM_WIDTH, Math.min(MAX_RIM_WIDTH, wallThickness - panelClearance));
  const pocketInset = rimWidth;
  const panelInset = rimWidth + panelClearance;
  const supportLedge = wallThickness - panelInset;

  const baseFloorTop = floorThickness;
  const tapaBottom = baseFloorTop;
  const lipTop = tapaBottom + lipHeight;
  const tapaTop = tapaBottom + wallHeight;
  const panelTop = tapaTop;
  const panelBottom = panelTop - panelThickness;
  const guideTop = baseFloorTop + guideHeight;
  const outerWallTop = baseFloorTop + outerWallHeight;

  const upperHeight = wallHeight - lipHeight;

  const issues: FitIssue[] = [];
  const error = (code: string, message: string): void => {
    issues.push({ severity: "error", code, message });
  };
  const warn = (code: string, message: string): void => {
    issues.push({ severity: "warning", code, message });
  };

  if (upperHeight <= 0) {
    error(
      "wall-height-too-small",
      `La altura de la pared de la tapa (${wallHeight} mm) debe ser mayor que la ` +
        `profundidad del labio (${lipHeight} mm).`,
    );
  }

  if (panelThickness >= upperHeight) {
    error(
      "panel-pocket-too-deep",
      `El espesor del panel (${panelThickness} mm) no cabe en la parte superior ` +
        `de la tapa (${upperHeight} mm); reduce el panel, el labio o aumenta la tapa.`,
    );
  }

  if (supportLedge < 0) {
    error(
      "panel-does-not-fit",
      `La tolerancia del panel (${panelClearance} mm) no deja apoyo en la pared ` +
        `de la tapa (${wallThickness} mm); reduce la tolerancia o aumenta la pared.`,
    );
  } else if (supportLedge < MIN_SUPPORT_LEDGE) {
    warn(
      "panel-support-too-narrow",
      `El apoyo del panel es de solo ${supportLedge.toFixed(2)} mm; puede ser frágil.`,
    );
  }

  if (rimWidth < MIN_RIM_WIDTH + 0.2) {
    warn(
      "panel-rim-too-thin",
      `El borde del rebaje del panel es de solo ${rimWidth.toFixed(2)} mm; ` +
        `puede romperse al imprimir.`,
    );
  }

  if (guideTop > panelBottom) {
    error(
      "guide-hits-panel",
      `La guía central (${guideTop.toFixed(1)} mm) llega a la cara inferior del ` +
        `panel (${panelBottom.toFixed(1)} mm). Reduce la altura de la guía o ` +
        `aumenta la altura de la tapa.`,
    );
  }

  if (lipThickness < wallThickness) {
    warn(
      "lip-thinner-than-wall",
      `El labio (${lipThickness} mm) es más delgado que la pared superior ` +
        `(${wallThickness} mm); el ajuste se producirá en la pared superior.`,
    );
  }

  if (outerWallHeight > wallHeight) {
    warn(
      "outer-wall-taller-than-tapa",
      `La pared exterior de la base (${outerWallHeight} mm) es más alta que la ` +
        `tapa (${wallHeight} mm); sobresaldrá por fuera.`,
    );
  }

  if (panelClearance <= 0) {
    warn(
      "panel-clearance-zero",
      "La tolerancia del panel es 0; el panel puede no entrar en el rebaje.",
    );
  }

  if (borderHeight > 0) {
    if (borderHeight >= panelThickness) {
      error(
        "panel-border-too-tall",
        `La altura del borde del difusor (${borderHeight} mm) debe ser menor que el ` +
          `espesor del panel (${panelThickness} mm).`,
      );
    } else if (colorChangeZ < MIN_DIFFUSER_BODY) {
      warn(
        "panel-border-leaves-thin-body",
        `El cuerpo del difusor bajo el borde queda en ${colorChangeZ.toFixed(2)} mm; ` +
          `puede ser demasiado fino para imprimir. Reduce la altura del borde.`,
      );
    }
    if (!isOnLayerGrid(colorChangeZ, DIFFUSER_LAYER_HEIGHT_MM)) {
      warn(
        "panel-border-not-on-layer",
        `El cambio de filamento cae a ${colorChangeZ.toFixed(2)} mm, que no coincide ` +
          `con capas de ${DIFFUSER_LAYER_HEIGHT_MM} mm. Ajusta el espesor del panel o ` +
          `la altura del borde para que el cambio quede limpio.`,
      );
    }
  }

  if (clearance <= 0) {
    warn("clearance-zero", "La holgura es 0; el encaje puede interferir.");
  }

  const fit: AssemblyFit = {
    floorThickness,
    base: {
      outerWallThickness,
      outerWallHeight,
      outerWallOutset,
      floorOuterOutset,
      guideThickness,
      guideHeight,
      guideOuterInset,
    },
    tapa: {
      wallThickness,
      lipThickness,
      lipHeight,
      wallHeight,
      upperHeight,
      tightThickness,
      relief,
      guideClearance: clearance,
      outerClearance: clearance,
    },
    panel: {
      thickness: panelThickness,
      clearance: panelClearance,
      rimWidth,
      pocketInset,
      panelInset,
      supportLedge,
      outlineMode,
      borderHeight,
      colorChangeZ,
    },
    z: {
      baseFloorTop,
      tapaBottom,
      lipTop,
      tapaTop,
      panelBottom,
      panelTop,
      guideTop,
      outerWallTop,
    },
    issues,
    assertValid(): void {
      const firstError = issues.find((issue) => issue.severity === "error");
      if (firstError) throw new ValidationError(firstError.message);
    },
  };

  return fit;
}

/** ¿El valor cae en la rejilla de capas (con tolerancia numérica)? */
function isOnLayerGrid(value: number, layerHeight: number): boolean {
  const layers = value / layerHeight;
  return Math.abs(layers - Math.round(layers)) < 1e-6;
}
