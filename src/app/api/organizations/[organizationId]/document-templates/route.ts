import { NextResponse } from "next/server";
import { getDocumentTemplate } from "@/lib/document-template-catalog";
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

export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await contextFor(organizationId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.from("organization_document_templates")
    .select("category,template_id,updated_at").eq("organization_id", organizationId);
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
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  const input = body as { category?: unknown; templateId?: unknown };
  if (typeof input.category !== "string" || !categories.includes(input.category) ||
      typeof input.templateId !== "string" ||
      !getDocumentTemplate(input.category as Parameters<typeof getDocumentTemplate>[0], input.templateId))
    return NextResponse.json({ error: "Ce modèle n'existe pas dans cette catégorie." }, { status: 400 });
  const { data, error } = await ctx.supabase.from("organization_document_templates").upsert({
    organization_id: organizationId, category: input.category, template_id: input.templateId, updated_by: ctx.userId,
  }, { onConflict: "organization_id,category" }).select("category,template_id,updated_at").single();
  if (error) return NextResponse.json({ error: "La sauvegarde du modèle a échoué." }, { status: 500 });
  return NextResponse.json({ template: data }, { headers: { "Cache-Control": "private, no-store" } });
}
