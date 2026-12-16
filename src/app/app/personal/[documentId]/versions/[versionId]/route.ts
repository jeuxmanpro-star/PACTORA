import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ documentId: string; versionId: string }> },
) {
  const { documentId, versionId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 });
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: document } = await supabase.from("personal_documents")
    .select("id,status")
    .eq("id", documentId)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (!document || !["active", "archived"].includes(document.status)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { data: version, error } = await supabase.from("personal_document_versions")
    .select("storage_path, original_filename")
    .eq("id", versionId)
    .eq("document_id", documentId)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (error || !version) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data, error: signError } = await supabase.storage
    .from("pactora-personal-documents")
    .createSignedUrl(version.storage_path, 60, { download: version.original_filename });
  if (signError || !data?.signedUrl) {
    return NextResponse.json({ error: "Download unavailable" }, { status: 403 });
  }

  return NextResponse.redirect(data.signedUrl, {
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
