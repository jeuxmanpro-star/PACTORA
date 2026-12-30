import { NextResponse } from "next/server";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { parseFeedbackStatusChange, parseFeedbackSubmission, readBoundedRequestText } from "@/lib/feedback";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ organizationId: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: RouteContext) {
  const { organizationId } = await params;
  if (!uuidPattern.test(organizationId)) return NextResponse.json({ error: "Espace introuvable." }, { status: 404 });
  const context = await getOrganizationContext(organizationId).catch(() => null);
  if (!context || context.authError || !context.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  if (context.membershipError || context.membership?.status !== "active" || !context.organization) {
    return NextResponse.json({ error: "Accès refusé à cet espace." }, { status: 403 });
  }
  const body = await readBoundedRequestText(request, 5_000);
  if (body.kind === "too_large") return NextResponse.json({ error: "Retour trop volumineux." }, { status: 413 });
  if (body.kind === "invalid") return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  let value: unknown;
  try { value = JSON.parse(body.text); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const submission = parseFeedbackSubmission(value);
  if (!submission) return NextResponse.json({ error: "Vérifiez le type de retour, la note et le message (10 à 3 000 caractères)." }, { status: 400 });
  const { data, error } = await context.supabase.from("organization_feedback").insert({
    organization_id: organizationId, user_id: context.user.id, category: submission.category,
    rating: submission.rating, message: submission.message, page_path: submission.pagePath,
  }).select("id,created_at").single();
  if (error?.message?.includes("feedback_rate_limited")) {
    return NextResponse.json({ error: "Limite atteinte : cinq retours maximum par heure. Réessayez plus tard." }, { status: 429 });
  }
  if (error || !data) return NextResponse.json({ error: "Votre retour n’a pas pu être enregistré. Réessayez." }, { status: 500 });
  return NextResponse.json({ saved: true, feedbackId: data.id, createdAt: data.created_at }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const { organizationId } = await params;
  if (!uuidPattern.test(organizationId)) return NextResponse.json({ error: "Espace introuvable." }, { status: 404 });
  const context = await getOrganizationContext(organizationId).catch(() => null);
  if (!context || context.authError || !context.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  if (context.membershipError || context.membership?.status !== "active" || !["owner", "admin"].includes(context.membership.role)) {
    return NextResponse.json({ error: "Réservé aux propriétaires et administrateurs actifs." }, { status: 403 });
  }
  const bodyResult = await readBoundedRequestText(request, 1_000);
  if (bodyResult.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (bodyResult.kind === "invalid") return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  let value: unknown;
  try { value = JSON.parse(bodyResult.text); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const body = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  if (typeof body.feedbackId !== "string" || !uuidPattern.test(body.feedbackId)) {
    return NextResponse.json({ error: "Retour introuvable." }, { status: 400 });
  }
  const status = parseFeedbackStatusChange(value);
  if (!status) return NextResponse.json({ error: "Statut de traitement invalide." }, { status: 400 });
  const { data, error } = await context.supabase
    .from("organization_feedback")
    .update({ status })
    .eq("id", body.feedbackId)
    .eq("organization_id", organizationId)
    .select("id,status")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Mise à jour impossible. Vérifiez les droits et réessayez." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Retour introuvable dans cet espace." }, { status: 404 });
  return NextResponse.json({ saved: true, feedbackId: data.id, status: data.status }, {
    status: 200, headers: { "Cache-Control": "private, no-store" },
  });
}
