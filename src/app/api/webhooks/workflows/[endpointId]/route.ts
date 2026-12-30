import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { start } from "workflow/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyWebhookSignature } from "@/lib/automations/webhook-signature";
import { decryptWebhookSecretParts } from "@/lib/webhooks/secret-crypto";
import { validateWorkflowDiagram } from "@/lib/workflow-validation";
import { executeOrganizationAutomation } from "@/workflows/organization-automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ endpointId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 48 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 300;

async function readLimitedBody(request: Request): Promise<string | null> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks.map(chunk => Buffer.from(chunk))));
  } catch { return null; }
}

export async function POST(request: Request, { params }: Context) {
  const { endpointId } = await params;
  if (!uuid.test(endpointId)) return NextResponse.json({ error: "Webhook introuvable." }, { status: 404 });
  const contentType = request.headers.get("content-type") ?? "";
  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json" && !/^application\/[a-z0-9.+-]+\+json$/.test(mediaType)) {
    return NextResponse.json({ error: "Type de contenu non pris en charge." }, { status: 415 });
  }
  const rawBody = await readLimitedBody(request);
  if (rawBody === null) return NextResponse.json({ error: "Charge utile invalide ou trop volumineuse (48 Ko maximum)." }, { status: 413 });

  const timestamp = request.headers.get("x-pactora-timestamp") ?? "";
  const signature = request.headers.get("x-pactora-signature") ?? "";
  const idempotencyKey = request.headers.get("idempotency-key") ?? "";
  if (!/^\d{10}$/.test(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) {
    return NextResponse.json({ error: "Horodatage absent ou expiré." }, { status: 401 });
  }
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    return NextResponse.json({ error: "En-tête Idempotency-Key requis (8 à 128 caractères)." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: endpoint, error: endpointError } = await admin.from("organization_workflow_webhook_endpoints")
    .select("id,organization_id,workflow_id,trigger_node_id,secret_ciphertext,secret_iv,secret_tag,is_enabled,revoked_at")
    .eq("id", endpointId).maybeSingle();
  if (endpointError || !endpoint || !endpoint.is_enabled || endpoint.revoked_at) {
    return NextResponse.json({ error: "Webhook introuvable ou révoqué." }, { status: 404 });
  }
  let secret: string;
  try { secret = decryptWebhookSecretParts(endpoint); }
  catch { console.error("Webhook secret decryption failed:", endpoint.id); return NextResponse.json({ error: "Service webhook non configuré." }, { status: 503 }); }
  if (!verifyWebhookSignature(secret, timestamp, idempotencyKey, rawBody, signature)) {
    return NextResponse.json({ error: "Signature webhook invalide." }, { status: 401 });
  }

  const { data: rateLimit, error: rateLimitError } = await admin.rpc("consume_workflow_webhook_rate_limit", {
    p_endpoint_id: endpoint.id, p_limit: 120, p_window_seconds: 60,
  });
  const quota = rateLimit?.[0] as { allowed: boolean; remaining: number; retry_after_seconds: number } | undefined;
  if (rateLimitError || !quota) return NextResponse.json({ error: "Limitation de débit indisponible." }, { status: 503 });
  if (!quota.allowed) return NextResponse.json({ error: "Trop de livraisons pour ce webhook. Réessayez plus tard." }, {
    status: 429, headers: { "Retry-After": String(quota.retry_after_seconds), "Cache-Control": "no-store" },
  });

  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "JSON invalide." }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "La charge utile doit être un objet JSON." }, { status: 422 });
  }
  const payloadHash = createHash("sha256").update(rawBody, "utf8").digest("hex");
  const { data: workflow, error: workflowError } = await admin.from("organization_workflows")
    .select("id,workflow_data,is_enabled").eq("id", endpoint.workflow_id)
    .eq("organization_id", endpoint.organization_id).maybeSingle();
  if (workflowError || !workflow || !workflow.is_enabled || !validateWorkflowDiagram(workflow.workflow_data)
    || !(workflow.workflow_data.nodes as Array<{ id: string; type: string }>).some(
      node => node.id === endpoint.trigger_node_id && node.type === "pactora-webhook-trigger")) {
    return NextResponse.json({ error: "Le scénario est désactivé ou son déclencheur n’existe plus." }, { status: 409 });
  }

  const { data: delivery, error: deliveryError } = await admin.from("organization_workflow_webhook_deliveries")
    .insert({
      endpoint_id: endpoint.id, idempotency_key: idempotencyKey, payload_hash: payloadHash,
      payload, status: "received",
    }).select("id").maybeSingle();
  let deliveryId = delivery?.id as string | undefined;
  if (deliveryError?.code === "23505") {
    const { data: previous, error: previousError } = await admin.from("organization_workflow_webhook_deliveries")
      .select("id,payload_hash,status,workflow_run_id")
      .eq("endpoint_id", endpoint.id).eq("idempotency_key", idempotencyKey).maybeSingle();
    if (previousError || !previous) {
      return NextResponse.json({ error: "Impossible de vérifier la livraison existante." }, { status: 500 });
    }
    if (previous.payload_hash !== payloadHash) {
      return NextResponse.json({ error: "Cette clé d’idempotence a déjà été utilisée avec un autre contenu." }, { status: 409 });
    }
    if (previous.status === "accepted") {
      return NextResponse.json({ accepted: true, duplicate: true, runId: previous.workflow_run_id }, { status: 200 });
    }
    if (previous.status !== "failed") {
      return NextResponse.json({ accepted: false, duplicate: true, status: previous.status }, { status: 202 });
    }

    // Atomically reclaim only a failed delivery. Concurrent retries cannot start it twice.
    const { data: reclaimed, error: reclaimError } = await admin.from("organization_workflow_webhook_deliveries")
      .update({ status: "received", workflow_run_id: null, response_status: null, error_code: null })
      .eq("id", previous.id).eq("status", "failed").select("id").maybeSingle();
    if (reclaimError) {
      return NextResponse.json({ error: "Impossible de reprendre la livraison échouée." }, { status: 500 });
    }
    if (!reclaimed) {
      return NextResponse.json({ accepted: false, duplicate: true, status: "received" }, { status: 202 });
    }
    deliveryId = reclaimed.id;
  }
  if (deliveryError && deliveryError.code !== "23505" || !deliveryId) {
    console.error("Webhook delivery could not be recorded:", deliveryError?.code ?? "no-row");
    return NextResponse.json({ error: "Impossible d’enregistrer la livraison." }, { status: 500 });
  }

  const { data: run, error: runError } = await admin.from("organization_workflow_runs")
    .insert({
      organization_id: endpoint.organization_id, workflow_id: endpoint.workflow_id,
      started_by: null, trigger_type: "webhook", trigger_event_id: deliveryId,
      trigger_event_type: "webhook.received", trigger_payload: payload, status: "pending",
    }).select("id").single();
  if (runError || !run) {
    await admin.from("organization_workflow_webhook_deliveries")
      .update({ status: "failed", response_status: 500, error_code: "run_create_failed" }).eq("id", deliveryId);
    return NextResponse.json({ error: "Impossible de créer l’exécution du scénario." }, { status: 500 });
  }

  try {
    const started = await start(executeOrganizationAutomation, [
      run.id, endpoint.organization_id, endpoint.workflow_id, null,
      "webhook", "webhook.received", payload as Record<string, unknown>, endpoint.trigger_node_id,
    ]);
    await Promise.all([
      admin.from("organization_workflow_runs").update({ engine_run_id: started.runId }).eq("id", run.id),
      admin.from("organization_workflow_webhook_deliveries").update({
        status: "accepted", workflow_run_id: run.id, response_status: 202, error_code: null,
      }).eq("id", deliveryId),
      admin.from("organization_workflow_webhook_endpoints").update({ last_used_at: new Date().toISOString() }).eq("id", endpoint.id),
    ]);
    return NextResponse.json({ accepted: true, runId: run.id }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 300) : "workflow_engine_unavailable";
    await Promise.all([
      admin.from("organization_workflow_runs").update({ status: "failed", error_message: message, finished_at: new Date().toISOString() }).eq("id", run.id),
      admin.from("organization_workflow_webhook_deliveries").update({ status: "failed", workflow_run_id: run.id, response_status: 503, error_code: "engine_start_failed" }).eq("id", deliveryId),
    ]);
    return NextResponse.json({ error: "Le moteur d’automatisation n’a pas pu démarrer." }, { status: 503 });
  }
}

export async function GET() {
  return NextResponse.json({ error: "Méthode non autorisée. Utilisez POST." }, { status: 405, headers: { Allow: "POST" } });
}
