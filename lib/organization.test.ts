import { describe, expect, it } from "vitest";
import {
  organizationNameSchema,
  organizationSlugSchema,
  toOrganizationSlug,
} from "./organization";

describe("organizationNameSchema", () => {
  it("trims names and accepts the supported length", () => {
    expect(organizationNameSchema.parse("  Atelier Ouaga  ")).toBe("Atelier Ouaga");
  });

  it("rejects names that are too short", () => {
    expect(organizationNameSchema.safeParse(" ").success).toBe(false);
  });
});

describe("organizationSlugSchema", () => {
  it("accepts lowercase slugs with single hyphens", () => {
    expect(organizationSlugSchema.safeParse("atelier-ouaga-2").success).toBe(true);
  });

  it("rejects uppercase letters, spaces and repeated separators", () => {
    for (const value of ["Atelier", "atelier ouaga", "atelier--ouaga", "-atelier"]) {
      expect(organizationSlugSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("toOrganizationSlug", () => {
  it("normalizes accents and punctuation", () => {
    expect(toOrganizationSlug("  Société Générale — Ouaga! ")).toBe("societe-generale-ouaga");
  });

  it("returns an empty string when no slug characters exist", () => {
    expect(toOrganizationSlug("東京")).toBe("");
  });
});
