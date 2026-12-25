import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { hashSupplierRfqToken, isSupplierRfqToken } from "@/lib/supplier-rfq-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  const token = typeof body === "object" && body !== null && "token" in body ? body.token : null;
  if (typeof token !== "string" || !isSupplierRfqToken(token)) return NextResponse.json({ error: "Invitation invalide ou expirée." }, { status: 404 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("resolve_supplier_rfq_invitation", { target_token_hash: hashSupplierRfqToken(token) });
  if (error || !data) return NextResponse.json({ error: "Invitation invalide, révoquée, expirée ou déjà utilisée." }, { status: 404 });
  return NextResponse.json({ invitation: data }, { headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
}
