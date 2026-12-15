import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isPublicIpAddress, normalizePreviewUrl, parseOpenGraphMetadata, remainingRequestTime, secondsUntilNextUtcMidnight } from "./link-preview";
import { safeExternalHttpUrl } from "./safe-external-url";
import { PACTORA_PREVIEW_VARIANTS } from "./pactora-preview-variants";
import { resolvePublicMetadataBase } from "./metadata-base";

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
    // WHATWG URL canonicalizes legacy numeric IPv4 spellings before hostname validation.
    "https://2130706433/", "https://0x7f000001/", "https://0177.0.0.1/",
    "https://localhost./", "https://preview.localhost/", "https://host.test/",
  ])("rejects unsafe URL %s", value => {
    expect(() => normalizePreviewUrl(value)).toThrow();
  });

  it("normalizes fragments, host casing and trailing dots", () => {
    expect(normalizePreviewUrl("https://EXAMPLE.com./path#section").toString()).toBe("https://example.com/path");
  });

  it("calculates the real UTC quota reset boundary", () => {
    expect(secondsUntilNextUtcMidnight(new Date("2026-12-14T23:59:30.000Z"))).toBe(30);
    expect(secondsUntilNextUtcMidnight(new Date("2026-12-14T00:00:00.000Z"))).toBe(86400);
  });

  it("keeps DNS and every redirect inside one shared wall-clock budget", () => {
    expect(remainingRequestTime(10_000, 6_000)).toBe(4_000);
    expect(() => remainingRequestTime(10_000, 10_000)).toThrow("délai global");
    expect(() => remainingRequestTime(10_000, 10_001)).toThrow("délai global");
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

  it("uses Twitter fallbacks, keeps the first metadata value and ignores body metadata", () => {
    const html = `<html><head>
      <meta name="twitter:title" content="Twitter title">
      <meta name="twitter:title" content="Later duplicate">
      <meta name="twitter:description" content="Twitter description">
      <meta name="twitter:image" content="../social/card.png">
    </head><body><meta property="og:title" content="Body title"></body></html>`;
    expect(parseOpenGraphMetadata(html, "https://example.com/articles/current")).toEqual({
      title: "Twitter title",
      description: "Twitter description",
      siteName: "",
      imageUrl: "https://example.com/social/card.png",
    });
  });

  it("bounds extracted metadata and strips encoded control characters", () => {
    const html = `<head><meta property="og:title" content="${"x".repeat(300)}"><meta property="og:description" content="Safe&#x1f; text"></head>`;
    const result = parseOpenGraphMetadata(html, "https://example.com/");
    expect(result.title).toHaveLength(180);
    expect(result.description).toBe("Safe text");
  });
});

describe("additional network boundary cases", () => {
  it.each([
    "192.0.0.1", "192.0.2.10", "192.88.99.1", "198.18.0.1",
    "198.51.100.10", "203.0.113.10", "240.0.0.1",
  ])("blocks reserved IPv4 range %s", address => {
    expect(isPublicIpAddress(address, 4)).toBe(false);
  });

  it.each(["2001:10::1", "2001:db8:1::1", "2002:c000:0201::1", "3fff::1", "2620:4f:8000::1"])(
    "blocks special-purpose IPv6 range %s", address => {
      expect(isPublicIpAddress(address, 6)).toBe(false);
    },
  );

  it("preserves query parameters while removing fragments from cache identity", () => {
    expect(normalizePreviewUrl("https://Example.com/catalog?ref=share#details").toString())
      .toBe("https://example.com/catalog?ref=share");
  });

  it("rejects oversized and malformed preview URL inputs", () => {
    expect(() => normalizePreviewUrl("https://example.com/" + "a".repeat(2048))).toThrow();
    expect(() => normalizePreviewUrl("")).toThrow();
    expect(() => normalizePreviewUrl("https://example.com:8080/")).toThrow();
    expect(() => normalizePreviewUrl("http://example.com:443/")).toThrow();
  });
});

describe("external preview link fallback", () => {
  it.each(["javascript:alert(1)", "data:text/html,hello", "file:///etc/passwd", "https://user:pass@example.com", "https://example.com:8443"])(
    "rejects unsafe fallback destination %s", value => {
      expect(safeExternalHttpUrl(value)).toBeNull();
    },
  );

  it("allows normalized HTTP and HTTPS destinations", () => {
    expect(safeExternalHttpUrl("https://example.com/article#section")).toBe("https://example.com/article#section");
    expect(safeExternalHttpUrl("http://example.com:80/path")).toBe("http://example.com/path");
  });
});

describe("organization-scoped cache conflict target", () => {
  it("matches the cache composite primary key", () => {
    const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/20261214001800_link_preview_cache_and_quota.sql"), "utf8");
    const route = readFileSync(resolve(process.cwd(), "src/app/api/link-preview/route.ts"), "utf8");
    expect(migration).toContain("primary key (organization_id, url_hash)");
    expect(route).toContain('onConflict: "organization_id,url_hash"');
    expect(migration).toContain("primary key (user_id, period_start, action_type)");
    expect(migration).toContain("target_action text default 'metadata'");
    expect(route).toContain('target_action: "metadata"');
    const imageRoute = readFileSync(resolve(process.cwd(), "src/app/api/link-preview/image/route.ts"), "utf8");
    expect(imageRoute).toContain('target_action: "image"');
    expect(imageRoute).toContain("secondsUntilNextUtcMidnight()");
  });
});

