import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { hashReceiptShareToken, isReceiptShareToken } from "@/lib/receipt-share-token";
import { generatePaymentReceiptPdf } from "@/lib/payment-receipt-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const parsed = await readBoundedJsonObject(request, 4096);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const body: unknown = parsed.value;
  const token = typeof body === "object" && body !== null && "token" in body
    ? (body as { token?: unknown }).token : null;
  if (typeof token !== "string" || !isReceiptShareToken(token)) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 404 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("resolve_payment_receipt_share_pdf", {
    target_token_hash: hashReceiptShareToken(token),
  });
  const receipt = Array.isArray(data) ? data[0] : null;
  if (error || !receipt) return NextResponse.json({ error: "Lien invalide, révoqué ou expiré." }, { status: 404 });
  const bytes = generatePaymentReceiptPdf({
    receiptNumber: receipt.receipt_number,
    issueDate: receipt.issue_date,
    amountMinor: receipt.amount_minor,
    currency: receipt.currency,
    paymentMethod: receipt.payment_method,
    paymentReference: receipt.payment_reference,
    documentNumber: receipt.document_number,
    organizationName: receipt.organization_name,
    payerName: receipt.payer_name,
    payerEmail: receipt.payer_email,
    payerPhone: receipt.payer_phone,
    payerAddress: receipt.payer_address,
    paymentRecordedAt: receipt.payment_recorded_at,
    issuedAt: receipt.issued_at,
  });
  const filename = `${receipt.receipt_number.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
