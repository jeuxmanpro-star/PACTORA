import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ organizationId: string; documentId: string; requestId: string }> },
) {
  const { organizationId, documentId, requestId } = await params;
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

  const { data: finalization, error } = await supabase.from("signature_pdf_finalizations")
    .select("id,storage_path,final_pdf_sha256,byte_size")
    .eq("organization_id", organizationId)
    .eq("document_id", documentId)
    .eq("signature_request_id", requestId)
    .eq("status", "ready")
    .maybeSingle();
  if (error || !finalization) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Storage unavailable" }, { status: 503 });
  }

  const { data: blob, error: downloadError } = await admin.storage
    .from("pactora-finalized-signatures")
    .download(finalization.storage_path);
  if (downloadError || !blob) {
    return NextResponse.json({ error: "Final PDF unavailable" }, { status: 404 });
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== finalization.final_pdf_sha256 || bytes.byteLength !== finalization.byte_size) {
    return NextResponse.json({ error: "Final PDF integrity check failed" }, { status: 409 });
  }

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="pactora-signed-${requestId}.pdf"`,
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
