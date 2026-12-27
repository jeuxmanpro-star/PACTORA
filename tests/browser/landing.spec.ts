import { expect, test } from "@playwright/test";

test("public landing page exposes useful search metadata and a clear primary journey", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page).toHaveTitle(/PACTORA.*gestion d’entreprise/i);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /documents, devis, factures, trésorerie, contrats et collaboration/i,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /index/);
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "fr_BF");
  await expect(page.getByRole("heading", { name: /Votre activité/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Créer mon espace/ })).toHaveAttribute("href", "/auth/sign-up");
  await expect(page.getByRole("link", { name: "Connexion" })).toHaveAttribute("href", "/auth/sign-in");
  await expect(page.getByRole("link", { name: /Explorer la démo interactive/ })).toHaveAttribute("href", "/demo");
  await expect(page.getByRole("figure", { name: /Illustration de l’interface PACTORA/ })).toBeVisible();

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(80);
    const dimensions = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }));
    expect(dimensions.documentWidth, `horizontal overflow at ${viewport.width}px`).toBeLessThanOrEqual(dimensions.viewportWidth);
  }

  expect(pageErrors).toEqual([]);
});

test("landing page theme control remains keyboard-operable", async ({ page }) => {
  await page.goto("/");
  const themeButton = page.getByRole("button", { name: "Activer le mode sombre" });
  await expect(themeButton).toBeVisible();
  await themeButton.focus();
  await expect(themeButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Activer le mode clair" })).toBeVisible();
});
