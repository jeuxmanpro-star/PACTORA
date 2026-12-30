import { NextResponse } from "next/server";
import { importPactPackage } from "@/lib/pact-package";
import { exportPactPackageToDocx } from "@/lib/pact-docx-export";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const BUCKET = "pactora-private-documents";
type Context = { params: Promise<{ organizationId: string; documentId: string }> };

function safeFilename(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90) || "document";
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId, documentId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });

  const { data: document } = await supabase.from("documents").select("id,title")
    .eq("id", documentId).eq("organization_id", organizationId)
    .is("archived_at", null).maybeSingle();
  if (!document) return NextResponse.json({ error: "Document introuvable." }, { status: 404 });

  const { data: version } = await supabase.from("document_versions")
    .select("storage_path,mime_type").eq("document_id", documentId)
    .eq("organization_id", organizationId)
    .eq("mime_type", "application/vnd.pactora.document")
    .order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!version) return NextResponse.json({ error: "Aucun document natif .pact disponible." }, { status: 415 });

  const { data: blob, error } = await supabase.storage.from(BUCKET).download(version.storage_path);
  if (error || !blob) return NextResponse.json({ error: "Lecture du document impossible." }, { status: 500 });

  try {
    const parsed = importPactPackage(new Uint8Array(await blob.arrayBuffer()));
    const bytes = await exportPactPackageToDocx(parsed);
    const output = new Uint8Array(bytes.byteLength);
    output.set(bytes);
    return new Response(new Blob([output.buffer as ArrayBuffer]), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${safeFilename(document.title)}.docx"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (cause) {
    return NextResponse.json({
      error: cause instanceof Error ? cause.message : "Conversion DOCX impossible.",
    }, { status: 422 });
  }
}
