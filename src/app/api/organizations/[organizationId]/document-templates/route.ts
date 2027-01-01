import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { getDocumentTemplate } from "@/lib/document-template-catalog";
import { validateCustomPdfTemplate } from "@/lib/pdf-template-validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const categories = ["invoice","receipt","quote","purchase_order","deposit_slip","voucher","coupon","administrative","delivery_note"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

export async function GET(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await contextFor(organizationId);
  if ("response" in ctx) return ctx.response;
  const url = new URL(request.url);
  const previewCategory = url.searchParams.get("previewDocuments");
  if (previewCategory !== null) {
    if (!categories.includes(previewCategory)) {
      return NextResponse.json({ error: "Catégorie de prévisualisation invalide." }, { status: 400 });
    }
    const documentTypes: Record<string, string[]> = {
      invoice: ["invoice", "credit_note"],
      receipt: ["receipt"],
      quote: ["quote"],
      purchase_order: ["purchase_order"],
      deposit_slip: ["deposit_slip"],
      voucher: ["voucher"],
      coupon: ["coupon"],
      administrative: ["letter", "certificate", "report", "administrative"],
      delivery_note: ["delivery_note"],
    };
    const { data, error } = await ctx.supabase.from("sales_documents")
      .select("id,document_number,document_type,status,issue_date,total_minor,currency")
      .eq("organization_id", organizationId)
      .in("document_type", documentTypes[previewCategory])
      .order("issue_date", { ascending: false })
      .limit(30);
    if (error) return NextResponse.json({ error: "Impossible de charger les documents à prévisualiser." }, { status: 500 });
    return NextResponse.json({ documents: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const historyCategory = url.searchParams.get("history");
  if (historyCategory !== null) {
    if (!categories.includes(historyCategory)) return NextResponse.json({ error: "Catégorie invalide." }, { status: 400 });
    const { data, error } = await ctx.supabase.from("organization_document_template_versions")
      .select("id,category,version,template_id,template_name,custom_template,created_at")
      .eq("organization_id", organizationId).eq("category", historyCategory)
      .order("version", { ascending: false }).limit(50);
    if (error) return NextResponse.json({ error: "Impossible de charger l’historique des modèles." }, { status: 500 });
    return NextResponse.json({ versions: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  }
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
  const parsed = await readBoundedJsonObject(request, 280_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const input = parsed.value as { category?: unknown; templateId?: unknown; templateName?: unknown; customTemplate?: unknown };
  if (typeof input.category !== "string" || !categories.includes(input.category))
    return NextResponse.json({ error: "Catégorie de document invalide." }, { status: 400 });

  const custom = input.customTemplate === undefined ? null : validateCustomPdfTemplate(input.customTemplate);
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


export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await contextFor(organizationId);
  if ("response" in ctx) return ctx.response;
  if (!["owner", "admin", "manager"].includes(ctx.membership.role)) {
    return NextResponse.json({ error: "Seuls les gestionnaires peuvent restaurer un modèle partagé." }, { status: 403 });
  }
  const parsed = await readBoundedJsonObject(request, 280_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const input = parsed.value as { action?: unknown; category?: unknown; versionId?: unknown };
  if (input.action !== "restore" || typeof input.category !== "string" ||
      !categories.includes(input.category) || typeof input.versionId !== "string" ||
      !uuid.test(input.versionId)) {
    return NextResponse.json({ error: "Version de modèle invalide." }, { status: 400 });
  }
  const { error } = await ctx.supabase.rpc("restore_organization_document_template_version", {
    p_organization_id: organizationId,
    p_category: input.category,
    p_version_id: input.versionId,
  });
  if (error) {
    const forbidden = error.code === "42501";
    return NextResponse.json({ error: forbidden ? "Restauration non autorisée." : "La restauration du modèle a échoué." }, { status: forbidden ? 403 : 500 });
  }
  const { data, error: readError } = await ctx.supabase.from("organization_document_templates")
    .select("category,template_id,template_name,custom_template,updated_at")
    .eq("organization_id", organizationId).eq("category", input.category).single();
  if (readError) return NextResponse.json({ error: "Le modèle a été restauré, mais sa relecture a échoué." }, { status: 500 });
  return NextResponse.json({ template: data }, { headers: { "Cache-Control": "private, no-store" } });
}
