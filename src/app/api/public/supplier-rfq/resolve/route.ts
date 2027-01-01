import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { hashSupplierRfqToken, isSupplierRfqToken } from "@/lib/supplier-rfq-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const parsed = await readBoundedJsonObject(request, 4096);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const body: unknown = parsed.value;
  const token = typeof body === "object" && body !== null && "token" in body ? body.token : null;
  if (typeof token !== "string" || !isSupplierRfqToken(token)) return NextResponse.json({ error: "Invitation invalide ou expirée." }, { status: 404 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("resolve_supplier_rfq_invitation", { target_token_hash: hashSupplierRfqToken(token) });
  if (error || !data) return NextResponse.json({ error: "Invitation invalide, révoquée, expirée ou déjà utilisée." }, { status: 404 });
  return NextResponse.json({ invitation: data }, { headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
}
