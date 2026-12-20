import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { importPactPackage, PACT_FORMAT_MIME, PactFormatError } from "@/lib/pact-format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const MARKETPLACE_BUCKET = "pactora-marketplace-pacts";
const DOCUMENT_BUCKET = "pactora-private-documents";

export async function POST(_request: Request, { params }: { params: Promise<{ organizationId: string; packageId: string }> }) {
  const { organizationId, packageId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(packageId)) {
    return NextResponse.json({ error: "Référence invalide." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("status,role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager", "member"].includes(membership.role)) {
    return NextResponse.json({ error: "Vous ne pouvez pas installer de ressource dans cette organisation." }, { status: 403 });
  }

  const { data: listing } = await supabase.from("marketplace_pact_packages")
    .select("id,title,version,storage_path,checksum_sha256,byte_size,status,pricing_model,price_amount_minor,price_currency")
    .eq("id", packageId).eq("status", "published").maybeSingle();
  if (!listing) return NextResponse.json({ error: "Cette ressource n’est plus disponible." }, { status: 404 });
  if (listing.pricing_model === "paid") {
    const { data: entitlement } = await supabase.from("marketplace_pact_entitlements")
      .select("id").eq("package_id", packageId).eq("buyer_organization_id", organizationId)
      .eq("status", "active").limit(1).maybeSingle();
    if (!entitlement) return NextResponse.json({ error: "Cette ressource est payante. Un droit d’achat actif est nécessaire avant l’installation." }, { status: 402 });
  }
  const { data: activeOffer } = await supabase.from("marketplace_pact_offers").select("sale_mode")
    .eq("package_id", packageId).eq("status", "active").maybeSingle();
  if (activeOffer?.sale_mode === "paid") return NextResponse.json(
    { error: "Cette ressource est payante. L’installation sera disponible après le raccordement sécurisé du paiement." },
    { status: 402 },
  );
  if (listing.pricing_model === "paid") {
    const { data: entitlement } = await supabase.from("marketplace_pact_entitlements")
      .select("id").eq("package_id", packageId).eq("buyer_organization_id", organizationId)
      .eq("status", "active").is("revoked_at", null).maybeSingle();
    if (!entitlement) {
      return NextResponse.json({
        error: "Cette ressource est payante. Son installation nécessite un achat confirmé et une licence active pour votre organisation.",
        paymentRequired: true,
        currency: listing.price_currency,
        amountMinor: Number(listing.price_amount_minor),
      }, { status: 402 });
    }
  }

  const { data: file, error: downloadError } = await supabase.storage.from(MARKETPLACE_BUCKET).download(listing.storage_path);
  if (downloadError || !file) return NextResponse.json({ error: "Téléchargement du paquet impossible." }, { status: 500 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== listing.byte_size || createHash("sha256").update(bytes).digest("hex") !== listing.checksum_sha256) {
    return NextResponse.json({ error: "L’empreinte du paquet ne correspond plus à la fiche publiée." }, { status: 422 });
  }

  let manifest;
  try { manifest = importPactPackage(bytes).manifest; }
  catch (error) {
    const message = error instanceof PactFormatError ? error.message : "Le paquet publié est devenu invalide.";
    return NextResponse.json({ error: message }, { status: 422 });
  }

  const title = `${listing.title} · ${manifest.document.title}`.slice(0, 200);
  const { data: document, error: documentError } = await supabase.from("documents").insert({
    organization_id: organizationId,
    title,
    document_type: "other",
    description: `Ressource marketplace .pact · version ${listing.version} · licence conservée dans la fiche marketplace.`,
    created_by: user.id,
  }).select("id").single();
  if (documentError || !document) return NextResponse.json({ error: "Impossible de créer le document dans le coffre." }, { status: 500 });

  const versionId = randomUUID();
  const storagePath = `${organizationId}/${document.id}/${versionId}/document.pact`;
  const { error: uploadError } = await supabase.storage.from(DOCUMENT_BUCKET).upload(
    storagePath, new Blob([bytes.buffer as ArrayBuffer], { type: PACT_FORMAT_MIME }),
    { contentType: PACT_FORMAT_MIME, upsert: false },
  );
  if (uploadError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id).eq("organization_id", organizationId);
    return NextResponse.json({ error: "Copie dans le coffre privé impossible ; le dossier incomplet a été archivé." }, { status: 500 });
  }

  const { data: install, error: trackingError } = await supabase.rpc("register_marketplace_pact_install", {
    p_organization_id: organizationId,
    p_package_id: packageId,
    p_document_id: document.id,
    p_document_version_id: versionId,
    p_storage_path: storagePath,
    p_original_filename: `${listing.title}.pact`.slice(0, 255),
    p_byte_size: bytes.byteLength,
    p_checksum_sha256: listing.checksum_sha256,
    p_installed_version: listing.version,
  }).single();

  if (trackingError || !install) {
    await supabase.storage.from(DOCUMENT_BUCKET).remove([storagePath]);
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id).eq("organization_id", organizationId);
    return NextResponse.json({ error: "L’enregistrement atomique de l’installation a échoué ; le dossier incomplet a été archivé." }, { status: 500 });
  }

  return NextResponse.json({ success: true, installId: install.id, documentId: document.id, title, installedVersion: listing.version, message: "Ressource .pact installée et suivie dans le coffre privé." }, {
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
