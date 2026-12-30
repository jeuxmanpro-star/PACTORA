import { expect, test } from "@playwright/test";

const publicSurfaces = [
  "/",
  "/auth/sign-in",
  "/demo",
  "/demo/atelier-commercial",
] as const;

const viewportWidths = [320, 375, 768, 1280] as const;

test("public experience reflows without page-level horizontal scrolling", async ({ page }) => {
  for (const width of viewportWidths) {
    await page.setViewportSize({ width, height: 900 });

    for (const path of publicSurfaces) {
      const response = await page.goto(path);
      expect(response?.ok(), `${path} should load at ${width}px`).toBeTruthy();
      await expect(page.locator("body")).toBeVisible();

      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));

      expect(
        Math.max(dimensions.document, dimensions.body),
        `${path} overflows horizontally at ${width}px: ${JSON.stringify(dimensions)}`,
      ).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
  }
});

test("demo navigation remains reachable inside its own scroll area on narrow phones", async ({ page }) => {
  for (const width of [320, 375] as const) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto("/demo");
    const navigation = page.getByRole("navigation", { name: "Navigation de démonstration" });
    await expect(navigation).toBeVisible();

    const buttons = navigation.getByRole("button");
    const lastButton = buttons.last();
    await lastButton.scrollIntoViewIfNeeded();
    await expect(lastButton).toBeInViewport();

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      navigation: document.querySelector<HTMLElement>('[aria-label="Navigation de démonstration"]')?.scrollWidth ?? 0,
      navigationClient: document.querySelector<HTMLElement>('[aria-label="Navigation de démonstration"]')?.clientWidth ?? 0,
      navigationOverflow: document.querySelector<HTMLElement>('[aria-label="Navigation de démonstration"]') ? getComputedStyle(document.querySelector<HTMLElement>('[aria-label="Navigation de démonstration"]')!).overflowX : "",
      lastTargetHeight: document.querySelector<HTMLElement>('[aria-label="Navigation de démonstration"] button:last-child')?.getBoundingClientRect().height ?? 0,
    }));

    expect(
      Math.max(dimensions.document, dimensions.body),
      `demo page should not overflow at ${width}px: ${JSON.stringify(dimensions)}`,
    ).toBeLessThanOrEqual(dimensions.viewport + 1);
    expect(dimensions.navigation).toBeGreaterThanOrEqual(dimensions.navigationClient);
    expect(dimensions.navigationOverflow).toBe("auto");
    expect(dimensions.lastTargetHeight).toBeGreaterThanOrEqual(44);
  }
});
