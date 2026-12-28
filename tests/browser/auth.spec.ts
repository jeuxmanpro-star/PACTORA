import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("navigation, password visibility, error feedback and theme persistence", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("link", { name: "Créer mon espace" }).first().click();
  await expect(page.getByRole("heading", { name: "Créez votre compte." })).toBeVisible();
  const password = page.getByLabel("Mot de passe", { exact: true });
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Afficher le mot de passe" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Masquer le mot de passe" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Masquer le mot de passe" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("link", { name: "Se connecter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bon retour." })).toBeVisible();
  await page.getByLabel("Adresse e-mail").fill("test@example.com");
  await page.getByLabel("Mot de passe", { exact: true }).fill("valid-password");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  // The test server deliberately has no Supabase credentials: failure must be actionable.
  await expect(page.locator(".auth-v2-error")).toContainText("pas encore configuré");
  await page.getByRole("button", { name: "Activer le mode sombre" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Activer le mode clair" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("confirmation and invalid invitation expose understandable states", async ({ page }) => {
  await page.goto("/auth/sign-in?error=confirmation");
  await expect(page.getByRole("status")).toContainText("invalide ou a expiré");
  await page.goto("/invite/accept?token=invalid");
  await expect(page.locator(".auth-v2-error")).toContainText("incomplet ou invalide");
  await expect(page.getByRole("link", { name: "PACTORA ONE PLATFORM. EVERY OPERATION." })).toBeVisible();
});

test("account recovery remains actionable for missing, invalid and expired links", async ({ page }) => {
  await page.goto("/auth/sign-in");
  await page.getByRole("link", { name: "Réinitialiser le mot de passe" }).click();
  await expect(page.getByRole("heading", { name: "Mot de passe oublié ?" })).toBeVisible();
  await page.getByLabel("Adresse e-mail").fill("test@example.com");
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(page.locator(".auth-v2-error")).toContainText("pas encore configuré");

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
  test(`public authentication pages: ${mode} mode and accessibility`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    for (const path of ["/auth/sign-in", "/auth/sign-up", "/auth/forgot-password", "/auth/forgot-password?error=link", "/auth/update-password", "/invite/accept?token=invalid"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
      const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.map(node => node.target) }))).toEqual([]);
    }
  });
}

test("keyboard navigation and high contrast retain usable controls", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.goto("/auth/sign-in");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "PACTORA ONE PLATFORM. EVERY OPERATION." })).toBeFocused();
  await expect(page.getByRole("link", { name: "PACTORA ONE PLATFORM. EVERY OPERATION." })).toHaveCSS("outline-width", "3px");
  await expect(page.getByRole("link", { name: "PACTORA ONE PLATFORM. EVERY OPERATION." })).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Activer le mode sombre" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Adresse e-mail")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Mot de passe", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Afficher le mot de passe" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Mot de passe", { exact: true })).toHaveAttribute("type", "text");
});


test("security response headers protect browser content and private auth pages", async ({ page }) => {
  const publicResponse = await page.goto("/");
  expect(publicResponse?.headers()["x-content-type-options"]).toBe("nosniff");
  expect(publicResponse?.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  expect(publicResponse?.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(publicResponse?.headers()["x-permitted-cross-domain-policies"]).toBe("none");
  expect(publicResponse?.headers()["permissions-policy"]).toContain("camera=(self)");
  expect(publicResponse?.headers()["permissions-policy"]).toContain("geolocation=(self)");
  expect(publicResponse?.headers()["permissions-policy"]).not.toContain("geolocation=()");

  const authResponse = await page.goto("/auth/sign-in");
  expect(authResponse?.headers()["cache-control"]).toContain("no-store");

  for (const path of [
    "/invite/accept?token=invalid",
    "/sign/invalid",
    "/supplier/invalid",
    "/supplier-rfq",
    "/receipt-share",
    "/share/personal/invalid",
  ]) {
    const response = await page.goto(path);
    expect(response?.headers()["cache-control"], path).toContain("no-store");
    expect(response?.headers()["x-robots-tag"], path).toContain("noindex");
    expect(response?.headers()["referrer-policy"], path).toBe("no-referrer");
  }

  // Public form pages contain tenant-authored content and must never enter shared caches.
  const publicFormResponse = await page.goto("/f/security-regression-slug");
  expect(publicFormResponse?.headers()["cache-control"]).toContain("no-store");
  expect(publicFormResponse?.headers()["referrer-policy"]).toBe("no-referrer");
});

test("unknown routes show the branded recovery path", async ({ page }) => {
  const response = await page.goto("/this-route-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Cette page a pris un autre chemin." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Retour à l’accueil" })).toHaveAttribute("href", "/");
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
});
