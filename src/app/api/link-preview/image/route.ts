import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchLinkPreviewImage, LinkPreviewError, normalizePreviewUrl, secondsUntilNextUtcMidnight } from "@/lib/link-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return new NextResponse(null, { status: 503 }); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new NextResponse(null, { status: 401 });

  const parameters = new URL(request.url).searchParams;
  const organizationId = parameters.get("organizationId") ?? "";
  if (!organizationId) return new NextResponse(null, { status: 400 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) return new NextResponse(null, { status: 403 });
  let imageUrl: string;
  try { imageUrl = normalizePreviewUrl(parameters.get("url") ?? "").toString(); }
  catch { return new NextResponse(null, { status: 400 }); }

  let admin;
  try { admin = createSupabaseAdminClient(); }
  catch { return new NextResponse(null, { status: 503 }); }
  const { data: cachedImage, error } = await admin.from("link_preview_cache")
    .select("url_hash").eq("organization_id", organizationId).eq("image_url", imageUrl).gt("expires_at", new Date().toISOString()).limit(1).maybeSingle();
  if (error || !cachedImage) return new NextResponse(null, { status: 404 });

  const { data: allowed, error: quotaError } = await supabase.rpc("consume_link_preview_quota", {
    target_limit: 100,
    target_action: "image",
  });
  if (quotaError) {
    console.error("Link preview image quota check failed:", quotaError.code);
    return new NextResponse(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!allowed) {
    return new NextResponse(null, {
      status: 429,
      headers: { "Retry-After": String(secondsUntilNextUtcMidnight()), "Cache-Control": "no-store" },
    });
  }

  try {
    const image = await fetchLinkPreviewImage(imageUrl);
    return new NextResponse(new Uint8Array(image.body), {
      status: 200,
      headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(image.body.byteLength),
        "Cache-Control": "private, max-age=1800",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    if (!(error instanceof LinkPreviewError)) console.error("Link preview image proxy failed.");
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
}
