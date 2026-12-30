import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Use Vite's official React transform so imported TSX components are parsed
  // consistently by Vitest instead of relying on Next's JSX-preserve setting.
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
    },
  },
  test: {
    // Browser specs are executed separately by Playwright, not as Vitest tests.
    exclude: [...configDefaults.exclude, "tests/browser/**"],
  },
});
