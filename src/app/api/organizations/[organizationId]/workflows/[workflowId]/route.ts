import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
function validDiagram(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return typeof data.name === "string" && data.name.length <= 120
    && Array.isArray(data.nodes) && data.nodes.length <= 250
    && Array.isArray(data.edges) && data.edges.length <= 500
    && !!data.globalVariables && typeof data.globalVariables === "object"
    && (data.layoutDirection === "DOWN" || data.layoutDirection === "RIGHT");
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
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 1024 * 1024) return NextResponse.json({ error: "Scénario trop volumineux (limite 1 Mo)." }, { status: 413 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  if (!validDiagram(body)) return NextResponse.json({ error: "Structure de scénario invalide ou trop volumineuse." }, { status: 422 });
  const name = body.name.trim().slice(0, 120);
  const { data, error } = await result.supabase.from("organization_workflows")
    .update({ name, workflow_data: { ...body, name }, updated_by: result.user.id, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId).eq("id", workflowId).select("id").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
}
