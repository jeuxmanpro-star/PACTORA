import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Browser specs are executed separately by Playwright, not as Vitest tests.
    exclude: [...configDefaults.exclude, "tests/browser/**"],
  },
});
