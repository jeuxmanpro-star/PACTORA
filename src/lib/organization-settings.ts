import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");

export const organizationSettingsSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  legalName: optionalText(180),
  contactEmail: z.union([z.literal(""), z.string().trim().email().max(254)]).default(""),
  contactPhone: optionalText(40),
  addressLine1: optionalText(180),
  addressLine2: optionalText(180),
  city: optionalText(100),
  region: optionalText(100),
  postalCode: optionalText(24),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().trim().min(1).max(80),
  locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
});

export type OrganizationSettingsInput = z.input<typeof organizationSettingsSchema>;
export type OrganizationSettings = z.output<typeof organizationSettingsSchema>;
