import { NextResponse } from "next/server";
import { start } from "workflow/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { executeOrganizationAutomation } from "@/workflows/organization-automation";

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

export async function GET(_request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(workflowId)) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  const { data, error } = await access.supabase.from("organization_workflow_runs")
    .select("id,status,trigger_type,step_logs,error_message,created_at,started_at,finished_at")
    .eq("organization_id", organizationId).eq("workflow_id", workflowId)
    .order("created_at", { ascending: false }).limit(20);
  if (error) return NextResponse.json({ error: "Historique des exécutions indisponible." }, { status: 500 });
  const { data: workflow } = await access.supabase.from("organization_workflows")
    .select("is_enabled").eq("organization_id", organizationId).eq("id", workflowId).maybeSingle();
  return NextResponse.json({ runs: data ?? [], isEnabled: workflow?.is_enabled === true }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(workflowId)) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (access.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de modifier ce scénario." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const enabled = body && typeof body === "object" ? (body as Record<string, unknown>).enabled : undefined;
  if (typeof enabled !== "boolean") return NextResponse.json({ error: "État d’activation invalide." }, { status: 400 });
  const { data, error } = await access.supabase.from("organization_workflows")
    .update({ is_enabled: enabled, updated_by: access.user.id, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId).eq("id", workflowId).select("id,is_enabled").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Impossible de modifier l’activation." }, { status: 500 });
  return NextResponse.json({ isEnabled: data.is_enabled }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(_request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(workflowId)) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (access.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de lancer un scénario." }, { status: 403 });
  const { data: workflow, error: workflowError } = await access.supabase.from("organization_workflows")
    .select("id,workflow_data").eq("id", workflowId).eq("organization_id", organizationId).maybeSingle();
  if (workflowError || !workflow) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  const workflowData = workflow.workflow_data as { nodes?: unknown } | null;
  const workflowNodes = Array.isArray(workflowData?.nodes) ? workflowData.nodes as Array<{ type?: unknown }> : [];
  if (!workflowNodes.some((node) => node?.type === "pactora-manual-trigger")) {
    return NextResponse.json({ error: "Ajoutez un déclencheur manuel au scénario avant de le lancer." }, { status: 422 });
  }

  const since = new Date(Date.now() - 60_000).toISOString();
  const { count: recentRuns } = await access.supabase.from("organization_workflow_runs")
    .select("id", { count: "exact", head: true }).eq("workflow_id", workflowId).gte("created_at", since);
  if ((recentRuns ?? 0) >= 5) return NextResponse.json({ error: "Limite atteinte : attendez une minute avant de relancer ce scénario." }, { status: 429 });
  const admin = createSupabaseAdminClient();
  const { data: run, error: insertError } = await admin.from("organization_workflow_runs")
    .insert({ organization_id: organizationId, workflow_id: workflowId, started_by: access.user.id, status: "pending" })
    .select("id").single();
  if (insertError || !run) return NextResponse.json({ error: "Impossible de créer l’exécution." }, { status: 500 });
  try {
    const started = await start(executeOrganizationAutomation, [run.id, organizationId, workflowId, access.user.id, "manual"]);
    const { error: updateError } = await admin.from("organization_workflow_runs")
      .update({ engine_run_id: started.runId }).eq("id", run.id);
    if (updateError) console.error("Workflow engine run id could not be linked:", updateError.code);
    return NextResponse.json({ runId: run.id, status: "pending" }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 1000) : "Moteur d’automatisation indisponible.";
    await admin.from("organization_workflow_runs").update({ status: "failed", error_message: message, finished_at: new Date().toISOString() }).eq("id", run.id);
    return NextResponse.json({ error: "Le moteur n’a pas pu démarrer l’exécution." }, { status: 503 });
  }
}
