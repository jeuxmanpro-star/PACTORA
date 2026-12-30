"use server";

import { z } from "zod";
import { parseMinorAmount } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const voucherInput = z.object({
  organizationId: z.string().uuid(),
  kind: z.enum(["purchase_voucher", "gift_voucher", "discount_coupon"]),
  code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{7,63}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  valueMode: z.enum(["stored_value", "fixed", "percent"]),
  value: z.string().max(32),
  percentBasisPoints: z.number().int().min(1).max(10_000).nullable(),
  minimumPurchase: z.string().max(32),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  recipientName: z.string().max(180).nullable(),
  terms: z.string().max(2000).nullable(),
});

export type IssueVoucherResult =
  | { success: true; voucherId: string; voucherNumber: string; code: string }
  | { error: string };

export async function issueCommercialVoucherAction(input: unknown): Promise<IssueVoucherResult> {
  const parsed = voucherInput.safeParse(input);
  if (!parsed.success) return { error: "Les informations du bon sont incomplètes ou invalides." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const value = parsed.data.value.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  let valueMinor = 0;
  if (parsed.data.valueMode !== "percent") {
    try {
      const amount = parseMinorAmount(value, parsed.data.currency);
      if (amount === null || amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) return { error: "Le montant du bon est invalide." };
      valueMinor = Number(amount);
    } catch {
      return { error: "Le montant du bon est invalide." };
    }
  }
  let minimumPurchaseMinor = 0;
  if (parsed.data.minimumPurchase.trim()) {
    try {
      const amount = parseMinorAmount(parsed.data.minimumPurchase.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."), parsed.data.currency);
      if (amount === null || amount < 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) return { error: "Le minimum d’achat est invalide." };
      minimumPurchaseMinor = Number(amount);
    } catch {
      return { error: "Le minimum d’achat est invalide." };
    }
  }

  const { data: voucherId, error } = await supabase.rpc("create_commercial_voucher", {
    target_organization_id: parsed.data.organizationId,
    target_kind: parsed.data.kind,
    target_code: parsed.data.code,
    target_currency: parsed.data.currency,
    target_value_mode: parsed.data.valueMode,
    target_value_minor: valueMinor,
    target_percent_basis_points: parsed.data.percentBasisPoints,
    target_minimum_purchase_minor: minimumPurchaseMinor,
    target_valid_from: parsed.data.validFrom,
    target_valid_until: parsed.data.validUntil,
    target_max_redemptions: null,
    target_recipient_name: parsed.data.recipientName,
    target_recipient_email: null,
    target_terms: parsed.data.terms,
  });
  if (error || typeof voucherId !== "string") {
    if (error?.code === "42501") return { error: "Seuls les responsables de l’organisation peuvent émettre un bon." };
    if (error?.code === "23505") return { error: "Ce code existe déjà dans cette organisation. Générez-en un autre." };
    return { error: "Émission impossible. Vérifiez les dates, le code et les paramètres du bon." };
  }

  const { data: voucher, error: readError } = await supabase
    .from("commercial_vouchers_safe")
    .select("voucher_number")
    .eq("id", voucherId)
    .eq("organization_id", parsed.data.organizationId)
    .maybeSingle();
  if (readError || !voucher?.voucher_number) {
    return { error: "Le bon a été émis, mais sa référence n’a pas pu être relue. Consultez le registre avant de recommencer." };
  }

  return { success: true, voucherId, voucherNumber: voucher.voucher_number, code: parsed.data.code };
}
