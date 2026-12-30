import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const route = readFileSync(new URL("./route.ts", import.meta.url), "utf8");

describe("organization feedback request body limits", () => {
  it("bounds the public member submission before JSON parsing or database writes", () => {
    expect(route).toContain("readBoundedRequestText(request, 5_000)");
    expect(route).toContain('if (body.kind === "too_large")');
    expect(route).not.toContain("request.text()");
  });

  it("bounds administrator triage updates independently before parsing", () => {
    expect(route).toContain("readBoundedRequestText(request, 1_000)");
    expect(route).toContain('if (bodyResult.kind === "too_large")');
    expect(route).not.toContain("new TextEncoder().encode(raw)");
  });
});
