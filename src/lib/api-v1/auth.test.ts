import { describe, expect, it } from "vitest";
import { extractApiV1Secret } from "./credentials";

describe("developer API bearer credentials", () => {
  it("accepts a PACTORA live key in a Bearer header", () => {
    const secret = `pact_live_${"a".repeat(43)}`;
    const request = new Request("https://pactora.example/api/v1/forms", {
      headers: { authorization: `Bearer ${secret}` },
    });

    expect(extractApiV1Secret(request)).toBe(secret);
  });

  it("rejects missing, malformed, short and non-Bearer credentials", () => {
    const requests = [
      new Request("https://pactora.example/api/v1/forms"),
      new Request("https://pactora.example/api/v1/forms", { headers: { authorization: "Basic abc" } }),
      new Request("https://pactora.example/api/v1/forms", { headers: { authorization: "Bearer pact_live_short" } }),
      new Request("https://pactora.example/api/v1/forms", { headers: { authorization: `Bearer ${"a".repeat(64)}` } }),
    ];

    for (const request of requests) expect(extractApiV1Secret(request)).toBeNull();
  });

  it("does not accept credentials with whitespace or extra authorization values", () => {
    const key = `pact_live_${"b".repeat(43)}`;
    const requests = [
      new Request("https://pactora.example/api/v1/forms", { headers: { authorization: `Bearer  ${key}` } }),
      new Request("https://pactora.example/api/v1/forms", { headers: { authorization: `Bearer ${key} extra` } }),
    ];

    for (const request of requests) expect(extractApiV1Secret(request)).toBeNull();
  });
});
