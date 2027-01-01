import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateOrganizationFormSchema } from "@/lib/organization-forms";

type Context = { params: Promise<{ organizationId: string }> };

async function access(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { supabase, user: auth.user, role: membership.role };
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  const ctx = await access(organizationId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.from("organization_forms")
    .select("id,title,description,status,public_slug,created_at,updated_at")
    .eq("organization_id", organizationId).order("updated_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Impossible de charger les formulaires." }, { status: 500 });
  return NextResponse.json({ forms: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const ctx = await access(organizationId);
  if ("response" in ctx) return ctx.response;
  if (ctx.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de créer un formulaire." }, { status: 403 });
  const parsed = await readBoundedJsonObject(request, 256_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const input = parsed.value;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const schema = validateOrganizationFormSchema(input.schema);
  if (!title || title.length > 160 || description.length > 2000 || !schema)
    return NextResponse.json({ error: "Titre, description ou structure de formulaire invalide." }, { status: 400 });
  const { data, error } = await ctx.supabase.from("organization_forms").insert({
    organization_id: organizationId, title, description, form_schema: schema,
    created_by: ctx.user.id, updated_by: ctx.user.id,
  }).select("id,title,status,updated_at").single();
  if (error || !data) return NextResponse.json({ error: "Impossible de créer le formulaire. Vérifiez que la migration est appliquée." }, { status: 500 });
  return NextResponse.json({ form: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
