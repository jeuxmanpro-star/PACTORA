import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateOrganizationFormAnswers, validateOrganizationFormSchema } from "@/lib/organization-forms";

type Context = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { slug } = await params;
  if (!/^[a-f0-9]{36}$/.test(slug)) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  }
  const { data, error } = await supabase.rpc("get_public_organization_form", { p_slug: slug }).maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const schema = validateOrganizationFormSchema(data.form_schema);
  if (!schema) return NextResponse.json({ error: "Ce formulaire est indisponible." }, { status: 410 });
  return NextResponse.json({ form: { id: data.id, title: data.title, description: data.description, schema } },
    { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } });
}

export async function POST(request: Request, { params }: Context) {
  const { slug } = await params;
  if (!/^[a-f0-9]{36}$/.test(slug)) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  let rawBody: string;
  try { rawBody = await request.text(); } catch { return NextResponse.json({ error: "Corps illisible." }, { status: 400 }); }
  if (new TextEncoder().encode(rawBody).byteLength > 70_000) return NextResponse.json({ error: "Réponse trop volumineuse." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  if (!body || typeof body !== "object" || !("answers" in body))
    return NextResponse.json({ error: "Réponses manquantes." }, { status: 400 });
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  }
  const { data: form, error: formError } = await supabase.rpc("get_public_organization_form", { p_slug: slug }).maybeSingle();
  const schema = form ? validateOrganizationFormSchema(form.form_schema) : null;
  if (formError || !form || !schema) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const answers = validateOrganizationFormAnswers(schema, (body as { answers: unknown }).answers);
  if (!answers) return NextResponse.json({ error: "Certaines réponses sont invalides ou obligatoires." }, { status: 400 });
  const { data, error } = await supabase.rpc("submit_public_organization_form", { p_slug: slug, p_answers: answers });
  if (error || !data) return NextResponse.json({ error: "Impossible d'enregistrer votre réponse." }, { status: 500 });
  return NextResponse.json({ submitted: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
