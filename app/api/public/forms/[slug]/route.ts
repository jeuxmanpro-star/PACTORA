import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateOrganizationFormAnswers, validateOrganizationFormSchema } from "@/lib/organization-forms";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { dispatchOrganizationAutomationEvent } from "@/lib/automations/dispatch-event";

type Context = { params: Promise<{ slug: string }> };
type PublicFormRecord = { id: string; title: string; description: string; form_schema: unknown };

export async function GET(_request: Request, { params }: Context) {
  const { slug } = await params;
  if (!/^[a-f0-9]{36}$/.test(slug)) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  }
  const { data, error } = await supabase.rpc("get_public_organization_form", { p_slug: slug }).maybeSingle();
  const publicForm = data as unknown as PublicFormRecord | null;
  if (error || !publicForm) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const schema = validateOrganizationFormSchema(publicForm.form_schema);
  if (!schema) return NextResponse.json({ error: "Ce formulaire est indisponible." }, { status: 410 });
  return NextResponse.json({ form: { id: publicForm.id, title: publicForm.title, description: publicForm.description, schema } },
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
  const payload = body as { answers: unknown; website?: unknown };
  // Honeypot: silently accept automated submissions without storing them.
  if (typeof payload.website === "string" && payload.website.trim())
    return NextResponse.json({ submitted: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch {
    return NextResponse.json({ error: "Service indisponible." }, { status: 503 });
  }
  const { data: form, error: formError } = await supabase.rpc("get_public_organization_form", { p_slug: slug }).maybeSingle();
  const publicForm = form as unknown as PublicFormRecord | null;
  const schema = publicForm ? validateOrganizationFormSchema(publicForm.form_schema) : null;
  if (formError || !publicForm || !schema) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
  const answers = validateOrganizationFormAnswers(schema, payload.answers);
  if (!answers) return NextResponse.json({ error: "Certaines réponses sont invalides ou obligatoires." }, { status: 400 });
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  const clientAddress = requestHeaders.get("x-real-ip") || forwarded || "unknown";
  const fingerprint = createHash("sha256").update(`${slug}|${clientAddress}|${requestHeaders.get("user-agent") || "unknown"}`).digest("hex");
  let admin: ReturnType<typeof createSupabaseAdminClient>;
  try {
    // These write-side SECURITY DEFINER RPCs are service-role-only. Never expose
    // the caller-controlled fingerprint or the submission RPC through the anon API.
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Service de soumission indisponible." }, { status: 503 });
  }
  const { data: allowed, error: limitError } = await admin.rpc("consume_public_form_submission_limit", {
    p_slug: slug, p_fingerprint_hash: fingerprint, p_limit: 5, p_window_seconds: 900,
  });
  if (limitError) return NextResponse.json({ error: "La protection anti-abus est temporairement indisponible." }, { status: 503 });
  if (allowed !== true) return NextResponse.json({ error: "Trop de tentatives. Réessayez dans quelques minutes." }, { status: 429, headers: { "Retry-After": "900", "Cache-Control": "no-store" } });
  const { data, error } = await admin.rpc("submit_public_organization_form", { p_slug: slug, p_answers: answers });
  if (error || !data) return NextResponse.json({ error: "Impossible d'enregistrer votre réponse." }, { status: 500 });
  const submissionId = typeof data === "string" ? data : "";
  if (submissionId) {
    // The response is already persisted. Automation is a secondary side effect:
    // a missing service-role key or an automation outage must never turn a
    // successful submission into an apparent failure for the respondent.
    try {
      const { data: ownerForm, error: ownerError } = await admin.from("organization_forms")
        .select("organization_id").eq("id", publicForm.id).maybeSingle();
      if (ownerError) throw ownerError;
      if (ownerForm?.organization_id) {
        await dispatchOrganizationAutomationEvent({
          organizationId: ownerForm.organization_id,
          eventId: submissionId,
          eventType: "form.response.created",
          payload: {
            submissionId, formId: publicForm.id, formTitle: publicForm.title,
            submittedAt: new Date().toISOString(),
          },
        });
      }
    } catch (dispatchError) {
      console.error("Form submission was saved but automation dispatch failed:", dispatchError);
    }
  }
  return NextResponse.json({ submitted: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
