import path from "node:path";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // A narrow CSP baseline adds clickjacking and document-base protections without guessing script/style allowlists.
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
          // LOCUS uses geolocation only after explicit consent. Thermal receipts use same-origin WebUSB/Web Serial after a user-initiated browser permission prompt.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=(), usb=(self), serial=(self)" },
        ],
      },
      {
        source: "/app/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      {
        source: "/auth/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      // Public forms use unguessable slugs and may display tenant-authored content.
      // Keep their HTML out of browser/shared caches and prevent slug leakage via Referer.
      {
        source: "/f/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      // Token-bearing public portals must never be cached or indexed by shared infrastructure.
      ...["/sign/:path*", "/supplier/:path*", "/supplier-rfq", "/receipt-share", "/share/:path*", "/invite/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
    ];
  },
  experimental: {
    serverActions: { bodySizeLimit: "55mb" },
    // The workspace bundles many document editors and native processing packages.
    // Keep production builds inside standard 8 GB CI/build containers.
    webpackMemoryOptimizations: true,
  },
  webpack(config, { isServer, webpack }) {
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
    if (!isServer) {
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource: { request: string }) => {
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
