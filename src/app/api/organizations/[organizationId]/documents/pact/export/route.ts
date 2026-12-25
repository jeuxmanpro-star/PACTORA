import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createEmptyPactManifest, exportPactPackage, importPactPackage, PACT_FORMAT_MIME, PactFormatError } from "@/lib/pact-format";

export const runtime = "nodejs";
const BUCKET = "pactora-private-documents";
const KINDS = ["invoice", "receipt", "quote", "purchase_order", "delivery_note", "deposit_slip", "voucher", "coupon", "letter", "certificate", "report", "template", "custom"];

function attachmentName(value: string) {
  const normalized = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return `${normalized || "pactora-document"}.pact`;
}

export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return NextResponse.json({ error: "Organisation invalide." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager", "member"].includes(membership.role)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  let body: { title?: string; kind?: string; documentId?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }

  try {
    if (body.documentId) {
      if (!/^[0-9a-f-]{36}$/i.test(body.documentId)) return NextResponse.json({ error: "Document invalide." }, { status: 400 });
      const { data: document } = await supabase.from("documents").select("id,title")
        .eq("id", body.documentId).eq("organization_id", organizationId).is("archived_at", null).maybeSingle();
      if (!document) return NextResponse.json({ error: "Document introuvable dans cette organisation." }, { status: 404 });
      const { data: version } = await supabase.from("document_versions").select("storage_path,mime_type")
        .eq("document_id", document.id).eq("organization_id", organizationId)
        .eq("mime_type", PACT_FORMAT_MIME).order("version_number", { ascending: false }).limit(1).maybeSingle();
      if (!version) return NextResponse.json({ error: "Ce document ne possède pas de version native .pact exportable." }, { status: 415 });
      const { data: file, error } = await supabase.storage.from(BUCKET).download(version.storage_path);
      if (error || !file) return NextResponse.json({ error: "Lecture du paquet natif impossible." }, { status: 500 });
      const bytes = new Uint8Array(await file.arrayBuffer());
      importPactPackage(bytes);
      return new NextResponse(bytes as BodyInit, { status: 200, headers: {
        "Content-Type": PACT_FORMAT_MIME,
        "Content-Disposition": `attachment; filename="${attachmentName(document.title)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      } });
    }

    const title = String(body.title ?? "").trim();
    const kind = String(body.kind ?? "custom");
    if (!title || title.length > 240 || !KINDS.includes(kind)) {
      return NextResponse.json({ error: "Titre ou type de document invalide." }, { status: 400 });
    }
    const manifest = createEmptyPactManifest(title, kind);
    const bytes = exportPactPackage(manifest, new Map());
    return new NextResponse(bytes as BodyInit, { status: 200, headers: {
      "Content-Type": PACT_FORMAT_MIME,
      "Content-Disposition": `attachment; filename="${attachmentName(title)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    const message = error instanceof PactFormatError ? error.message : "Export .PACT impossible.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
