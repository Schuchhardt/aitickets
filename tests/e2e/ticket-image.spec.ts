// "Guardar entrada como imagen" (TicketInfo.vue + src/lib/ticketImage.js) en la página con datos fijos
// tests/e2e/fixtures/ticket-fixture-page.astro: descarga un PNG 1080×1920 con el nombre del evento; en el navegador de
// Instagram (que no descarga) muestra la imagen con la instrucción de pulsación larga; una entrada anulada no tiene botón.
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const INSTAGRAM_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.18.111";

async function open(page: Page, escenario: string) {
  const response = await page.goto(`/__e2e/entrada/${escenario}`);
  expect(response?.status(), "el servidor debe levantarse con E2E_FIXTURES=1 (playwright.config.ts)").toBe(200);
}

/** Ancho y alto de un PNG (cabecera IHDR). */
function pngSize(buf: Buffer) {
  expect(buf.subarray(0, 8).toString("hex"), "firma PNG").toBe("89504e470d0a1a0a");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test("descarga la entrada como PNG 1080×1920 con el nombre del evento", async ({ page }) => {
  await open(page, "basico");
  const button = page.getByTestId("ticket-save-image");
  await expect(button).toHaveText(/Guardar entrada como imagen/);

  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toBe("entrada-fiesta-de-prueba-ano-nuevo-en-la-terraza.png");
  const file = await download.path();
  expect(file).toBeTruthy();
  const buf = await readFile(file!);
  expect(pngSize(buf)).toEqual({ width: 1080, height: 1920 });
  // Un PNG con el QR y los textos pesa decenas de KB; uno vacío, muy poco
  expect(buf.length).toBeGreaterThan(20_000);
});

test("con varias entradas cada una descarga la suya; la anulada no tiene botón", async ({ page }) => {
  await open(page, "varias");
  const cards = page.getByTestId("fixture-ticket");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(2).getByTestId("ticket-save-image")).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent("download"), cards.nth(1).getByTestId("ticket-save-image").click()]);
  expect(download.suggestedFilename()).toBe("entrada-fiesta-de-prueba-ano-nuevo-en-la-terraza-2-de-3.png");
});

test.describe("en el navegador de Instagram", () => {
  test.use({ userAgent: INSTAGRAM_UA });

  test("muestra la imagen para guardarla con una pulsación larga, sin descargar", async ({ page }) => {
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await open(page, "basico");
    await page.getByTestId("ticket-save-image").click();

    const dialog = page.getByTestId("ticket-image-preview");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Mantén presionada la imagen");
    await expect(dialog).toContainText("Abrir en el navegador");
    // Sin botón de descarga (en esos navegadores no funciona)
    await expect(dialog.getByRole("button", { name: "Guardar imagen" })).toHaveCount(0);
    const size = await dialog.locator("img").evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return { width: img.naturalWidth, height: img.naturalHeight };
    });
    expect(size).toEqual({ width: 1080, height: 1920 });

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(downloaded).toBe(false);
  });
});
