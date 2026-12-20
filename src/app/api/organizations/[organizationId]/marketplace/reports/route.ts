import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const UUID = /^[0-9a-f-]{36}$/i;
const REASONS = ["copyright", "malware_or_security", "misleading", "spam", "abusive_content", "license_violation", "other"] as const;

export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!UUID.test(organizationId)) return NextResponse.json({ error: "Organisation invalide." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });

  let payload: { packageId?: string; reviewId?: string | null; reason?: string; details?: string };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  const packageId = String(payload.packageId ?? "");
  const reviewId = payload.reviewId ? String(payload.reviewId) : null;
  const reason = String(payload.reason ?? "");
  const details = String(payload.details ?? "").trim();
  if (!UUID.test(packageId) || (reviewId && !UUID.test(reviewId)) || !REASONS.includes(reason as typeof REASONS[number]) || details.length > 1600) {
    return NextResponse.json({ error: "Les informations du signalement sont invalides." }, { status: 400 });
  }
  const { data: report, error } = await supabase.from("marketplace_pact_reports").insert({
    package_id: packageId, review_id: reviewId, reporter_user_id: user.id, reason, details,
  }).select("id,status,created_at").single();
  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "Vous avez déjà un signalement ouvert pour cette ressource." }, { status: 409 });
    if (error.code === "42501") return NextResponse.json({ error: "Cette ressource ne peut pas être signalée dans son état actuel." }, { status: 403 });
    return NextResponse.json({ error: "Enregistrement du signalement impossible." }, { status: 500 });
  }
  return NextResponse.json({ success: true, report, message: "Signalement transmis à l’équipe de modération." }, { status: 201 });
}

export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!UUID.test(organizationId)) return NextResponse.json({ error: "Organisation invalide." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const { data: allowed } = await supabase.rpc("is_marketplace_moderator");
  if (!allowed) return NextResponse.json({ error: "Accès réservé à la modération de la plateforme." }, { status: 403 });
  const { data, error } = await supabase.from("marketplace_pact_reports")
    .select("id,package_id,review_id,reporter_user_id,reason,details,status,resolution_note,reviewed_by,reviewed_at,created_at,marketplace_pact_packages(title,status),marketplace_pact_reviews(title,body,status)")
    .in("status", ["open", "in_review"]).order("created_at", { ascending: true }).limit(100);
  if (error) return NextResponse.json({ error: "Chargement de la file de modération impossible." }, { status: 500 });
  return NextResponse.json({ reports: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!UUID.test(organizationId)) return NextResponse.json({ error: "Organisation invalide." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  let payload: { reportId?: string; action?: string; note?: string };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  const reportId = String(payload.reportId ?? ""), action = String(payload.action ?? ""), note = String(payload.note ?? "").trim();
  const actions = ["marked_in_review", "hide_package", "restore_package", "hide_review", "restore_review", "dismiss_report", "resolve_report"];
  if (!UUID.test(reportId) || !actions.includes(action) || note.length > 1600) return NextResponse.json({ error: "Décision de modération invalide." }, { status: 400 });
  const { data, error } = await supabase.rpc("moderate_marketplace_pact_report", { p_report_id: reportId, p_action: action, p_note: note });
  if (error) return NextResponse.json({ error: error.message.includes("permission") ? "Accès réservé aux modérateurs." : "La décision de modération n’a pas pu être appliquée." }, { status: error.message.includes("permission") ? 403 : 409 });
  return NextResponse.json({ success: true, report: data, message: "Décision enregistrée dans l’historique de modération." });
}
