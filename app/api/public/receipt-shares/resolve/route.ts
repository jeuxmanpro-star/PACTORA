import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { hashReceiptShareToken, isReceiptShareToken } from "@/lib/receipt-share-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  const token = typeof body === "object" && body !== null && "token" in body
    ? (body as { token?: unknown }).token : null;
  if (typeof token !== "string" || !isReceiptShareToken(token)) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 404 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("resolve_payment_receipt_share", {
    target_token_hash: hashReceiptShareToken(token),
  });
  const receipt = Array.isArray(data) ? data[0] : null;
  if (error || !receipt) return NextResponse.json({ error: "Lien invalide, révoqué ou expiré." }, { status: 404 });
  return NextResponse.json({ receipt }, {
    headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" },
  });
}
