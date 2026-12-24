import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ organizationId: string; formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: Context) {
  const { organizationId, formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const { data: form } = await supabase.from("organization_forms").select("id,title,form_schema")
    .eq("organization_id", organizationId).eq("id", formId).maybeSingle();
  if (!form) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const { data, error, count } = await supabase.from("organization_form_submissions")
    .select("id,answers,submitted_at", { count: "exact" })
    .eq("form_id", formId).order("submitted_at", { ascending: false }).limit(500);
  if (error) return NextResponse.json({ error: "Impossible de charger les réponses." }, { status: 500 });
  return NextResponse.json({
    title: form.title,
    fields: Array.isArray(form.form_schema?.fields) ? form.form_schema.fields : [],
    submissions: data ?? [],
    total: count ?? 0,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
