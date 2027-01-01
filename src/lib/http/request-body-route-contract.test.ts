import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routes = [
  { name: "chat channels", path: "../../app/api/organizations/[organizationId]/chat/channels/route.ts", limit: "8_000" },
  { name: "API keys", path: "../../app/api/organizations/[organizationId]/developer/api-keys/route.ts", limit: "8_000" },
  { name: "webhooks", path: "../../app/api/organizations/[organizationId]/developer/webhooks/route.ts", limit: "8_000" },
  { name: "document templates", path: "../../app/api/organizations/[organizationId]/document-templates/route.ts", limit: "280_000" },
  { name: "organization forms", path: "../../app/api/organizations/[organizationId]/forms/route.ts", limit: "256_000" },
  { name: "organization form editor", path: "../../app/api/organizations/[organizationId]/forms/[formId]/route.ts", limit: "256_000" },
] as const;

describe("organization JSON API request size limits", () => {
  it("uses the streaming byte-bounded parser and returns 413 for oversized bodies", () => {
    for (const route of routes) {
      const source = readFileSync(new URL(route.path, import.meta.url), "utf8");
      expect(source, route.name).toContain("readBoundedJsonObject(request, " + route.limit + ")");
      expect(source, route.name).toContain("status: 413");
      expect(source, route.name).not.toContain("request.json()");
    }
  });
});
