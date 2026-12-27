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
