import path from "node:path";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: "55mb" } },
  webpack(config) {
    // The published editor package's export map is inconsistent in the npm
    // artifact. Resolve its declared ESM entry directly to keep the editor usable.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@ascentsparksoftware/react-image-editor": path.resolve(
        process.cwd(),
        "node_modules/@ascentsparksoftware/react-image-editor/dist/index.js",
      ),
    };
    return config;
  },
};

export default withWorkflow(nextConfig);
