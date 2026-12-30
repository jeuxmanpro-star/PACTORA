import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const studio = readFileSync(
  new URL("./[organizationId]/barcode-studio/barcode-studio.tsx", import.meta.url),
  "utf8",
);

describe("chargement différé du lecteur de codes-barres", () => {
  it("ne charge pas ZXing dans le bundle initial du générateur", () => {
    expect(studio).not.toContain('from "@zxing/browser"');
    expect(studio).toContain('await import("@zxing/browser")');
  });

  it("ne télécharge le moteur de lecture qu'au lancement du scan", () => {
    const scanStart = studio.indexOf("async function scanFile");
    const importPosition = studio.indexOf('await import("@zxing/browser")');
    const renderPosition = studio.indexOf("return <section");
    expect(scanStart).toBeGreaterThanOrEqual(0);
    expect(importPosition).toBeGreaterThan(scanStart);
    expect(importPosition).toBeLessThan(renderPosition);
  });
});
