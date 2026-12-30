import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isPublicIpAddress, normalizePreviewUrl, parseOpenGraphMetadata } from "./link-preview";
import { safeExternalHttpUrl } from "./safe-external-url";

describe("link preview URL safety", () => {
  it.each([
    "127.0.0.1", "10.2.3.4", "172.16.0.1", "192.168.1.1",
    "169.254.169.254", "100.64.0.1", "224.0.0.1",
  ])("blocks non-public IPv4 address %s", address => {
    expect(isPublicIpAddress(address, 4)).toBe(false);
  });

  it.each(["::1", "fc00::1", "fe80::1", "ff02::1", "2001:db8::1", "2002::1"])(
    "blocks non-public IPv6 address %s", address => {
      expect(isPublicIpAddress(address, 6)).toBe(false);
    },
  );

  it("allows globally routable addresses", () => {
    expect(isPublicIpAddress("1.1.1.1", 4)).toBe(true);
    expect(isPublicIpAddress("2606:4700:4700::1111", 6)).toBe(true);
  });

  it.each([
    "file:///etc/passwd",
    "javascript:alert(1)",
    "http://localhost/admin",
    "https://127.0.0.1/",
    "http://[::1]/",
    "http://169.254.169.254/latest/meta-data",
    "https://user:secret@example.com/",
    "https://example.com:8443/",
    "https://service.internal/",
  ])("rejects unsafe URL %s", value => {
    expect(() => normalizePreviewUrl(value)).toThrow();
  });

  it("normalizes fragments and accepts public web URLs", () => {
    expect(normalizePreviewUrl("https://example.com/path#section").toString()).toBe("https://example.com/path");
  });
});

describe("Open Graph metadata parsing", () => {
  it("reads Open Graph, Twitter and standard metadata regardless of attribute order", () => {
    const html = `<html><head>
      <meta content="A &amp; B" property="og:title">
      <meta name='description' content='A useful description'>
      <meta property='og:site_name' content='Example'>
      <meta content='/assets/preview.webp' property='og:image'>
    </head></html>`;
    expect(parseOpenGraphMetadata(html, "https://example.com/article")).toEqual({
      title: "A & B",
      description: "A useful description",
      siteName: "Example",
      imageUrl: "https://example.com/assets/preview.webp",
    });
  });

  it("falls back to the document title and rejects unsafe image schemes", () => {
    const html = `<html><head><title>Article title</title><meta property="og:image" content="javascript:alert(1)"></head></html>`;
    const result = parseOpenGraphMetadata(html, "https://example.com/");
    expect(result.title).toBe("Article title");
    expect(result.imageUrl).toBeNull();
  });

  it("bounds extracted metadata", () => {
    const html = `<head><meta property="og:title" content="${"x".repeat(300)}"></head>`;
    expect(parseOpenGraphMetadata(html, "https://example.com/").title).toHaveLength(180);
  });
});

describe("external link navigation safety", () => {
  it.each([
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
    "https://user:secret@example.com/",
    "https://example.com:8443/",
    "http://localhost/admin",
    "https://service.internal/",
    "https://127.0.0.1/",
    "http://[::1]/",
  ])("rejects unsafe browser destination %s", value => {
    expect(safeExternalHttpUrl(value)).toBeNull();
  });

  it("accepts standard HTTP and HTTPS destinations and preserves fragments", () => {
    expect(safeExternalHttpUrl("https://example.com/article#section")).toBe("https://example.com/article#section");
    expect(safeExternalHttpUrl("http://example.com:80/path")).toBe("http://example.com/path");
  });

  it("rejects empty and oversized destinations", () => {
    expect(safeExternalHttpUrl("")).toBeNull();
    expect(safeExternalHttpUrl("https://example.com/" + "x".repeat(2050))).toBeNull();
  });
});

describe("social metadata integration", () => {
  it("uses an absolute canonical base and one branded image for Open Graph and Twitter", () => {
    const layout = readFileSync(resolve(process.cwd(), "src/app/layout.tsx"), "utf8");
    const siteUrl = readFileSync(resolve(process.cwd(), "src/lib/site-url.ts"), "utf8");
    const imageRoute = readFileSync(resolve(process.cwd(), "src/app/opengraph-image.tsx"), "utf8");
    const twitterRoute = readFileSync(resolve(process.cwd(), "src/app/twitter-image.tsx"), "utf8");
    expect(layout).toContain("metadataBase: getPublicBaseUrl()");
    expect(layout).toContain('card: "summary_large_image"');
    expect(siteUrl).toContain("NEXT_PUBLIC_APP_URL");
    expect(siteUrl).toContain("VERCEL_PROJECT_PRODUCTION_URL");
    expect(siteUrl).toContain("FALLBACK_PUBLIC_ORIGIN");
    expect(imageRoute).toContain("width: 1200");
    expect(imageRoute).toContain("height: 630");
    expect(imageRoute).toContain('contentType = "image/png"');
    expect(imageRoute).toContain("PACTORA");
    expect(imageRoute).toContain("ONE PLATFORM. EVERY OPERATION.");
    expect(imageRoute).toContain("#F7F8FC");
    expect(imageRoute).toContain("#111B38");
    expect(imageRoute).toContain("#4722D9");
    expect(imageRoute).toContain("#174FDC");
    expect(imageRoute).toContain("VOTRE ACTIVITÉ, EN HARMONIE.");
    expect(imageRoute).toContain("Documents, opérations et équipes réunis");
    expect(imageRoute).toContain("Vos pôles, en un regard.");
    expect(imageRoute).toContain("Devis & factures");
    expect(imageRoute).toContain("Suivi & flux");
    expect(imageRoute).toContain("Accès & tâches");
    expect(imageRoute).toContain("GESTION · DOCUMENTS · COLLABORATION");
    expect(imageRoute).not.toContain("#c9343a");
    expect(imageRoute).not.toContain("125%");
    expect(imageRoute).not.toContain("99.9%");
    expect(imageRoute).not.toContain("<svg");
    expect(imageRoute).not.toContain("data:image/");
    expect(imageRoute).not.toContain("fetch(");
    expect(twitterRoute).toContain('from "./opengraph-image"');
    expect(twitterRoute).toContain("return OpenGraphImage();");
    const home = readFileSync(resolve(process.cwd(), "src/app/page.tsx"), "utf8");
    expect(home).toContain('type="application/ld+json"');
    expect(home).toContain('"@type": "Organization"');
    expect(home).toContain('"@type": "WebSite"');
    expect(home).toContain('"@type": "SoftwareApplication"');
    expect(home).toContain("/brand/symbols/pactora-symbol.svg");
    expect(home).toContain("getPublicOrigin()");
  });
});
