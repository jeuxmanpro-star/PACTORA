import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { importPactPackage, PACT_FORMAT_MIME, PactFormatError } from "@/lib/pact-format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const MARKETPLACE_BUCKET = "pactora-marketplace-pacts";
const DOCUMENT_BUCKET = "pactora-private-documents";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function POST(_request: Request, { params }: { params: Promise<{ organizationId: string; packageId: string; installId: string }> }) {
  const { organizationId, packageId, installId } = await params;
  if (![organizationId, packageId, installId].every(value => /^[0-9a-f-]{36}$/i.test(value))) {
    return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers });
  }
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401, headers });
  const { data: membership } = await supabase.from("organization_memberships").select("status,role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager", "member"].includes(membership.role)) {
    return NextResponse.json({ error: "Accès refusé à ce coffre." }, { status: 403, headers });
  }

  const { data: install } = await supabase.from("organization_marketplace_pact_installs")
    .select("id,document_id,installed_version,installed_checksum_sha256,installed_by")
    .eq("id", installId).eq("organization_id", organizationId).eq("package_id", packageId).maybeSingle();
  if (!install) return NextResponse.json({ error: "Installation introuvable." }, { status: 404, headers });
  const { data: document } = await supabase.from("documents").select("status,archived_at")
    .eq("id", install.document_id).eq("organization_id", organizationId).maybeSingle();
  if (!document || document.status !== "active" || document.archived_at) {
    return NextResponse.json({ error: "Le document installé n’est plus actif." }, { status: 409, headers });
  }
  const { data: listing } = await supabase.from("marketplace_pact_packages")
    .select("id,version,status").eq("id", packageId).eq("status", "published").maybeSingle();
  if (!listing) return NextResponse.json({ error: "Cette ressource n’est plus publiée." }, { status: 404, headers });
  const { data: activeOffer } = await supabase.from("marketplace_pact_offers").select("sale_mode")
    .eq("package_id", packageId).eq("status", "active").maybeSingle();
  if (activeOffer?.sale_mode === "paid") return NextResponse.json(
    { error: "Cette ressource est payante. L’installation sera disponible après le raccordement sécurisé du paiement." },
    { status: 402, headers },
  );
  if (listing.version === install.installed_version) {
    return NextResponse.json({ success: true, upToDate: true, version: listing.version, message: "Cette ressource est déjà à jour." }, { headers });
  }
  const { data: release } = await supabase.from("marketplace_pact_package_versions")
    .select("version,storage_path,checksum_sha256,byte_size")
    .eq("package_id", packageId).eq("version", listing.version).maybeSingle();
  if (!release) return NextResponse.json({ error: "La version publiée est introuvable dans l’historique." }, { status: 409, headers });

  const { data: file, error: downloadError } = await supabase.storage.from(MARKETPLACE_BUCKET).download(release.storage_path);
  if (downloadError || !file) return NextResponse.json({ error: "Téléchargement de la mise à jour impossible." }, { status: 502, headers });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== release.byte_size || createHash("sha256").update(bytes).digest("hex") !== release.checksum_sha256) {
    return NextResponse.json({ error: "La vérification d’intégrité de la mise à jour a échoué." }, { status: 422, headers });
  }
  let manifest;
  try { manifest = importPactPackage(bytes).manifest; }
  catch (error) {
    return NextResponse.json({ error: error instanceof PactFormatError ? error.message : "Le paquet .pact est invalide." }, { status: 422, headers });
  }

  const { data: latest } = await supabase.from("document_versions").select("id,version_number,checksum_sha256")
    .eq("document_id", install.document_id).eq("organization_id", organizationId)
    .order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!latest || latest.checksum_sha256 !== install.installed_checksum_sha256) {
    return NextResponse.json({
      error: "Des modifications locales ont été détectées dans ce document. Pour protéger ton travail, la mise à jour automatique est suspendue. Conserve tes modifications puis installe la nouvelle ressource dans un document séparé ou fusionne-la manuellement.",
      localChangesDetected: true,
    }, { status: 409, headers });
  }
  const nextNumber = latest.version_number + 1;
  const versionId = randomUUID();
  const storagePath = `${organizationId}/${install.document_id}/${versionId}/document.pact`;
  const { error: uploadError } = await supabase.storage.from(DOCUMENT_BUCKET).upload(
    storagePath, new Blob([bytes.buffer as ArrayBuffer], { type: PACT_FORMAT_MIME }),
    { contentType: PACT_FORMAT_MIME, upsert: false },
  );
  if (uploadError) return NextResponse.json({ error: "Copie de la mise à jour dans le coffre impossible." }, { status: 500, headers });

  const { error: versionError } = await supabase.from("document_versions").insert({
    id: versionId, document_id: install.document_id, organization_id: organizationId,
    version_number: nextNumber, storage_path: storagePath,
    original_filename: `marketplace-${packageId}-v${release.version}.pact`,
    mime_type: PACT_FORMAT_MIME, byte_size: bytes.byteLength,
    checksum_sha256: release.checksum_sha256, created_by: user.id,
  });
  if (versionError) {
    await supabase.storage.from(DOCUMENT_BUCKET).remove([storagePath]);
    return NextResponse.json({ error: "La nouvelle version n’a pas pu être ajoutée à l’historique du document." }, { status: 500, headers });
  }

  const { error: trackingError } = await supabase.rpc("advance_marketplace_pact_install", {
    p_install_id: installId, p_version: release.version,
    p_checksum_sha256: release.checksum_sha256, p_document_version_id: versionId,
  });
  if (trackingError) {
    return NextResponse.json({ success: true, version: release.version, warning: "Le fichier a été ajouté comme nouvelle version, mais le suivi de mise à jour doit être actualisé." }, { headers });
  }
  return NextResponse.json({
    success: true, version: release.version, documentId: install.document_id,
    documentTitle: manifest.document.title,
    message: "Mise à jour ajoutée comme nouvelle version. Les versions précédentes restent dans l’historique du document.",
  }, { headers });
}
