import path from "node:path";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: "55mb" } },
  webpack(config, { isServer }) {
    // pdfme 6.2.8 pulls Node-only converter modules into its browser entry.
    // Those APIs are not used by the Designer canvas; keep the browser build
    // free of Node core modules while preserving the editor and PDF generator.
    config.resolve.alias = {
      ...config.resolve.alias,
      "node:fs": false,
      "node:fs/promises": false,
      "node:module": false,
      "node:url": false,
      "node:zlib": false,
    };
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      "fs/promises": false,
      module: false,
      url: false,
      zlib: false,
    };
    // Keep PDF background imports available in the Designer. Webpack does
    // not resolve Node's explicit URI scheme through resolve.alias, so strip
    // the prefix and let the browser-safe fallbacks above exclude Node APIs.
    const webpackRuntime = require("next/dist/compiled/webpack/webpack") as {
      NormalModuleReplacementPlugin: new (
        resourceRegExp: RegExp,
        replacement: (resource: { request: string }) => void,
      ) => object;
    };
    if (!isServer) {
      config.plugins.push(
        new webpackRuntime.NormalModuleReplacementPlugin(/^node:/, (resource) => {
          resource.request = resource.request.replace(/^node:/, "");
        }) as never,
      );
    }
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
