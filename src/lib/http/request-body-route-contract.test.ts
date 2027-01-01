import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routes = [
  ["chat channels", "../../app/api/organizations/[organizationId]/chat/channels/route.ts"],
  ["API keys", "../../app/api/organizations/[organizationId]/developer/api-keys/route.ts"],
  ["webhooks", "../../app/api/organizations/[organizationId]/developer/webhooks/route.ts"],
] as const;

describe("bounded organization JSON endpoints", () => {
  it("caps request bytes before parsing and returns 413 for oversized bodies", () => {
    for (const [name, path] of routes) {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      expect(source, name).toContain("readBoundedJsonObject(request, 8_000)");
      expect(source, name).toContain("status: 413");
      expect(source, name).not.toContain("request.json()");
    }
  });
});
