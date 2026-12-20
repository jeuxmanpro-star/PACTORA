import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isWorkflowPayloadWithinLimit, validateWorkflowDiagram } from "@/lib/workflow-validation";

type Context = { params: Promise<{ organizationId: string; workflowId: string }> };
async function access(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { error: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { supabase, user: auth.user, role: membership.role };
}
export async function GET(_request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  const result = await access(organizationId);
  if ("error" in result) return result.error;
  const { data, error } = await result.supabase.from("organization_workflows")
    .select("workflow_data").eq("organization_id", organizationId).eq("id", workflowId).maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Scénario introuvable." }, { status: 404 });
  return NextResponse.json(data.workflow_data, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
export async function POST(request: Request, { params }: Context) {
  const { organizationId, workflowId } = await params;
  const result = await access(organizationId);
  if ("error" in result) return result.error;
  if (result.role === "viewer") return NextResponse.json({ error: "Votre rôle autorise la consultation, pas la modification." }, { status: 403 });
  let raw: string;
  try { raw = await request.text(); } catch { return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 }); }
  if (!isWorkflowPayloadWithinLimit(raw)) return NextResponse.json({ error: "Scénario trop volumineux (limite 1 Mo)." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  if (!validateWorkflowDiagram(body)) return NextResponse.json({ error: "Structure de scénario invalide : vérifiez les nœuds, les connexions et les paramètres." }, { status: 422 });
  const workflowBody = body as { name: string; [key: string]: unknown };
  const name = workflowBody.name.trim().slice(0, 120);
  const { data, error } = await result.supabase.from("organization_workflows")
    .update({ name, workflow_data: { ...workflowBody, name }, updated_by: result.user.id, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId).eq("id", workflowId).select("id").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
}
