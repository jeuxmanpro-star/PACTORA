import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Keep the HTTP security baseline and private-route cache policy from silently regressing.
const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");

describe("contrat des en-têtes HTTP de sécurité", () => {
  it("désactive les signatures de framework et conserve les protections navigateur essentielles", () => {
    expect(config).toContain("poweredByHeader: false");
    expect(config).toContain('X-Content-Type-Options", value: "nosniff"');
    expect(config).toContain('Strict-Transport-Security", value: "max-age=31536000"');
    expect(config).toContain('X-Frame-Options", value: "SAMEORIGIN"');
    expect(config).toContain("frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
    expect(config).toContain('Referrer-Policy", value: "strict-origin-when-cross-origin"');
    expect(config).toContain('X-Permitted-Cross-Domain-Policies", value: "none"');
    expect(config).toContain("Permissions-Policy");
    expect(config).toContain('camera=(self), microphone=(), geolocation=(self), payment=(), usb=(self), serial=(self)');
    expect(config).not.toMatch(/usb=\\(\\)|serial=\\(\\)|bluetooth=/);
  });

  it("empêche la mise en cache partagée et l’indexation des espaces privés et des API", () => {
    for (const route of ['source: "/app/:path*"', 'source: "/api/:path*"', 'source: "/auth/:path*"']) {
      expect(config).toContain(route);
    }
    expect(config).toContain('Cache-Control", value: "private, no-store, max-age=0"');
    expect(config).toContain('X-Robots-Tag", value: "noindex, nofollow, noarchive"');
  });

  it("applique une politique de non-référent aux portails publics à jeton", () => {
    for (const route of ['"/sign/:path*"', '"/supplier/:path*"', '"/receipt-share"', '"/share/:path*"', '"/invite/:path*"']) {
      expect(config).toContain(route);
    }
    expect(config).toContain('source: "/f/:path*"');
    expect(config).toContain('Referrer-Policy", value: "no-referrer"');
  });

  it("ne met pas en cache les formulaires publics accessibles par slug", () => {
    expect(config).toContain('source: "/f/:path*"');
    expect(config).toContain('Cache-Control", value: "private, no-store, max-age=0"');
    expect(config).toContain('Referrer-Policy", value: "no-referrer"');
  });
});
