import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { deliverWebhook } from "@/lib/webhooks/delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A full batch can include ten outbound HTTPS calls, each bounded to 12 seconds.
export const maxDuration = 300;

function authorized(request: Request, secret: string): boolean {
  const supplied = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function privateJson(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

type ClaimedDelivery = {
  id: string;
  event_id: string;
  organization_id: string;
  endpoint_id: string;
  event_type: string;
  payload: unknown;
  attempt_count: number;
  attempt_cycle: number;
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return privateJson({ error: "Webhook worker is not configured." }, 503);
  if (!authorized(request, secret)) return privateJson({ error: "Unauthorized." }, 401);
  if (!process.env.WEBHOOK_ENCRYPTION_KEY) return privateJson({ error: "Webhook encryption is not configured." }, 503);
  if (!isSupabaseAdminConfigured()) return privateJson({ error: "Webhook worker requires server-side Supabase admin configuration." }, 503);

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("claim_due_webhook_deliveries", { p_limit: 10 });
  if (error) {
    console.error("Webhook delivery claim failed:", error.code);
    return privateJson({ error: "Unable to claim webhook deliveries." }, 500);
  }

  const deliveries = (data ?? []) as ClaimedDelivery[];
  let delivered = 0;
  let retrying = 0;
  let failed = 0;

  for (const delivery of deliveries) {
    const { data: endpoint, error: endpointError } = await admin
      .from("organization_webhook_endpoints")
      .select("endpoint_url,secret_ciphertext,is_active")
      .eq("id", delivery.endpoint_id)
      .eq("organization_id", delivery.organization_id)
      .maybeSingle();

    if (endpointError || !endpoint?.is_active || !endpoint.secret_ciphertext) {
      const { data: state } = await admin.rpc("finish_webhook_delivery", {
        p_delivery_id: delivery.id,
        p_success: false,
        p_error: "Webhook endpoint unavailable or disabled.",
      });
      if (state === "failed") failed += 1; else retrying += 1;
      continue;
    }

    const startedAt = Date.now();
    let result: { ok: boolean; status: number | null; excerpt: string; error: string | null };
    try {
      result = await deliverWebhook({
        url: endpoint.endpoint_url,
        encryptedSecret: endpoint.secret_ciphertext,
        deliveryId: delivery.id,
        eventId: delivery.event_id,
        eventType: delivery.event_type,
        payload: delivery.payload,
      });
    } catch (cause) {
      result = { ok: false, status: null, excerpt: "", error: cause instanceof Error ? cause.message.slice(0, 500) : "Webhook delivery failed." };
    }

    const { data: state, error: finishError } = await admin.rpc("finish_webhook_delivery", {
      p_delivery_id: delivery.id,
      p_success: result.ok,
      p_status_code: result.status,
      p_response_excerpt: result.excerpt,
      p_error: result.error,
    });
    const finishedAt = Date.now();
    const { error: historyError } = await admin.from("organization_webhook_delivery_attempts").insert({
      organization_id: delivery.organization_id,
      delivery_id: delivery.id,
      attempt_number: delivery.attempt_count,
      attempt_cycle: delivery.attempt_cycle,
      status_code: result.status,
      response_excerpt: result.excerpt,
      error_message: result.error,
      started_at: new Date(startedAt).toISOString(),
      finished_at: new Date(finishedAt).toISOString(),
      duration_ms: Math.max(0, finishedAt - startedAt),
    });
    if (historyError) console.error("Webhook attempt history could not be saved:", delivery.id, historyError.code);
    if (finishError) {
      console.error("Webhook delivery result could not be persisted:", delivery.id, finishError.code);
      continue;
    }
    if (state === "delivered") delivered += 1;
    else if (state === "failed") failed += 1;
    else retrying += 1;
  }

  return privateJson({
    ok: true,
    claimed: deliveries.length,
    delivered,
    retrying,
    failed,
  });
}
