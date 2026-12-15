import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ organizationId: string; documentId: string; versionId: string }> },
) {
  const { organizationId, documentId, versionId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 });
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { data: version, error } = await supabase.from("document_versions")
    .select("storage_path,mime_type,checksum_sha256,byte_size")
    .eq("id", versionId)
    .eq("document_id", documentId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error || !version || version.mime_type !== "application/pdf" || !version.checksum_sha256) {
    return NextResponse.json({ error: "PDF preview unavailable" }, { status: 404 });
  }

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Storage unavailable" }, { status: 503 });
  }

  const { data: blob, error: downloadError } = await admin.storage
    .from("pactora-private-documents")
    .download(version.storage_path);
  if (downloadError || !blob) return NextResponse.json({ error: "PDF preview unavailable" }, { status: 404 });

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== version.checksum_sha256 || bytes.byteLength !== version.byte_size) {
    return NextResponse.json({ error: "PDF source integrity check failed" }, { status: 409 });
  }

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
