import { describe, expect, it } from "vitest";
import { safeNotificationHref } from "./safe-notification-href";

describe("safeNotificationHref", () => {
  const fallback = "/app/organization-id/notifications";

  it("keeps a valid same-origin path, query and hash", () => {
    expect(safeNotificationHref("/app/organization-id/receivables?state=late#top", "organization-id"))
      .toBe("/app/organization-id/receivables?state=late#top");
  });

  it.each([
    "https://attacker.example/phishing",
    "//attacker.example/phishing",
    "///attacker.example/phishing",
    "\\\\attacker.example\\phishing",
    "/\\\\attacker.example/phishing",
    "javascript:alert(1)",
    "",
  ])("replaces an unsafe destination: %s", (value) => {
    expect(safeNotificationHref(value, "organization-id")).toBe(fallback);
  });
});
