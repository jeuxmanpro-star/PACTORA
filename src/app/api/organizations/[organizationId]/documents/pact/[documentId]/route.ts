import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { exportPactPackage, importPactPackage, type PactManifest } from "@/lib/pact-package";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const BUCKET = "pactora-private-documents";
type Context = { params: Promise<{ organizationId: string; documentId: string }> };

async function authorized(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { error: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { supabase, user: auth.user, role: membership.role };
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId, documentId } = await params;
  const access = await authorized(organizationId);
  if ("error" in access) return access.error;
  const { supabase } = access;
  const { data: document } = await supabase.from("documents").select("id,title,document_type")
    .eq("id", documentId).eq("organization_id", organizationId).is("archived_at", null).maybeSingle();
  if (!document) return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
  const { data: version } = await supabase.from("document_versions")
    .select("id,version_number,storage_path,mime_type").eq("document_id", documentId)
    .eq("organization_id", organizationId).eq("mime_type", "application/vnd.pactora.document")
    .order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!version || version.mime_type !== "application/vnd.pactora.document") {
    return NextResponse.json({ error: "Aucun fichier natif .pact n’est disponible." }, { status: 415 });
  }
  const { data: blob, error } = await supabase.storage.from(BUCKET).download(version.storage_path);
  if (error || !blob) return NextResponse.json({ error: "Lecture du fichier impossible." }, { status: 500 });
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parsed = importPactPackage(bytes);
    const assets = Object.fromEntries([...parsed.assets.entries()].map(([path, data]) => [path, Buffer.from(data).toString("base64")]));
    return NextResponse.json({
      document: { id: document.id, title: document.title },
      version: version.version_number,
      manifest: parsed.manifest,
      assets,
    }, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "Le paquet stocké ne passe plus la validation d’intégrité." }, { status: 422 });
  }
}

export async function PUT(request: Request, { params }: Context) {
  const { organizationId, documentId } = await params;
  const access = await authorized(organizationId);
  if ("error" in access) return access.error;
  const { supabase, user, role } = access;
  if (role === "viewer") return NextResponse.json({ error: "Votre rôle autorise la consultation, pas la modification." }, { status: 403 });
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > 140 * 1024 * 1024) return NextResponse.json({ error: "Contenu trop volumineux." }, { status: 413 });
  const { data: document } = await supabase.from("documents").select("id,title,status,created_by")
    .eq("id", documentId).eq("organization_id", organizationId).maybeSingle();
  if (!document || document.status !== "active") return NextResponse.json({ error: "Document introuvable ou archivé." }, { status: 404 });
  const { data: latestExistingVersion } = await supabase.from("document_versions")
    .select("mime_type,version_number")
    .eq("document_id", documentId)
    .eq("organization_id", organizationId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestExistingVersion?.mime_type !== "application/vnd.pactora.document") {
    return NextResponse.json({ error: "Seuls les documents natifs .pact peuvent être modifiés dans le Studio." }, { status: 415 });
  }
  let body: { manifest?: PactManifest; assets?: Record<string, string> };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  if (!body.manifest || !body.assets || typeof body.assets !== "object" || Array.isArray(body.assets)) {
    return NextResponse.json({ error: "Contenu .pact incomplet." }, { status: 400 });
  }
  try {
    const assets = new Map<string, Uint8Array>();
    for (const [path, encoded] of Object.entries(body.assets)) {
      if (typeof encoded !== "string" || encoded.length > 14 * 1024 * 1024 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
        throw new Error("Encodage de ressource invalide.");
      }
      assets.set(path, new Uint8Array(Buffer.from(encoded, "base64")));
    }
    const packed = exportPactPackage(body.manifest, assets);
    const { data: latest } = await supabase.from("document_versions").select("version_number")
      .eq("document_id", documentId).eq("organization_id", organizationId)
      .order("version_number", { ascending: false }).limit(1).maybeSingle();
    const versionId = randomUUID();
    const versionNumber = (latest?.version_number ?? 0) + 1;
    const storagePath = `${organizationId}/${documentId}/${versionId}/document.pact`;
    const checksum = createHash("sha256").update(packed).digest("hex");
    const { error: uploadError } = await supabase.storage.from(BUCKET)
      .upload(storagePath, new Blob([packed.buffer as ArrayBuffer], { type: "application/vnd.pactora.document" }), {
        contentType: "application/vnd.pactora.document", upsert: false,
      });
    if (uploadError) return NextResponse.json({ error: "Impossible de stocker cette nouvelle version." }, { status: 500 });
    const { error: insertError } = await supabase.from("document_versions").insert({
      id: versionId, document_id: documentId, organization_id: organizationId,
      version_number: versionNumber, storage_path: storagePath, original_filename: `${document.title}.pact`,
      mime_type: "application/vnd.pactora.document", byte_size: packed.byteLength,
      checksum_sha256: checksum, created_by: user.id,
    });
    if (insertError) return NextResponse.json({ error: "La version a été téléversée mais son indexation a échoué." }, { status: 500 });
    if (document.created_by === user.id || ["owner", "admin", "manager"].includes(role)) {
      await supabase.from("documents").update({ title: body.manifest.document.title.slice(0, 200) })
        .eq("id", documentId).eq("organization_id", organizationId);
    }
    return NextResponse.json({ success: true, version: versionNumber, checksum }, {
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Paquet .pact invalide." }, { status: 422 });
  }
}
