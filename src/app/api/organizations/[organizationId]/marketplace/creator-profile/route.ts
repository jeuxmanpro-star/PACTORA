import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
export async function PUT(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return NextResponse.json({ error: "Organisation invalide." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) return NextResponse.json({ error: "Gestion réservée aux responsables." }, { status: 403 });
  let payload: { displayName?: string; bio?: string; websiteUrl?: string };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Données invalides." }, { status: 400 }); }
  const displayName = String(payload.displayName ?? "").trim().slice(0, 80);
  const bio = String(payload.bio ?? "").trim().slice(0, 1200);
  const websiteUrl = String(payload.websiteUrl ?? "").trim();
  if (displayName.length < 2 || (websiteUrl && (!/^https:\/\//i.test(websiteUrl) || websiteUrl.length > 300))) return NextResponse.json({ error: "Nom public ou adresse web invalide. HTTPS est obligatoire." }, { status: 400 });
  const { data: existing } = await supabase.from("marketplace_creator_profiles").select("slug").eq("user_id", user.id).maybeSingle();
  const base = displayName.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "createur";
  const slug = existing?.slug ?? `${base}-${user.id.replace(/-/g, "").slice(0, 6)}`;
  const { data, error } = await supabase.from("marketplace_creator_profiles").upsert({ user_id: user.id, slug, display_name: displayName, bio, website_url: websiteUrl || null }, { onConflict: "user_id" }).select("slug,display_name,bio,website_url").single();
  if (error || !data) return NextResponse.json({ error: "Enregistrement du profil créateur impossible." }, { status: 500 });
  return NextResponse.json({ success: true, profile: data, message: "Votre vitrine créateur est enregistrée." }, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
