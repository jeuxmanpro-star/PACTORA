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
