import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generatePaymentReceiptPdf } from "@/lib/payment-receipt-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: {
  params: Promise<{ organizationId: string; receiptId: string }>;
}) {
  const { organizationId, receiptId } = await params;
  if (!UUID.test(organizationId) || !UUID.test(receiptId)) {
    return NextResponse.json({ error: "Reçu introuvable." }, { status: 404 });
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const { data: receipt, error } = await supabase.from("payment_receipts")
    .select("id,organization_id,receipt_number,issue_date,amount_minor,currency,payment_method,payment_reference,document_number,organization_name,payer_name,payer_email,payer_phone,payer_address,payment_recorded_at,issued_at")
    .eq("id", receiptId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error || !receipt) {
    return NextResponse.json({ error: "Reçu introuvable." }, { status: 404 });
  }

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
  const filename = \`\${receipt.receipt_number.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf\`;
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": \`attachment; filename="\${filename}"\`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
