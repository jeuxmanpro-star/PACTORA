import { NextResponse } from "next/server";
import { getDocumentTemplate } from "@/lib/document-template-catalog";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const categories = ["invoice","receipt","quote","purchase_order","deposit_slip","voucher","coupon","administrative","delivery_note"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CUSTOM_TEMPLATE_MAX_BYTES = 256 * 1024;
const CUSTOM_TEMPLATE_MAX_FIELDS = 300;

async function contextFor(organizationId: string) {
  if (!uuid.test(organizationId)) return { response: NextResponse.json({ error: "Organisation introuvable." }, { status: 404 }) };
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { response: NextResponse.json({ error: "Service indisponible." }, { status: 503 }) }; }
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("status,role")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { supabase, userId: auth.user.id, membership };
}

function validateCustomTemplate(value: unknown): { valid: true; template: Record<string, unknown> } | { valid: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { valid: false, message: "Modèle PDF invalide." };
  const template = value as Record<string, unknown>;
  if (!("basePdf" in template) || !Array.isArray(template.schemas) || template.schemas.length < 1 || template.schemas.length > 100) {
    return { valid: false, message: "Le modèle doit contenir un format PDF et entre 1 et 100 pages." };
  }
  let fields = 0;
  for (const page of template.schemas) {
    if (!Array.isArray(page) || page.length > CUSTOM_TEMPLATE_MAX_FIELDS) return { valid: false, message: "Une page contient trop de champs." };
    fields += page.length;
  }
  if (fields > CUSTOM_TEMPLATE_MAX_FIELDS) return { valid: false, message: "Le modèle dépasse 300 champs." };
  let serialized: string;
  try { serialized = JSON.stringify(template); } catch { return { valid: false, message: "Le modèle ne peut pas être sérialisé." }; }
  if (new TextEncoder().encode(serialized).byteLength > CUSTOM_TEMPLATE_MAX_BYTES) {
    return { valid: false, message: "Le modèle dépasse la limite de 256 Ko." };
  }
  return { valid: true, template };
}

export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await contextFor(organizationId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.from("organization_document_templates")
    .select("category,template_id,template_name,custom_template,updated_at").eq("organization_id", organizationId);
  if (error) return NextResponse.json({ error: "Impossible de charger les modèles." }, { status: 500 });
  return NextResponse.json({ templates: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await contextFor(organizationId);
  if ("response" in ctx) return ctx.response;
  if (!["owner","admin","manager"].includes(ctx.membership.role))
    return NextResponse.json({ error: "Seuls les gestionnaires peuvent modifier les modèles partagés." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  const input = body as { category?: unknown; templateId?: unknown; templateName?: unknown; customTemplate?: unknown };
  if (typeof input.category !== "string" || !categories.includes(input.category))
    return NextResponse.json({ error: "Catégorie de document invalide." }, { status: 400 });

  const custom = input.customTemplate === undefined ? null : validateCustomTemplate(input.customTemplate);
  if (custom && !custom.valid) return NextResponse.json({ error: custom.message }, { status: 400 });
  const templateName = input.templateName;
  if (custom && (typeof templateName !== "string" || templateName.trim().length < 3 || templateName.trim().length > 100))
    return NextResponse.json({ error: "Le nom du modèle doit contenir entre 3 et 100 caractères." }, { status: 400 });

  if (!custom && (typeof input.templateId !== "string" ||
      !getDocumentTemplate(input.category as Parameters<typeof getDocumentTemplate>[0], input.templateId)))
    return NextResponse.json({ error: "Ce modèle n'existe pas dans cette catégorie." }, { status: 400 });

  const row = {
    organization_id: organizationId,
    category: input.category,
    template_id: custom ? "custom-pdfme" : input.templateId as string,
    template_name: custom ? (templateName as string).trim() : null,
    custom_template: custom?.valid ? custom.template : null,
    updated_by: ctx.userId,
  };
  const { data, error } = await ctx.supabase.from("organization_document_templates").upsert(row, {
    onConflict: "organization_id,category",
  }).select("category,template_id,template_name,custom_template,updated_at").single();
  if (error) return NextResponse.json({ error: "La sauvegarde du modèle a échoué." }, { status: 500 });
  return NextResponse.json({ template: data }, { headers: { "Cache-Control": "private, no-store" } });
}
