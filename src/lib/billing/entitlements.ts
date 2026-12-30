import "server-only";

import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const organizationIdSchema = z.string().uuid();
const entitlementKeySchema = z.string().regex(/^[a-z][a-z0-9_.-]{1,79}$/);
const usageIdempotencyKeySchema = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/);

const effectiveEntitlementSchema = z.object({
  entitlement_key: entitlementKeySchema,
  value_type: z.enum(["boolean", "quantity"]),
  unit: z.string().nullable(),
  is_enabled: z.boolean(),
  quantity_limit: z.number().int().nonnegative().nullable(),
  is_unlimited: z.boolean(),
  quantity_used: z.number().int().nonnegative(),
  quantity_remaining: z.number().int().nonnegative().nullable(),
  period_start: z.string(),
  period_end: z.string(),
});

const usageResultSchema = z.object({
  usage_event_id: z.string().uuid(),
  quantity_used: z.number().int().nonnegative(),
  quantity_limit: z.number().int().nonnegative().nullable(),
  is_unlimited: z.boolean(),
});

const consumeInputSchema = z.object({
  organizationId: organizationIdSchema,
  entitlementKey: entitlementKeySchema,
  quantity: z.number().int().min(1).max(1_000_000_000),
  idempotencyKey: usageIdempotencyKeySchema,
  metadata: z.record(z.string(), z.unknown()).default({}),
}).strict();

export class PlatformEntitlementError extends Error {
  readonly code: string | null;

  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = "PlatformEntitlementError";
    this.code = code;
  }
}

async function getVerifiedUser() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    throw new PlatformEntitlementError("An authenticated user session is required.", error?.code ?? null);
  }

  return { supabase, user: data.user };
}

/**
 * Read the current plan grants for the authenticated user's organization.
 * The database function enforces organization membership and current-period status.
 */
export async function getEffectivePlatformEntitlements(organizationId: string) {
  const parsedOrganizationId = organizationIdSchema.safeParse(organizationId);
  if (!parsedOrganizationId.success) {
    throw new PlatformEntitlementError("A valid organization ID is required.");
  }

  const { supabase } = await getVerifiedUser();
  const { data, error } = await supabase.rpc("get_effective_platform_entitlements", {
    target_organization_id: parsedOrganizationId.data,
  });

  if (error) {
    throw new PlatformEntitlementError(error.message, error.code);
  }

  const parsed = z.array(effectiveEntitlementSchema).safeParse(data);
  if (!parsed.success) {
    throw new PlatformEntitlementError("The platform entitlement response has an invalid shape.");
  }

  return parsed.data;
}

/**
 * Consume quota from trusted server code only.
 *
 * Actor identity is obtained from Supabase Auth on the server; callers cannot
 * supply an arbitrary user ID. The database function is executable only by
 * service_role and independently verifies the actor's active organization role.
 */
export async function consumePlatformEntitlement(input: z.input<typeof consumeInputSchema>) {
  const parsedInput = consumeInputSchema.safeParse(input);
  if (!parsedInput.success) {
    throw new PlatformEntitlementError("Invalid platform entitlement usage request.");
  }

  const { user } = await getVerifiedUser();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("consume_platform_entitlement", {
    target_organization_id: parsedInput.data.organizationId,
    target_actor_user_id: user.id,
    target_entitlement_key: parsedInput.data.entitlementKey,
    target_quantity: parsedInput.data.quantity,
    target_idempotency_key: parsedInput.data.idempotencyKey,
    target_metadata: parsedInput.data.metadata,
  });

  if (error) {
    throw new PlatformEntitlementError(error.message, error.code);
  }

  const row = Array.isArray(data) ? data[0] : data;
  const parsedResult = usageResultSchema.safeParse(row);
  if (!parsedResult.success) {
    throw new PlatformEntitlementError("The platform usage response has an invalid shape.");
  }

  return parsedResult.data;
}