describe("canonical PACTORA social preview contract", () => {
  const layout = readFileSync(resolve(process.cwd(), "src/app/layout.tsx"), "utf8");
  const imageCss = readFileSync(resolve(process.cwd(), "src/components/link-preview-card.css"), "utf8");
  const publicImage = resolve(process.cwd(), "public/brand/pactora-social-preview.webp");

  it("uses one canonical static WebP for Open Graph and Twitter", () => {
    expect(layout).toContain('const PACTORA_SOCIAL_IMAGE = "/brand/pactora-social-preview.webp"');
    expect(layout).toContain("url: PACTORA_SOCIAL_IMAGE");
    expect(layout).toContain("images: [{ url: PACTORA_SOCIAL_IMAGE, alt: \"PACTORA — One platform. Every operation.\" }]");
    expect(layout).toContain('type: "image/webp"');
    expect(existsSync(publicImage)).toBe(true);
    expect(existsSync(resolve(process.cwd(), "src/app/twitter-image.tsx"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "src/app/opengraph-image.tsx"))).toBe(false);
  });


  it("publishes an absolute canonical page URL and descriptive Twitter image alt", () => {
    expect(layout).toContain('url: "/"');
    expect(layout).toContain('images: [{ url: PACTORA_SOCIAL_IMAGE, alt: "PACTORA — One platform. Every operation." }]');
  });

  it("uses deterministic in-app visuals without changing the canonical social banner", () => {
    const card = readFileSync(resolve(process.cwd(), "src/components/link-preview-card.tsx"), "utf8");
    expect(card).toContain("selectPactoraPreviewVariant");
    expect(card).toContain("src={brandVariant.src}");
    expect(imageCss).toContain(".link-preview-brand-image { object-fit: cover; }");
    expect(imageCss).not.toContain("pactora-social-preview.webp");
    expect(PACTORA_PREVIEW_VARIANTS).toHaveLength(9);
    for (const asset of PACTORA_PREVIEW_VARIANTS) {
      expect(existsSync(resolve(process.cwd(), "public", asset.replace(/^\\//, "")))).toBe(true);
    }
  });

  it("verifies the committed WebP bytes and their 1200 by 630 dimensions", () => {
    expect(layout).toContain("width: 1200");
    expect(layout).toContain("height: 630");
    expect(existsSync(publicImage)).toBe(true);
    const image = readFileSync(publicImage);
    expect(image.toString("ascii", 0, 4)).toBe("RIFF");
    expect(image.toString("ascii", 8, 12)).toBe("WEBP");
    expect(image.toString("ascii", 12, 16)).toBe("VP8X");
    expect(image.readUIntLE(24, 3) + 1).toBe(1200);
    expect(image.readUIntLE(27, 3) + 1).toBe(630);
  });
});

describe("public social metadata origin", () => {
  it("uses a normalized HTTPS origin for production metadata", () => {
    expect(resolvePublicMetadataBase("https://PACTORA.com/workspace")?.href).toBe("https://pactora.com/");
  });
  it.each(["http://pactora.example", "https://localhost", "https://127.0.0.1", "https://192.168.1.2", "https://[::1]", "https://[fc00::1]", "https://app.internal", "https://app.test", "https://app.example", "https://singlelabel", "https://2130706433", "https://0x7f000001", "https://0177.0.0.1", "https://user:pass@example.com", "https://example.com/?x=1", "https://example.com/#x"])("rejects unsafe production metadata base %s", value => {
    expect(resolvePublicMetadataBase(value, "production")).toBeUndefined();
  });
  it("rejects nonstandard ports for production metadata origins", () => {
    expect(resolvePublicMetadataBase("https://pactora.example:8443", "production")).toBeUndefined();
    expect(resolvePublicMetadataBase("https://pactora.com:443", "production")?.href).toBe("https://pactora.com/");
  });
  it("permits HTTP loopback only in development", () => {
    expect(resolvePublicMetadataBase("http://localhost:3000", "development")?.href).toBe("http://localhost:3000/");
    expect(resolvePublicMetadataBase("http://localhost:3000", "production")).toBeUndefined();
  });
  it("falls through an invalid local override to the production Vercel origin", () => {
    expect(resolvePublicMetadataBase(
      ["http://localhost:3000", "pactora.vercel.app", "deployment.vercel.app"],
      "production",
    )?.href).toBe("https://pactora.vercel.app/");
  });
  it("selects the first valid deployment origin", () => {
    expect(resolvePublicMetadataBase(
      ["not a url", "https://feature-branch.vercel.app", "https://pactora.com"],
      "production",
    )?.href).toBe("https://feature-branch.vercel.app/");
  });
  it("returns undefined only when every candidate is invalid", () => {
    expect(resolvePublicMetadataBase(
      ["http://localhost:3000", "http://example.com", "https://app.internal"],
      "production",
    )).toBeUndefined();
  });
});
