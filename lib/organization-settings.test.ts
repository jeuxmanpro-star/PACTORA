import { describe, expect, it } from "vitest";
import { organizationSettingsSchema } from "./organization-settings";

const validSettings = {
  organizationId: "2b9f0d68-6a8d-4b7d-9f3c-7bde6a7a2c01",
  name: "Atelier Wendpanga",
  legalName: "Atelier Wendpanga SARL",
  contactEmail: "contact@example.com",
  contactPhone: "+226 70 00 00 00",
  addressLine1: "Avenue de l'Indépendance",
  addressLine2: "",
  city: "Ouagadougou",
  region: "Centre",
  postalCode: "",
  countryCode: "BF",
  currencyCode: "XOF",
  timezone: "Africa/Ouagadougou",
  locale: "fr-FR",
};

describe("organization settings validation", () => {
  it("accepts a complete Burkina Faso organization profile", () => {
    expect(organizationSettingsSchema.safeParse(validSettings).success).toBe(true);
  });

  it("accepts empty optional contact fields", () => {
    expect(organizationSettingsSchema.safeParse({
      ...validSettings,
      legalName: "",
      contactEmail: "",
      contactPhone: "",
      addressLine1: "",
      addressLine2: "",
      city: "",
      region: "",
      postalCode: "",
    }).success).toBe(true);
  });

  it("rejects malformed organization identifiers and regional codes", () => {
    expect(organizationSettingsSchema.safeParse({ ...validSettings, organizationId: "not-a-uuid" }).success).toBe(false);
    expect(organizationSettingsSchema.safeParse({ ...validSettings, countryCode: "Burkina" }).success).toBe(false);
    expect(organizationSettingsSchema.safeParse({ ...validSettings, currencyCode: "FCFA" }).success).toBe(false);
    expect(organizationSettingsSchema.safeParse({ ...validSettings, locale: "French" }).success).toBe(false);
  });

  it("rejects overlong identity fields and invalid contact email", () => {
    expect(organizationSettingsSchema.safeParse({ ...validSettings, name: "A".repeat(161) }).success).toBe(false);
    expect(organizationSettingsSchema.safeParse({ ...validSettings, legalName: "A".repeat(181) }).success).toBe(false);
    expect(organizationSettingsSchema.safeParse({ ...validSettings, contactEmail: "not-an-email" }).success).toBe(false);
  });
});
