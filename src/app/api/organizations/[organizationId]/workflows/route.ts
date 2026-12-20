import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ organizationId: string }> };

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
  const { organizationId } = await params;
  const result = await access(organizationId);
  if ("error" in result) return result.error;
  const { data, error } = await result.supabase.from("organization_workflows")
    .select("id,name,updated_at,created_at").eq("organization_id", organizationId)
    .order("updated_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Impossible de charger les scénarios." }, { status: 500 });
  return NextResponse.json({ workflows: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const result = await access(organizationId);
  if ("error" in result) return result.error;
  if (result.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de créer un scénario." }, { status: 403 });
  let body: { name?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (!name) return NextResponse.json({ error: "Donnez un nom au scénario." }, { status: 400 });
  const workflowData = { name, globalVariables: {}, layoutDirection: "DOWN", nodes: [], edges: [] };
  const { data, error } = await result.supabase.from("organization_workflows").insert({
    organization_id: organizationId, name, workflow_data: workflowData,
    created_by: result.user.id, updated_by: result.user.id,
  }).select("id,name").single();
  if (error || !data) return NextResponse.json({ error: "Impossible de créer le scénario." }, { status: 500 });
  return NextResponse.json(data, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
