import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchLinkPreview, LinkPreviewError, normalizePreviewUrl } from "@/lib/link-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const parameters = new URL(request.url).searchParams;
  const organizationId = parameters.get("organizationId") ?? "";
  const rawUrl = parameters.get("url") ?? "";
  if (!organizationId) return NextResponse.json({ error: "Organisation requise." }, { status: 400 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
  const { data: previewEntitled, error: entitlementError } = await supabase.rpc("organization_has_entitlement", {
    target_organization_id: organizationId,
    target_entitlement: "link_previews",
  });
  if (entitlementError) {
    console.error("Link preview entitlement check failed:", entitlementError.code);
    return NextResponse.json({ error: "Droits de prévisualisation indisponibles." }, { status: 503 });
  }
  if (!previewEntitled) {
    return NextResponse.json({ error: "La prévisualisation enrichie n’est pas incluse dans la formule de cet espace." }, { status: 403 });
  }

  let normalizedUrl: URL;
  try { normalizedUrl = normalizePreviewUrl(rawUrl); }
  catch (error) {
    const message = error instanceof LinkPreviewError ? error.message : "URL invalide.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  let admin;
  try { admin = createSupabaseAdminClient(); }
  catch { return NextResponse.json({ error: "Cache de prévisualisation non configuré." }, { status: 503 }); }

  const urlHash = createHash("sha256").update(normalizedUrl.toString()).digest("hex");
  const now = new Date().toISOString();
  const { data: cached, error: cacheReadError } = await admin.from("link_preview_cache")
    .select("requested_url,final_url,title,description,site_name,image_url,fetched_at,expires_at")
     .eq("organization_id", organizationId).eq("url_hash", urlHash).gt("expires_at", now).maybeSingle();
  if (cacheReadError) {
    console.error("Link preview cache read failed:", cacheReadError.code);
    return NextResponse.json({ error: "Cache de prévisualisation indisponible." }, { status: 503 });
  }
  if (cached) {
    return NextResponse.json({
      requestedUrl: cached.requested_url,
      finalUrl: cached.final_url,
      title: cached.title,
      description: cached.description,
      siteName: cached.site_name,
      imageUrl: cached.image_url,
      cached: true,
    }, { headers: { "Cache-Control": "private, max-age=300" } });
  }

  const { data: allowed, error: quotaError } = await supabase.rpc("consume_link_preview_quota", { target_limit: 30 });
  if (quotaError) {
    console.error("Link preview quota check failed:", quotaError.code);
    return NextResponse.json({ error: "Limite de prévisualisation indisponible." }, { status: 503 });
  }
  if (!allowed) {
    return NextResponse.json({ error: "Limite quotidienne atteinte. Réessayez demain." }, {
      status: 429,
      headers: { "Retry-After": "3600", "Cache-Control": "no-store" },
    });
  }

  try {
    const preview = await fetchLinkPreview(normalizedUrl.toString());
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { error: cacheWriteError } = await admin.from("link_preview_cache").upsert({
      organization_id: organizationId,
      url_hash: urlHash,
      requested_url: preview.requestedUrl,
      final_url: preview.finalUrl,
      title: preview.title,
      description: preview.description,
      site_name: preview.siteName,
      image_url: preview.imageUrl,
      fetched_at: new Date().toISOString(),
      expires_at: expiresAt,
    }, { onConflict: "url_hash" });
    if (cacheWriteError) console.error("Link preview cache write failed:", cacheWriteError.code);
    return NextResponse.json({ ...preview, cached: false }, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (error) {
    const message = error instanceof LinkPreviewError ? error.message : "La prévisualisation n'a pas pu être chargée.";
    return NextResponse.json({ error: message }, { status: 422, headers: { "Cache-Control": "no-store" } });
  }
}
