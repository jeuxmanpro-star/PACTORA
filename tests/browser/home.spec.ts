import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("homepage exposes the platform, its six modules and clear entry points", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Votre activité");
  await expect(page.locator(".home-module")).toHaveCount(6);
  await expect(page.getByRole("link", { name: /Connexion/ })).toHaveAttribute("href", "/auth/sign-in");
  await expect(page.getByRole("link", { name: /Créer un espace/ }).first()).toHaveAttribute("href", "/auth/sign-up");

  const primaryNavigation = page.getByRole("navigation", { name: "Navigation principale" });
  if (await primaryNavigation.isVisible()) {
    await primaryNavigation.getByRole("link", { name: "La plateforme", exact: true }).click();
  } else {
    await page.getByRole("link", { name: /Découvrir la plateforme/ }).click();
  }
  await expect(page).toHaveURL(/#plateforme$/);
  await expect(page.getByRole("heading", { name: /Chaque opération/ })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("homepage has no horizontal overflow across common viewport widths", async ({ page }) => {
  await page.goto("/");
  for (const width of [320, 360, 375, 390, 430, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }));
    expect(
      dimensions.documentWidth,
      `horizontal overflow at viewport width ${width}px: document=${dimensions.documentWidth}px`,
    ).toBeLessThanOrEqual(dimensions.viewportWidth);
  }
  await expect(page.locator(".home-footer")).toBeVisible();
});

test("homepage theme choice is available and persists after reload", async ({ page }) => {
  await page.goto("/");
  const themeSwitch = page.getByRole("button", { name: "Activer le mode sombre" });
  await expect(themeSwitch).toBeVisible();
  await themeSwitch.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Activer le mode clair" })).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Activer le mode clair" })).toBeVisible();
});

for (const mode of ["light", "dark"] as const) {
  test(`homepage accessibility: ${mode} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map(({ id, impact, nodes }) => ({
        id,
        impact,
        targets: nodes.map(node => node.target),
      })),
    ).toEqual([]);
  });
}

test("homepage primary navigation is keyboard reachable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.locator("a.home-brand")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "La plateforme", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Notre approche", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Activer le mode sombre" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Connexion" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Créer un espace/ }).last()).toBeFocused();
});
