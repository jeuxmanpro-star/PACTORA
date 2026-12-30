"use server";

import { z } from "zod";
import { parseMinorAmount } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const redeemInput = z.object({
  organizationId: z.string().uuid(),
  code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{7,63}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  eligibleSubtotal: z.string().max(32),
  sourceReference: z.string().trim().min(3).max(160),
});

export type RedeemVoucherResult =
  | { success: true; discountMinor: number; remainingBalanceMinor: number | null; idempotent: boolean }
  | { error: string };

export async function redeemCommercialVoucherAction(input: unknown): Promise<RedeemVoucherResult> {
  const parsed = redeemInput.safeParse(input);
  if (!parsed.success) return { error: "Renseignez un code, une devise, un sous-total et une référence valides." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  let subtotal: bigint | null;
  try {
    subtotal = parseMinorAmount(parsed.data.eligibleSubtotal.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."), parsed.data.currency);
  } catch {
    subtotal = null;
  }
  if (subtotal === null || subtotal <= 0n || subtotal > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { error: "Le sous-total de vente est invalide." };
  }

  const { data, error } = await supabase.rpc("redeem_commercial_voucher", {
    target_organization_id: parsed.data.organizationId,
    target_code: parsed.data.code,
    target_currency: parsed.data.currency,
    target_eligible_subtotal_minor: Number(subtotal),
    target_source_reference: parsed.data.sourceReference,
  });
  if (error || !data || typeof data !== "object") {
    if (error?.code === "42501") return { error: "Accès refusé pour cette organisation." };
    if (error?.code === "23505") return { error: "Cette référence de vente est déjà associée à une autre utilisation du bon." };
    return { error: "Bon invalide, expiré, épuisé ou non applicable à cette vente." };
  }

  const result = data as Record<string, unknown>;
  const discountMinor = Number(result.discount_minor);
  const remaining = result.remaining_balance_minor === null || result.remaining_balance_minor === undefined
    ? null
    : Number(result.remaining_balance_minor);
  if (!Number.isSafeInteger(discountMinor) || discountMinor <= 0
    || (remaining !== null && (!Number.isSafeInteger(remaining) || remaining < 0))) {
    return { error: "La réponse du registre est invalide. Vérifiez le registre avant de recommencer." };
  }
  return {
    success: true,
    discountMinor,
    remainingBalanceMinor: remaining,
    idempotent: result.idempotent === true,
  };
}
