import { createHash, randomUUID } from "node:crypto";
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

  const ownerToken = randomUUID();
  const { data: acquired, error: lockError } = await admin.rpc("acquire_link_preview_fetch_lock", {
    target_organization_id: organizationId,
    target_url_hash: urlHash,
    target_owner_token: ownerToken,
    target_lease_seconds: 15,
  });
  if (lockError) {
    console.error("Link preview fetch lock failed:", lockError.code);
    return NextResponse.json({ error: "Coordination de prévisualisation indisponible." }, { status: 503 });
  }

  if (!acquired) {
    // Another request owns the fetch. Wait briefly for its cache write instead of
    // charging quota or issuing a second request to the remote origin.
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 150));
      const { data: shared, error: sharedReadError } = await admin.from("link_preview_cache")
        .select("requested_url,final_url,title,description,site_name,image_url")
        .eq("organization_id", organizationId).eq("url_hash", urlHash)
        .gt("expires_at", new Date().toISOString()).maybeSingle();
      if (sharedReadError) {
        console.error("Shared link preview cache read failed:", sharedReadError.code);
        return NextResponse.json({ error: "Cache de prévisualisation indisponible." }, { status: 503 });
      }
      if (shared) {
        return NextResponse.json({
          requestedUrl: shared.requested_url,
          finalUrl: shared.final_url,
          title: shared.title,
          description: shared.description,
          siteName: shared.site_name,
          imageUrl: shared.image_url,
          cached: true,
          sharedFetch: true,
        }, { headers: { "Cache-Control": "private, max-age=300" } });
      }
    }
    return NextResponse.json({ error: "Cet aperçu est déjà en cours de chargement. Réessayez dans un instant." }, {
      status: 409,
      headers: { "Retry-After": "2", "Cache-Control": "no-store" },
    });
  }

  try {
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
    }, { onConflict: "organization_id,url_hash" });
    if (cacheWriteError) console.error("Link preview cache write failed:", cacheWriteError.code);
    return NextResponse.json({ ...preview, cached: false }, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (error) {
    const message = error instanceof LinkPreviewError ? error.message : "La prévisualisation n'a pas pu être chargée.";
    return NextResponse.json({ error: message }, { status: 422, headers: { "Cache-Control": "no-store" } });
  } finally {
    const { error: releaseError } = await admin.rpc("release_link_preview_fetch_lock", {
      target_organization_id: organizationId,
      target_url_hash: urlHash,
      target_owner_token: ownerToken,
    });
    if (releaseError) console.error("Link preview fetch lock release failed:", releaseError.code);
  }
}
