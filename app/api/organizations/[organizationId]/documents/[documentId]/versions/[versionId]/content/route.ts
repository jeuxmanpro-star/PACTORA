import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idsSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  versionId: z.string().uuid(),
});
const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: privateHeaders });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ organizationId: string; documentId: string; versionId: string }> },
) {
  const parsed = idsSchema.safeParse(await params);
  if (!parsed.success) return failure("Document introuvable.", 404);
  const { organizationId, documentId, versionId } = parsed.data;

  try {
    const supabase = await createSupabaseServerClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return failure("Authentification requise.", 401);

    const [{ data: membership }, { data: document }] = await Promise.all([
      supabase.from("organization_memberships").select("status")
        .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
      supabase.from("documents").select("id,status,archived_at")
        .eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    ]);
    if (membership?.status !== "active") return failure("Accès refusé.", 403);
    if (!document || document.status !== "active" || document.archived_at) return failure("Document introuvable.", 404);

    const { data: version, error: versionError } = await supabase.from("document_versions")
      .select("storage_path,original_filename,mime_type,byte_size,checksum_sha256")
      .eq("id", versionId).eq("document_id", documentId).eq("organization_id", organizationId).maybeSingle();
    if (versionError) return failure("Téléchargement indisponible.", 503);
    if (!version) return failure("Version introuvable.", 404);
    if (version.mime_type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        !version.original_filename.toLowerCase().endsWith(".docx") ||
        Number(version.byte_size) > 25 * 1024 * 1024) {
      return failure("Cette version n’est pas un document Word modifiable.", 415);
    }

    const { data: file, error: downloadError } = await supabase.storage
      .from("pactora-private-documents").download(version.storage_path);
    if (downloadError || !file) return failure("Le fichier Word est indisponible.", 503);
    if (file.size !== Number(version.byte_size) || file.size > 25 * 1024 * 1024) {
      return failure("L’intégrité ou la taille du fichier est invalide.", 409);
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (version.checksum_sha256 && digest !== version.checksum_sha256) {
      return failure("L’empreinte de cette version ne correspond plus au fichier stocké.", 409);
    }

    return new Response(bytes, {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Length": String(file.size),
        "Content-Disposition": `inline; filename="${version.original_filename.replace(/[^A-Za-z0-9_.-]/g, "_")}"`,
      },
    });
  } catch {
    return failure("Téléchargement indisponible.", 503);
  }
}
