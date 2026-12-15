import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ organizationId: string; documentId: string; versionId: string }> }) {
  const { organizationId, documentId, versionId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 }); }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: version, error } = await supabase.from("document_versions")
    .select("storage_path, original_filename")
    .eq("id", versionId)
    .eq("document_id", documentId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error || !version) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data, error: signingError } = await supabase.storage
    .from("pactora-private-documents")
    .createSignedUrl(version.storage_path, 60, { download: version.original_filename });
  if (signingError || !data?.signedUrl) return NextResponse.json({ error: "Download unavailable" }, { status: 403 });
  return NextResponse.redirect(data.signedUrl);
}
