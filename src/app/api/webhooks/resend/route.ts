import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function verifyWebhook(rawBody: string, headers: Headers, secret: string): boolean {
  const id = headers.get("svix-id") ?? "";
  const timestamp = headers.get("svix-timestamp") ?? "";
  const signatures = headers.get("svix-signature") ?? "";
  if (!id || !/^\d+$/.test(timestamp) || !signatures) return false;
  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) return false;
  const secretBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  if (secretBytes.length < 16) return false;
  const expected = createHmac("sha256", secretBytes).update(id + "." + timestamp + "." + rawBody).digest("base64");
  return signatures.split(" ").some((entry) => {
    const [version, supplied] = entry.split(",");
    if (version !== "v1" || !supplied) return false;
    const left = Buffer.from(expected);
    const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  });
}

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  if (!verifyWebhook(rawBody, request.headers, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let event: { type?: string; data?: { email_id?: string } };
  try { event = JSON.parse(rawBody) as typeof event; }
  catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }

  const supported = new Set([
    "email.delivered", "email.delivery_delayed", "email.bounced", "email.complained",
  ]);
  if (!event.type || !supported.has(event.type) || !event.data?.email_id) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  let supabase;
  try { supabase = createSupabaseAdminClient(); }
  catch { return NextResponse.json({ error: "Webhook storage is not configured." }, { status: 503 }); }
  const { data, error } = await supabase.rpc("record_signature_email_provider_event", {
    target_provider_message_id: event.data.email_id,
    target_provider_event_id: request.headers.get("svix-id"),
    target_event_type: event.type,
  });
  if (error) {
    console.error("Signature email webhook persistence failed:", error.code);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
  if (data === "unmatched") {
    return NextResponse.json({ error: "Delivery record is not committed yet; provider should retry." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, status: data });
}
