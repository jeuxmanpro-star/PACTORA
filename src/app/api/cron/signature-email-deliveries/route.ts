import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { decryptSignatureEmailPayload, sendSignatureInvitationEmail } from "@/lib/signature-email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request, secret: string): boolean {
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function safeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  return /^[a-z0-9_.-]{1,80}$/.test(message) ? message : "delivery_processing_error";
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Cron service is not configured." }, { status: 503 });
  if (!authorized(request, secret)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  let supabase;
  try { supabase = createSupabaseAdminClient(); }
  catch { return NextResponse.json({ error: "Delivery service is not configured." }, { status: 503 }); }

  const { data: expiryResult, error: expiryError } = await supabase.rpc("expire_signature_requests");
  if (expiryError) {
    console.error("Signature request expiry processing failed:", expiryError.code);
    return NextResponse.json({ error: "Expiry processing failed." }, { status: 500 });
  }

  if (!process.env.RESEND_API_KEY || !process.env.PACTORA_EMAIL_FROM || !process.env.PACTORA_EMAIL_ENCRYPTION_KEY || !process.env.RESEND_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: true, expiry: expiryResult, email_delivery: "not_configured" });
  }

  const { error: reminderError } = await supabase.rpc("queue_signature_email_reminders");
  if (reminderError) {
    console.error("Signature email reminder scheduling failed:", reminderError.code);
    return NextResponse.json({ error: "Reminder scheduling failed." }, { status: 500 });
  }

  const { data: deliveries, error } = await supabase.rpc("claim_signature_email_deliveries", {
    target_limit: 20,
  });
  if (error) {
    console.error("Signature email queue claim failed:", error.code);
    return NextResponse.json({ error: "Queue processing failed." }, { status: 500 });
  }

  let sent = 0;
  let retriedOrFailed = 0;
  for (const delivery of deliveries ?? []) {
    let success = false;
    let providerId: string | null = null;
    let errorCode: string | null = null;
    try {
      const payload = decryptSignatureEmailPayload(delivery.encrypted_payload);
      const result = await sendSignatureInvitationEmail(payload, delivery.id, delivery.email_kind === "reminder" ? "reminder" : "invitation");
      success = true;
      providerId = result.id;
    } catch (caught) {
      errorCode = safeErrorCode(caught);
    }

    const { error: completionError } = await supabase.rpc("complete_signature_email_delivery", {
      target_delivery_id: delivery.id,
      target_success: success,
      target_provider_message_id: providerId,
      target_error_code: errorCode,
    });
    if (completionError) {
      console.error("Signature email completion failed:", completionError.code);
      retriedOrFailed += 1;
    } else if (success) sent += 1;
    else retriedOrFailed += 1;
  }

  return NextResponse.json({
    ok: true,
    claimed: deliveries?.length ?? 0,
    sent,
    retried_or_failed: retriedOrFailed,
    expiry: expiryResult,
  });
}
