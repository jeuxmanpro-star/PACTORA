import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { z } from "zod";
import { hashSupplierRfqToken, isSupplierRfqToken } from "@/lib/supplier-rfq-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  reference: z.string().max(100).nullable(),
  deliveryDays: z.number().int().min(0).max(3650).nullable(),
  validUntil: z.iso.date().nullable(),
  notes: z.string().max(3000).nullable(),
  lines: z.array(z.object({
    rfq_line_id: z.string().uuid(),
    unit_price_minor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    tax_rate: z.number().min(0).max(100),
  })).min(1).max(100),
});

export async function POST(request: Request) {
  const bodyResult = await readBoundedJsonObject(request, 65536);
  if (bodyResult.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (bodyResult.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const raw: unknown = bodyResult.value;
  const parsed = schema.safeParse(raw);
  if (!parsed.success || !isSupplierRfqToken(parsed.data?.token ?? "")) return NextResponse.json({ error: "Offre invalide." }, { status: 400 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("submit_supplier_rfq_quote_by_invitation", {
    target_token_hash: hashSupplierRfqToken(parsed.data.token),
    target_quote_reference: parsed.data.reference,
    target_delivery_days: parsed.data.deliveryDays,
    target_valid_until: parsed.data.validUntil,
    target_notes: parsed.data.notes,
    target_lines: parsed.data.lines,
  });
  if (error || !data) {
    const message = error?.code === "23505" ? "Une offre a déjà été envoyée avec cette invitation."
      : error?.code === "42501" ? "Cette invitation n’est plus valide."
      : error?.code === "23514" ? "Vérifiez que chaque ligne demandée est chiffrée et que le montant est positif."
      : "L’offre n’a pas pu être envoyée.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  return NextResponse.json({ submitted: true }, { headers: { "Cache-Control": "no-store" } });
}
