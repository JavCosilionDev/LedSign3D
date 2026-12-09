import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { HEART_SVG, LINE_ONLY_SVG, SMALL_SVG, gridSvg } from "./fixtures";

async function loadSvg(page: Page, name: string, svg: string): Promise<void> {
  await page.setInputFiles("input[type='file']", {
    name,
    mimeType: "image/svg+xml",
    buffer: Buffer.from(svg),
  });
}

const ready = (page: Page) => page.locator(".status-badge").filter({ hasText: "Listo" });
const error = (page: Page) => page.locator(".status-badge").filter({ hasText: "Error" });
const generateButton = (page: Page) => page.getByRole("button", { name: "Generar", exact: true });

/** La generación es manual: carga el SVG y pulsa Generar. */
async function loadAndGenerate(page: Page, name: string, svg: string): Promise<void> {
  await loadSvg(page, name, svg);
  await generateButton(page).click();
}

/** Pulsa Generar y espera a que termine la regeneración en curso. */
async function regenerate(page: Page): Promise<void> {
  await generateButton(page).click();
  await expect(page.locator(".status-badge")).toContainText("Generando", { timeout: 5_000 });
  await expect(ready(page)).toBeVisible({ timeout: 60_000 });
}

test.describe("LEDSign3D e2e", () => {
  test("carga la app en estado vacío", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "LEDSign3D" })).toBeVisible();
    await expect(page.getByText("Sin proyecto")).toBeVisible();
    await expect(page.getByRole("button", { name: /exportar zip/i })).toBeDisabled();
    await expect(generateButton(page)).toBeDisabled();
  });

  test("no realiza peticiones a recursos externos", async ({ page }) => {
    const externalRequests: string[] = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === "http:" || url.protocol === "https:") {
        if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
          externalRequests.push(url.href);
          return route.abort();
        }
      }
      return route.continue();
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "LEDSign3D" })).toBeVisible();

    expect(externalRequests).toEqual([]);
  });

  test("carga un SVG y muestra el ensamblaje 3D tras pulsar Generar", async ({ page }) => {
    await page.goto("/");
    await loadAndGenerate(page, "corazon.svg", HEART_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".viewer-canvas canvas")).toBeVisible();
  });

  test("alterna entre vista ensamblada y explosionada", async ({ page }) => {
    await page.goto("/");
    await loadAndGenerate(page, "corazon.svg", HEART_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });

    const assembled = page.getByRole("button", { name: "Ensamblado", exact: true });
    const exploded = page.getByRole("button", { name: "Explosionado", exact: true });
    await expect(assembled).toHaveAttribute("aria-pressed", "true");
    await exploded.click();
    await expect(exploded).toHaveAttribute("aria-pressed", "true");
    await assembled.click();
    await expect(assembled).toHaveAttribute("aria-pressed", "true");
  });

  test("controla proyección, aristas, pieza y sección", async ({ page }) => {
    await page.goto("/");
    await loadAndGenerate(page, "corazon.svg", HEART_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });

    const perspective = page.getByRole("button", { name: "Perspectiva", exact: true });
    const orthographic = page.getByRole("button", { name: "Ortográfica", exact: true });
    await expect(perspective).toHaveAttribute("aria-pressed", "true");
    await orthographic.click();
    await expect(orthographic).toHaveAttribute("aria-pressed", "true");

    const edges = page.getByRole("button", { name: "Aristas", exact: true });
    await expect(edges).toHaveAttribute("aria-pressed", "true");
    await edges.click();
    await expect(edges).toHaveAttribute("aria-pressed", "false");

    await page.getByLabel("Pieza", { exact: true }).selectOption("tapa");
    await expect(page.getByLabel("Pieza", { exact: true })).toHaveValue("tapa");

    await page.getByRole("button", { name: "Sección", exact: true }).click();
    const slider = page.getByLabel("Plano de sección");
    await expect(slider).toBeVisible();
    await slider.focus();
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("51");
    await page.getByRole("button", { name: "X", exact: true }).click();
    await expect(page.getByRole("button", { name: "X", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("un SVG pequeño se escala automáticamente al mínimo de 100 mm", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Configurar SVG")).toBeVisible();
    await loadAndGenerate(page, "rect.svg", SMALL_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });

    await expect(page.locator(".svg-size-info")).toContainText("Ancho: 100 mm");
    await expect(page.locator(".svg-size-info")).toContainText("Alto: 100 mm");
  });

  test("genera figuras próximas al mínimo de 100 mm sin errores", async ({ page }) => {
    await page.goto("/");
    const svg = await readFile("src/test/svg/car-front.svg", "utf-8");
    await loadAndGenerate(page, "car-front.svg", svg);
    await expect(ready(page)).toBeVisible({ timeout: 60_000 });

    await expect(page.getByLabel("Tamaño máximo (valor)")).toHaveValue("100");
    await expect(page.locator(".svg-size-info")).toContainText("Ancho: 100 mm");
  });

  test("un cambio de parámetro no genera solo; Generar lo aplica sin errores", async ({ page }) => {
    await page.goto("/");
    await loadAndGenerate(page, "corazon.svg", HEART_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });

    // Cambiar la holgura no regenera: el modelo queda pendiente hasta Generar.
    await page.getByLabel("Holgura (valor)").fill("1");
    await expect(page.locator(".status-badge")).toContainText("Listo");
    await regenerate(page);
    await expect(error(page)).toHaveCount(0);
  });

  test("exporta un ZIP con nombres y STL binarios válidos", async ({ page }) => {
    await page.goto("/");
    await loadAndGenerate(page, "corazon.svg", HEART_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /exportar zip/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("corazon.zip");

    const path = await download.path();
    expect(path).not.toBeNull();
    const zip = await JSZip.loadAsync(await readFile(path!));
    const files = Object.keys(zip.files)
      .filter((name) => !zip.files[name].dir)
      .sort();

    expect(files).toEqual([
      "LEEME.txt",
      "base/forma-1.stl",
      "panel-difusor/forma-1.stl",
      "tapa/forma-1.stl",
    ]);

    const readme = await zip.file("LEEME.txt")!.async("text");
    expect(readme).toContain("LEDSign3D");
    expect(readme).toContain("El panel difusor es de un solo color.");

    for (const name of files.filter((file) => file.endsWith(".stl"))) {
      const data = await zip.files[name].async("nodebuffer");
      // STL binario: cabecera de 80 bytes + uint32 de triángulos + 50 bytes/tri.
      expect(data.length).toBeGreaterThan(84);
      const triangles = data.readUInt32LE(80);
      expect(triangles).toBeGreaterThan(0);
      expect(data.length).toBe(84 + triangles * 50);
    }
  });

  test("genera el difusor a dos colores de Grand Theft Auto a 245 mm sin cambiar el tamaño", async ({
    page,
  }) => {
    await page.goto("/");

    // Configurar antes de cargar evita una primera generación lenta con los
    // valores por defecto (el SVG natural mide 1175 mm).
    await page.getByLabel("Tamaño máximo (valor)").fill("245");
    await page.getByLabel("SVG dibuja solo el borde").check();

    const svg = await readFile("src/test/svg/Grand_Theft_Auto.svg", "utf-8");
    await loadSvg(page, "Grand_Theft_Auto.svg", svg);

    // Cargar no genera ni toca el tamaño: queda pendiente a la espera de Generar.
    await expect(page.locator(".status-badge")).toContainText("Pendiente", { timeout: 5_000 });
    await expect(page.getByLabel("Tamaño máximo (valor)")).toHaveValue("245");

    await regenerate(page);
    await expect(error(page)).toHaveCount(0);

    // Regresión: el tamaño elegido (245) no debe saltar a 250 ni a 400.
    await expect(page.getByLabel("Tamaño máximo (valor)")).toHaveValue("245");
    await expect(page.locator(".svg-size-info")).toContainText("245 mm");
    await expect(page.locator(".svg-size-info")).not.toContainText("No cabe");
    await expect(page.getByText(/Cambio de filamento a 2\.00 mm/)).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /exportar zip/i }).click(),
    ]);
    const path = await download.path();
    expect(path).not.toBeNull();
    const zip = await JSZip.loadAsync(await readFile(path!));
    const readme = await zip.file("LEEME.txt")!.async("text");
    expect(readme).toContain("DIFUSOR A DOS COLORES (SIN AMS)");
    expect(readme).toContain("2.00 mm");
  });

  test("sostiene regeneraciones repetidas sin errores", async ({ page }) => {
    await page.goto("/");
    await loadAndGenerate(page, "corazon.svg", HEART_SVG);
    await expect(ready(page)).toBeVisible({ timeout: 30_000 });

    const holgura = page.getByLabel("Holgura (valor)");
    for (let i = 0; i < 8; i++) {
      await holgura.fill(String(0.4 + i * 0.1));
      await regenerate(page);
    }
    await expect(error(page)).toHaveCount(0);
  });

  test("muestra error con un SVG sin formas cerradas", async ({ page }) => {
    await page.goto("/");
    await loadSvg(page, "malo.svg", LINE_ONLY_SVG);
    await expect(error(page)).toBeVisible();
    await expect(page.locator(".error-box")).toBeVisible();
  });

  test("procesa un SVG complejo con buen rendimiento", async ({ page }) => {
    await page.goto("/");
    const svg = gridSvg(24);
    const start = Date.now();
    await loadAndGenerate(page, "grid.svg", svg);
    await expect(ready(page)).toBeVisible({ timeout: 60_000 });
    const elapsed = Date.now() - start;

    test.info().annotations.push({
      type: "duration",
      description: `Generación completa (24 contornos): ${elapsed} ms`,
    });
    expect(elapsed).toBeLessThan(20_000);
  });
});
