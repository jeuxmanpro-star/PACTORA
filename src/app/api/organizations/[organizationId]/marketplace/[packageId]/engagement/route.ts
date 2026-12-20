import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string; packageId: string }> }) {
 const { organizationId, packageId } = await params;
 if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(packageId)) return NextResponse.json({ error: "Référence invalide." }, { status: 400 });
 const supabase = await createSupabaseServerClient();
 const { data: { user } } = await supabase.auth.getUser();
 if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
 const { data: membership } = await supabase.from("organization_memberships").select("status").eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
 if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
 const { data: listing } = await supabase.from("marketplace_pact_packages").select("id,publisher_user_id").eq("id", packageId).eq("status", "published").maybeSingle();
 if (!listing) return NextResponse.json({ error: "Ressource introuvable." }, { status: 404 });
 let payload: { action?: string; rating?: number; title?: string; body?: string; reason?: string; details?: string };
 try { payload = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
 if (payload.action === "report") {
  if (listing.publisher_user_id === user.id) return NextResponse.json({ error: "Vous ne pouvez pas signaler votre propre ressource." }, { status: 403 });
  const reasons = ["copyright", "malware_or_security", "misleading", "spam", "abusive_content", "license_violation", "other"];
  const reason = String(payload.reason ?? "");
  const details = String(payload.details ?? "").trim().slice(0, 1600);
  if (!reasons.includes(reason) || details.length < 10) return NextResponse.json({ error: "Choisissez un motif et expliquez le signalement (10 caractères minimum)." }, { status: 400 });
  const { error } = await supabase.from("marketplace_pact_reports").insert({
   package_id: packageId, reporter_user_id: user.id, reason, details, status: "open",
  });
  if (error) {
   if (error.code === "23505") return NextResponse.json({ error: "Vous avez déjà un signalement en cours pour cette ressource." }, { status: 409 });
   return NextResponse.json({ error: "Envoi du signalement impossible." }, { status: 500 });
  }
  return NextResponse.json({ success: true, message: "Signalement transmis à l’équipe de modération." });
 }
 if (payload.action === "favorite") {
  const { data: old } = await supabase.from("marketplace_pact_favorites").select("package_id").eq("package_id", packageId).eq("user_id", user.id).maybeSingle();
  if (old) {
   const { error } = await supabase.from("marketplace_pact_favorites").delete().eq("package_id", packageId).eq("user_id", user.id);
   if (error) return NextResponse.json({ error: "Suppression impossible." }, { status: 500 });
   return NextResponse.json({ favorited: false });
  }
  const { error } = await supabase.from("marketplace_pact_favorites").insert({ package_id: packageId, user_id: user.id });
  if (error) return NextResponse.json({ error: "Ajout aux favoris impossible." }, { status: 500 });
  return NextResponse.json({ favorited: true });
 }
 if (payload.action === "review") {
  if (listing.publisher_user_id === user.id) return NextResponse.json({ error: "Vous ne pouvez pas évaluer votre propre ressource." }, { status: 403 });
  const rating = Number(payload.rating), title = String(payload.title ?? "").trim().slice(0, 100), body = String(payload.body ?? "").trim().slice(0, 1200);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || title.length < 3 || body.length < 10) return NextResponse.json({ error: "Note, titre ou commentaire invalide." }, { status: 400 });
  const { error } = await supabase.from("marketplace_pact_reviews").upsert({ package_id: packageId, reviewer_user_id: user.id, rating, title, body, status: "published" }, { onConflict: "package_id,reviewer_user_id" });
  if (error) return NextResponse.json({ error: "Enregistrement de l’avis impossible." }, { status: 500 });
  return NextResponse.json({ success: true, message: "Votre avis est publié." });
 }
 return NextResponse.json({ error: "Action non reconnue." }, { status: 400 });
}