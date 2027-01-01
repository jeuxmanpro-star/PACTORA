import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const resolveRoute = readFileSync(new URL("./resolve/route.ts", import.meta.url), "utf8");
const downloadRoute = readFileSync(new URL("./download/route.ts", import.meta.url), "utf8");

describe("public receipt share request limits", () => {
  it("bounds the resolve request before parsing the share token", () => {
    expect(resolveRoute).toContain('readBoundedJsonObject(request, 4096)');
    expect(resolveRoute).toContain('status: 413');
    expect(resolveRoute).toContain('status: 400');
    expect(resolveRoute).not.toContain("request.json()");
  });

  it("bounds the PDF download request before resolving the share token", () => {
    expect(downloadRoute).toContain('readBoundedJsonObject(request, 4096)');
    expect(downloadRoute).toContain('status: 413');
    expect(downloadRoute).toContain('status: 400');
    expect(downloadRoute).not.toContain("request.json()");
  });

  it("keeps private receipt responses non-cacheable and protected from content sniffing", () => {
    expect(resolveRoute).toContain('"Cache-Control": "private, no-store, max-age=0"');
    expect(downloadRoute).toContain('"Cache-Control": "private, no-store, max-age=0"');
    expect(resolveRoute).toContain('"X-Content-Type-Options": "nosniff"');
    expect(downloadRoute).toContain('"X-Content-Type-Options": "nosniff"');
  });
});
