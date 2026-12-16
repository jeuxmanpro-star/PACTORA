import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../app/manifest";

const worker = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
const layout = readFileSync(resolve(process.cwd(), "src/app/layout.tsx"), "utf8");
const offlinePage = readFileSync(resolve(process.cwd(), "src/app/offline/page.tsx"), "utf8");

describe("PACTORA installability", () => {
  it("publishes a French standalone manifest with correctly sized app icons", () => {
    const result = manifest();
    expect(result.name).toContain("PACTORA");
    expect(result.short_name).toBe("PACTORA");
    expect(result.lang).toBe("fr-FR");
    expect(result.display).toBe("standalone");
    expect(result.start_url).toBe("/");
    expect(result.scope).toBe("/");
    expect(result.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ src: "/icons/pactora-192.svg", sizes: "192x192" }),
      expect.objectContaining({ src: "/icons/pactora-512.svg", sizes: "512x512" }),
    ]));
  });

  it("registers the worker only from a secure browser context", () => {
    expect(layout).toContain("<ServiceWorkerRegistration />");
    expect(layout).toContain('manifest: "/manifest.webmanifest"');
    const registration = readFileSync(
      resolve(process.cwd(), "src/app/service-worker-registration.tsx"),
      "utf8",
    );
    expect(registration).toContain("window.isSecureContext");
    expect(registration).toContain('register("/sw.js", { scope: "/" })');
  });
});

describe("offline cache privacy contract", () => {
  it("only intercepts same-origin GET requests", () => {
    expect(worker).toContain('if (request.method !== "GET") return;');
    expect(worker).toContain("url.origin !== self.location.origin");
  });

  it("does not cache authenticated page responses or private API traffic", () => {
    expect(worker).toContain('url.pathname === "/"');
    expect(worker).toContain('return (await cache.match("/offline")) || Response.error();');
    expect(worker).toContain('url.pathname.startsWith("/_next/static/")');
    expect(worker).not.toContain('cache.put(url.pathname, response.clone())');
    expect(worker).not.toContain('url.pathname.startsWith("/api/")');
    expect(offlinePage).toMatch(/Vos documents,\\s*paiements et opérations privées ne sont pas enregistrés hors ligne\\./);
  });

  it("keeps the static cache bounded and removes superseded versions", () => {
    expect(worker).toContain('key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME');
    expect(worker).toContain("if (keys.length > 120)");
  });
});
