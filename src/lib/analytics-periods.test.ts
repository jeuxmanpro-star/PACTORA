import { describe, expect, it } from "vitest";
import { getLastTwelveAnalyticsMonths } from "./analytics-periods";

describe("analytics calendar periods", () => {
  it("uses the organization's timezone to determine the current month", () => {
    const now = new Date("2027-01-01T00:30:00.000Z");
    expect(getLastTwelveAnalyticsMonths(now, "fr-FR", "America/Los_Angeles").at(-1)?.key).toBe("2026-12");
    expect(getLastTwelveAnalyticsMonths(now, "fr-FR", "Asia/Tokyo").at(-1)?.key).toBe("2027-01");
  });

  it("returns twelve consecutive months across a year boundary", () => {
    const months = getLastTwelveAnalyticsMonths(new Date("2027-01-15T12:00:00.000Z"));
    expect(months).toHaveLength(12);
    expect(months[0].key).toBe("2026-02");
    expect(months[11].key).toBe("2027-01");
  });

  it("keeps month labels stable in negative and positive UTC offsets", () => {
    const now = new Date("2027-01-01T00:30:00.000Z");
    const west = getLastTwelveAnalyticsMonths(now, "en-US", "America/Los_Angeles");
    const east = getLastTwelveAnalyticsMonths(now, "en-US", "Asia/Tokyo");
    expect(west.at(-1)?.label).toBe("Dec");
    expect(east.at(-1)?.label).toBe("Jan");
  });

  it("falls back safely for invalid locale and timezone values", () => {
    expect(getLastTwelveAnalyticsMonths(new Date("2027-01-15T12:00:00.000Z"), "bad_locale", "bad/zone").at(-1)?.key).toBe("2027-01");
  });

  it("rejects an invalid reference date", () => {
    expect(() => getLastTwelveAnalyticsMonths(new Date("invalid"))).toThrow(RangeError);
  });
});
