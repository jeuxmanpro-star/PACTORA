import { describe, expect, it } from "vitest";
import { safeNextPath } from "./auth-redirect";

describe("authentication callback destination", () => {
  const origin = "https://pactora.test";
  it.each([null, "", "https://evil.test", "//evil.test", "/\\evil.test", "/\nevil.test", "/\n/evil.test", "/\r/evil.test", "/\t/evil.test", "/\u0000/app"])("rejects unsafe destination %j", value => {
    expect(safeNextPath(value)).toBe("/app");
  });
  it.each(["/app", "/app/team?tab=members#invite", "/invite/accept?token=a%2Fb"])("preserves local destination %s", value => {
    expect(safeNextPath(value)).toBe(value);
    expect(new URL(safeNextPath(value), origin).origin).toBe(origin);
  });
});
