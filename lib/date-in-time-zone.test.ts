import { describe, expect, it } from "vitest";
import { dateInTimeZone } from "./date-in-time-zone";

describe("dateInTimeZone", () => {
  it("uses the organization's calendar day instead of the server UTC day", () => {
    const instant = new Date("2026-12-28T00:30:00.000Z");

    expect(dateInTimeZone(instant, "America/Los_Angeles")).toBe("2026-12-27");
    expect(dateInTimeZone(instant, "Africa/Ouagadougou")).toBe("2026-12-28");
  });

  it("handles the end of a local calendar day", () => {
    const instant = new Date("2026-12-28T23:30:00.000Z");

    expect(dateInTimeZone(instant, "Africa/Ouagadougou")).toBe("2026-12-28");
    expect(dateInTimeZone(instant, "Asia/Tokyo")).toBe("2026-12-29");
  });

  it("rejects invalid instants and invalid IANA time zones", () => {
    expect(() => dateInTimeZone(new Date(Number.NaN), "UTC")).toThrow(RangeError);
    expect(() => dateInTimeZone(new Date("2026-12-28T12:00:00Z"), "Not/A_Time_Zone")).toThrow(RangeError);
  });
});
