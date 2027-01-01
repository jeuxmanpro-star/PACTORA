import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createPublicFormSlug, validateOrganizationFormSchema } from "@/lib/organization-forms";

type Context = { params: Promise<{ organizationId: string; formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  const { organizationId, formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const ctx = await access(organizationId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.from("organization_forms").select("id,title,description,form_schema,status,public_slug,updated_at")
    .eq("organization_id", organizationId).eq("id", formId).maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  return NextResponse.json({ form: data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, { params }: Context) {
  const { organizationId, formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const ctx = await access(organizationId);
  if ("response" in ctx) return ctx.response;
  if (ctx.role === "viewer") return NextResponse.json({ error: "Modification interdite." }, { status: 403 });
  const parsed = await readBoundedJsonObject(request, 256_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const input = parsed.value;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const schema = validateOrganizationFormSchema(input.schema);
  if (!title || title.length > 160 || description.length > 2000 || !schema)
    return NextResponse.json({ error: "Titre, description ou structure invalide." }, { status: 400 });
  const publish = input.publish === true;
  const current = await ctx.supabase.from("organization_forms").select("public_slug,status")
    .eq("organization_id", organizationId).eq("id", formId).maybeSingle();
  if (current.error || !current.data) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const publicSlug = publish ? current.data.public_slug || createPublicFormSlug() : current.data.public_slug;
  const { data, error } = await ctx.supabase.from("organization_forms").update({
    title, description, form_schema: schema, status: publish ? "published" : "draft",
    public_slug: publicSlug, published_at: publish ? new Date().toISOString() : null, updated_at: new Date().toISOString(), updated_by: ctx.user.id,
  }).eq("organization_id", organizationId).eq("id", formId)
    .select("id,title,status,public_slug,updated_at").single();
  if (error || !data) return NextResponse.json({ error: "La sauvegarde a échoué." }, { status: 500 });
  return NextResponse.json({ form: data }, { headers: { "Cache-Control": "private, no-store" } });
}
