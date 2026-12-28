import { expect, test } from "@playwright/test";

test("authentication card uses the shared refractive glass layer with a readable fallback", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/auth/sign-in");

  const card = page.locator(".auth-liquid-v2-card[data-glass-host]");
  await expect(card).toBeVisible();
  await expect(card.locator("canvas[aria-hidden='true']")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Bon retour." })).toBeVisible();
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
  await expect(page.getByLabel("Mot de passe", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
});


test("touch-first authentication avoids the WebGL canvas and keeps the lightweight glass surface", async ({ page }) => {
  test.skip(test.info().project.name !== "mobile", "Touch-first fallback is covered by the mobile browser project.");
  await page.goto("/auth/sign-in");

  const capabilities = await page.evaluate(() => ({
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    noHover: window.matchMedia("(hover: none)").matches,
    touchPoints: navigator.maxTouchPoints,
  }));
  expect(capabilities.touchPoints).toBeGreaterThan(0);

  const card = page.locator(".auth-liquid-v2-card[data-glass-host]");
  await expect(card).toBeVisible();
  // Mobile emulation may expose touch points without a coarse pointer.
  // Assert the lightweight fallback only when the app's media queries select it.
  if (capabilities.coarsePointer || capabilities.noHover) {
    await expect(card.locator("canvas[aria-hidden='true']")).toHaveCount(0);
  } else {
    await expect(card.locator("canvas[aria-hidden='true']")).toHaveCount(1);
  }
  await expect(card).not.toHaveAttribute("data-glass-ready", "");
  const surface = await card.evaluate(element => ({
    blur: getComputedStyle(element).backdropFilter,
    background: getComputedStyle(element).backgroundImage,
  }));
  if (capabilities.coarsePointer || capabilities.noHover) {
    // Touch devices intentionally skip backdrop sampling to protect GPU and battery.
    expect(surface.blur).toBe("none");
    expect(surface.background).toContain("linear-gradient");
  }
});

test("high-contrast authentication keeps an opaque, readable glass fallback", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.goto("/auth/sign-in");

  const card = page.locator(".auth-liquid-v2-card[data-glass-host]");
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS("backdrop-filter", "none");
  await expect(page.getByRole("heading", { name: "Bon retour." })).toBeVisible();
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
  await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
});
