import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "../../../../../../../lib/supabase/server";

export const dynamic = "force-dynamic";

const idsSchema = z.object({ organizationId: z.string().uuid(), documentId: z.string().uuid(), versionId: z.string().uuid() });
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ organizationId: string; documentId: string; versionId: string }> }) {
  const ids = idsSchema.safeParse(await params);
  if (!ids.success) return failure("Not found", 404);
  const { organizationId, documentId, versionId } = ids.data;

  try {
    const supabase = await createSupabaseServerClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return failure("Unauthorized", 401);

    // RLS checks current membership; archived or inaccessible files cannot issue a new URL.
    const { data: document, error: documentError } = await supabase.from("documents")
      .select("status, archived_at").eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
    if (documentError) return failure("Download unavailable", 503);
    if (!document || document.status !== "active" || document.archived_at) return failure("Not found", 404);

    const { data: version, error } = await supabase.from("document_versions")
      .select("storage_path, original_filename").eq("id", versionId).eq("document_id", documentId)
      .eq("organization_id", organizationId).maybeSingle();
    if (error) return failure("Download unavailable", 503);
    if (!version) return failure("Not found", 404);

    // Storage independently rechecks RLS. A URL already issued remains valid until expiry.
    const { data, error: signingError } = await supabase.storage
      .from("pactora-private-documents")
      .createSignedUrl(version.storage_path, 60, { download: version.original_filename });
    if (signingError || !data?.signedUrl) return failure("Download unavailable", 403);
    return NextResponse.redirect(data.signedUrl, { headers });
  } catch {
    return failure("Download unavailable", 503);
  }
}
