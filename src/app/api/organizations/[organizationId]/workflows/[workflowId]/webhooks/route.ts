import { NextResponse } from "next/server";
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateWebhookSecret } from "@/lib/automations/webhook-signature";
import { encryptWebhookSecretParts } from "@/lib/webhooks/secret-crypto";
import { validateWorkflowDiagram } from "@/lib/workflow-validation";

type Context = { params: Promise<{ organizationId: string; workflowId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getAccess(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { supabase, user: auth.user, role: membership.role };
}

export async function GET(request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(workflowId)) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (!isSupabaseAdminConfigured()) return NextResponse.json({ error: "Le service webhook nécessite une configuration Supabase serveur." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const admin = createSupabaseAdminClient();
  const [{ data: workflow }, { data: endpoints, error }] = await Promise.all([
    access.supabase.from("organization_workflows").select("workflow_data")
      .eq("organization_id", organizationId).eq("id", workflowId).maybeSingle(),
    admin.from("organization_workflow_webhook_endpoints")
      .select("id,trigger_node_id,is_enabled,created_at,last_used_at,revoked_at")
      .eq("organization_id", organizationId).eq("workflow_id", workflowId).order("created_at", { ascending: true }),
  ]);
  if (!workflow) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const nodes = validateWorkflowDiagram(workflow.workflow_data)
    ? (workflow.workflow_data.nodes as Array<{ id: string; type: string; data?: Record<string, unknown> }>)
      .filter(node => node.type === "pactora-webhook-trigger")
      .map(node => ({ id: node.id, label: typeof node.data?.label === "string" ? node.data.label : "Webhook entrant" }))
    : [];
  if (error?.code === "42P01" || error?.code === "PGRST205") {
    return NextResponse.json({ triggers: nodes, webhooks: [], deliveries: [], setupRequired: true },
      { headers: { "Cache-Control": "private, no-store" } });
  }
  if (error) return NextResponse.json({ error: "Configuration webhook indisponible." }, { status: 500 });
  const endpointIds = (endpoints ?? []).map(endpoint => endpoint.id);
  const { data: deliveries, error: deliveryError } = endpointIds.length
    ? await admin.from("organization_workflow_webhook_deliveries")
      .select("id,endpoint_id,status,workflow_run_id,response_status,error_code,created_at")
      .in("endpoint_id", endpointIds).order("created_at", { ascending: false }).limit(100)
    : { data: [], error: null };
  if (deliveryError) return NextResponse.json({ error: "Historique des webhooks indisponible." }, { status: 500 });
  const origin = new URL(request.url).origin;
  return NextResponse.json({
    triggers: nodes,
    webhooks: (endpoints ?? []).map(endpoint => ({
      ...endpoint, url: origin + "/api/webhooks/workflows/" + endpoint.id,
      active: endpoint.is_enabled && !endpoint.revoked_at,
    })),
    deliveries: deliveries ?? [],
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(workflowId)) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (access.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de gérer les webhooks." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const triggerNodeId = typeof body.triggerNodeId === "string" ? body.triggerNodeId : "";
  if (!triggerNodeId || triggerNodeId.length > 160) return NextResponse.json({ error: "Déclencheur webhook invalide." }, { status: 422 });
  const { data: workflow } = await access.supabase.from("organization_workflows")
    .select("workflow_data").eq("organization_id", organizationId).eq("id", workflowId).maybeSingle();
  if (!workflow || !validateWorkflowDiagram(workflow.workflow_data)
    || !(workflow.workflow_data.nodes as Array<{ id: string; type: string }>).some(node => node.id === triggerNodeId && node.type === "pactora-webhook-trigger")) {
    return NextResponse.json({ error: "Le déclencheur webhook n’existe pas dans ce scénario enregistré." }, { status: 422 });
  }

  if (!isSupabaseAdminConfigured()) return NextResponse.json({ error: "Le service webhook nécessite une configuration Supabase serveur." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const secret = generateWebhookSecret();
  let encryptedSecret: ReturnType<typeof encryptWebhookSecretParts>;
  try { encryptedSecret = encryptWebhookSecretParts(secret); }
  catch { return NextResponse.json({ error: "Le chiffrement des secrets webhook n’est pas configuré." }, { status: 503 }); }
  const admin = createSupabaseAdminClient();
  const { data: endpoint, error } = await admin.from("organization_workflow_webhook_endpoints")
    .upsert({
      organization_id: organizationId, workflow_id: workflowId, trigger_node_id: triggerNodeId,
      ...encryptedSecret, is_enabled: true, created_by: access.user.id,
      updated_at: new Date().toISOString(), revoked_at: null,
    }, { onConflict: "workflow_id,trigger_node_id" })
    .select("id,trigger_node_id,is_enabled,created_at").single();
  if (error || !endpoint) {
    console.error("Webhook endpoint provisioning failed:", error?.code ?? "no-row");
    return NextResponse.json({ error: "Impossible de créer l’accès webhook." }, { status: 500 });
  }
  return NextResponse.json({
    webhook: { ...endpoint, url: new URL(request.url).origin + "/api/webhooks/workflows/" + endpoint.id },
    secret,
    signing: {
      algorithm: "HMAC-SHA256",
      key: "secret brut (chiffré au repos dans PACTORA)",
      message: "timestamp + \".\" + idempotencyKey + \".\" + rawBody",
      headers: { timestamp: "X-Pactora-Timestamp", signature: "X-Pactora-Signature: v1=<hex>", idempotency: "Idempotency-Key" },
    },
    warning: "Secret affiché une seule fois. Copiez-le maintenant ; une rotation invalidera immédiatement l’ancien secret.",
  }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(workflowId)) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (access.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de révoquer un webhook." }, { status: 403 });
  const triggerNodeId = new URL(request.url).searchParams.get("triggerNodeId") ?? "";
  if (!triggerNodeId || triggerNodeId.length > 160) return NextResponse.json({ error: "Déclencheur webhook invalide." }, { status: 422 });
  if (!isSupabaseAdminConfigured()) return NextResponse.json({ error: "Le service webhook nécessite une configuration Supabase serveur." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const { data, error } = await createSupabaseAdminClient().from("organization_workflow_webhook_endpoints")
    .update({ is_enabled: false, revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId).eq("workflow_id", workflowId).eq("trigger_node_id", triggerNodeId)
    .select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "Révocation impossible." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Aucun webhook configuré pour ce déclencheur." }, { status: 404 });
  return NextResponse.json({ revoked: true }, { headers: { "Cache-Control": "no-store" } });
}
