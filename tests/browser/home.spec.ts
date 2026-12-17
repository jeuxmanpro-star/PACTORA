import { expect, test } from "@playwright/test";

test("homepage exposes the platform, its six modules and clear entry points", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Votre activité");
  await expect(page.getByRole("navigation", { name: "Navigation principale" })).toBeVisible();
  await expect(page.locator(".home-module")).toHaveCount(6);
  await expect(page.getByRole("link", { name: /Connexion/ })).toHaveAttribute("href", "/auth/sign-in");
  await expect(page.getByRole("link", { name: /Créer un espace/ }).first()).toHaveAttribute("href", "/auth/sign-up");

  await page.getByRole("link", { name: "La plateforme" }).click();
  await expect(page).toHaveURL(/#plateforme$/);
  await expect(page.getByRole("heading", { name: /Chaque opération/ })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("homepage remains within the viewport on desktop and mobile", async ({ page }) => {
  await page.goto("/");
  const dimensions = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    documentHeight: document.documentElement.scrollHeight,
    viewportHeight: document.documentElement.clientHeight,
  }));

  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.documentHeight).toBeGreaterThan(dimensions.viewportHeight);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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
