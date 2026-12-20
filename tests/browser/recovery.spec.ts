import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("the sign-in screen leads to an actionable password reset request", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/auth/sign-in");
  await page.getByRole("link", { name: "Réinitialiser le mot de passe" }).click();
  await expect(page.getByRole("heading", { name: "Mot de passe oublié ?" })).toBeVisible();
  await page.getByLabel("Adresse e-mail").fill("test@example.com");
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  // The test server deliberately has no Supabase credentials: failure must be actionable.
  await expect(page.locator(".auth-v2-error")).toContainText("pas encore configuré");
  await page.getByRole("link", { name: "Se connecter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bon retour." })).toBeVisible();
  expect(errors).toEqual([]);
});

test("an invalid or expired reset link explains how to get a new one", async ({ page }) => {
  await page.goto("/auth/callback?token_hash=invalid&type=recovery");
  await expect(page).toHaveURL(/\/auth\/forgot-password\?error=link$/);
  await expect(page.getByRole("status")).toContainText("invalide ou a expiré");
  await page.goto("/auth/update-password");
  await expect(page.getByRole("heading", { name: "Lien expiré." })).toBeVisible();
  await expect(page.getByLabel("Nouveau mot de passe")).toHaveCount(0);
  await page.getByRole("link", { name: "Demander un nouveau lien" }).click();
  await expect(page.getByRole("heading", { name: "Mot de passe oublié ?" })).toBeVisible();
});

for (const mode of ["light", "dark"] as const) {
  test(`account recovery pages: ${mode} mode and accessibility`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    for (const path of ["/auth/forgot-password", "/auth/forgot-password?error=link", "/auth/update-password"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.map(node => node.target) }))).toEqual([]);
    }
  });
}
