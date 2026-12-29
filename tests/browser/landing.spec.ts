import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("public landing page exposes useful search metadata and a clear primary journey", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/");
  const sitemapResponse = await page.request.get("/sitemap.xml");
  expect(sitemapResponse.ok()).toBeTruthy();
  const sitemap = await sitemapResponse.text();
  expect(sitemap).toContain("/demo");
  expect(sitemap).toContain("/demo/atelier-commercial");
  expect(sitemap).not.toContain("/auth/");
  expect(sitemap).not.toContain("/app/");
  await expect(page).toHaveTitle(/PACTORA.*gestion d’entreprise/i);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /documents, devis, factures, trésorerie, contrats et collaboration/i,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /index/);
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "fr_BF");
  const socialImage = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(socialImage).toBeTruthy();
  const socialImageResponse = await page.request.get(socialImage!);
  expect(socialImageResponse.ok()).toBeTruthy();
  expect(socialImageResponse.headers()["content-type"]).toContain("image/png");

  // Keep both generated share-card routes covered: Twitter reuses the same
  // Satori artwork, but Next.js serves it through a separate metadata route.
  const twitterImageResponse = await page.request.get("/twitter-image");
  expect(twitterImageResponse.ok()).toBeTruthy();
  expect(twitterImageResponse.headers()["content-type"]).toContain("image/png");

  for (const [iconPath, expectedSize] of [
    ["/icon-192", 192],
    ["/icon-512", 512],
    ["/icon-512-maskable", 512],
  ] as const) {
    const iconResponse = await page.request.get(iconPath);
    expect(iconResponse.ok(), `${iconPath} should be generated successfully`).toBeTruthy();
    expect(iconResponse.headers()["content-type"]).toContain("image/png");
    const png = await iconResponse.body();
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(expectedSize);
    expect(png.readUInt32BE(20)).toBe(expectedSize);
  }

  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", /PACTORA/);
  await expect(page.getByRole("heading", { name: /Votre activité/ })).toBeVisible();
  const signupLinks = page.getByRole("link", { name: /Créer mon espace/ });
  await expect(signupLinks).toHaveCount(2);
  await expect(signupLinks.first()).toHaveAttribute("href", "/auth/sign-up");
  await expect(signupLinks.last()).toHaveAttribute("href", "/auth/sign-up");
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

  await page.goto("/demo");
  await expect(page).toHaveTitle(/Démonstration interactive/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /sans créer de compte/);
  await page.goto("/demo/atelier-commercial");
  await expect(page).toHaveTitle(/Atelier commercial.*Démo PACTORA/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Les données restent dans votre navigateur/);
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

for (const mode of ["light", "dark"] as const) {
  test(`public marketing and demo pages pass WCAG automated checks in ${mode} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });

    for (const path of ["/", "/demo", "/demo/atelier-commercial"]) {
      await page.goto(path);
      await expect(page.locator("body")).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        results.violations.map(({ id, impact, nodes }) => ({
          id,
          impact,
          targets: nodes.map(node => node.target),
        })),
        `${path} accessibility violations in ${mode} mode`,
      ).toEqual([]);
    }
  });
}
