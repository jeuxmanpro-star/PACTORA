import path from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Next.js keeps JSX untransformed for its own compiler. Vitest runs through Vite,
  // so force the automatic JSX runtime here to transform imported .tsx modules.
  esbuild: {
    jsx: "automatic",
    tsconfigRaw: {
      compilerOptions: {
        jsx: "react-jsx",
        jsxImportSource: "react",
      },
    },
  },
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
