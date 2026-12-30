import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const manifest = readFileSync(new URL("./manifest.ts", import.meta.url), "utf8");
const artwork = readFileSync(new URL("./pactora-icon-artwork.tsx", import.meta.url), "utf8");

describe("PACTORA installable icon contract", () => {
  it("provides the required 192px and 512px raster fallbacks", () => {
    expect(manifest).toContain('src: "/icon-192", sizes: "192x192", type: "image/png"');
    expect(manifest).toContain('src: "/icon-512", sizes: "512x512", type: "image/png"');
  });

  it("provides a dedicated safe-zone maskable icon", () => {
    expect(manifest).toContain('src: "/icon-512-maskable", sizes: "512x512", type: "image/png", purpose: "maskable"');
    expect(artwork).toContain('translate(64 64) scale(.72)');
  });

  it("keeps neutral browser chrome and the official mark palette", () => {
    expect(manifest).toContain('theme_color: "#FBFBFA"');
    expect(artwork).toContain('fill="#4722D9"');
    expect(artwork).toContain('fill="#174FDC"');
  });
});
