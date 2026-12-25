import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ organizationId: string; envelopeId: string }> }) {
  const { organizationId, envelopeId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(envelopeId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Unavailable" }, { status: 503 }); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const admin = createSupabaseAdminClient();
  const { data: artifact, error } = await admin.from("signature_artifacts")
    .select("storage_path,checksum_sha256,envelope_id")
    .eq("envelope_id", envelopeId).eq("organization_id", organizationId)
    .eq("artifact_type", "evidence_certificate").maybeSingle();
  if (error || !artifact) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: file, error: downloadError } = await admin.storage.from("pactora-private-documents").download(artifact.storage_path);
  if (downloadError || !file) return NextResponse.json({ error: "Certificate unavailable" }, { status: 503 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (actualHash !== artifact.checksum_sha256) return NextResponse.json({ error: "Certificate integrity check failed" }, { status: 409 });
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="pactora-sign-certificate-' + envelopeId + '.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Pactora-SHA256": actualHash,
    },
  });
}
