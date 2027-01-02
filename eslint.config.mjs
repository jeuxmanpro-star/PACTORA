import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [".next/**", "node_modules/**", "coverage/**", "public/pdf.worker.mjs",
      // Pinned third-party Liquid Glass sources are preserved verbatim upstream.
      "src/components/liquid-glass/**"],
  },
];

export default eslintConfig;
