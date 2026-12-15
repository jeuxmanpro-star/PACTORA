"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { PdfFinalizationError, renderFinalSignedPdf } from "@/lib/signature-pdf-renderer";
import type { PdfPageGeometry, PdfPageRotation, SignaturePlacement } from "@/lib/signature-placement";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface FinalizeSignaturePdfState {
  error?: string;
  success?: string;
  finalizationId?: string;
}

const inputSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  requestId: z.string().uuid(),
});

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function pageRotation(angle: number): PdfPageRotation {
  const normalized = ((angle % 360) + 360) % 360;
  if (normalized !== 0 && normalized !== 90 && normalized !== 180 && normalized !== 270) {
    throw new Error("Le PDF contient une rotation de page non prise en charge.");
  }
  return normalized;
}

async function markFinalizationFailed(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  finalizationId: string,
  failureCode: string,
) {
  await supabase.rpc("fail_signature_pdf_finalization", {
    target_finalization_id: finalizationId,
    target_failure_code: failureCode,
  });
}

export async function finalizeSignaturePdfAction(
  _previous: FinalizeSignaturePdfState,
  formData: FormData,
): Promise<FinalizeSignaturePdfState> {
  const parsed = inputSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    requestId: formData.get("requestId"),
  });
  if (!parsed.success) return { error: "Paramètres de finalisation invalides." };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Service d'authentification indisponible." };
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les gestionnaires actifs peuvent finaliser un PDF signé." };
  }

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { error: "Le service sécurisé de stockage n'est pas configuré." };
  }

  const [{ data: request }, { data: document }, { data: signers, error: signerError }, { data: placements, error: placementError }, { data: events, error: eventError }] = await Promise.all([
    admin.from("signature_requests")
      .select("id,organization_id,document_id,document_version_id,document_sha256,status,completed_at")
      .eq("id", parsed.data.requestId)
      .eq("organization_id", parsed.data.organizationId)
      .eq("document_id", parsed.data.documentId)
      .maybeSingle(),
    admin.from("documents")
      .select("id,title,status")
      .eq("id", parsed.data.documentId)
      .eq("organization_id", parsed.data.organizationId)
      .maybeSingle(),
    admin.from("signature_signers")
      .select("id,display_name,status,consented_at,consent_version,signed_at,typed_signature_name")
      .eq("signature_request_id", parsed.data.requestId)
      .eq("organization_id", parsed.data.organizationId)
      .order("signing_order", { ascending: true }),
    admin.from("signature_placements")
      .select("id,signer_id,asset_id,placement_kind,page_number,x,y,width,height,rotation_degrees,required")
      .eq("signature_request_id", parsed.data.requestId)
      .eq("organization_id", parsed.data.organizationId)
      .order("page_number", { ascending: true }),
    admin.from("signature_events")
      .select("id,signer_id,event_type,actor_user_id,metadata,created_at")
      .eq("signature_request_id", parsed.data.requestId)
      .eq("organization_id", parsed.data.organizationId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);

  if (!request || !document || document.status !== "active") {
    return { error: "La demande ou le document associé est introuvable." };
  }
  if (request.status !== "completed" || !request.completed_at) {
    return { error: "Tous les signataires doivent avoir terminé avant la finalisation." };
  }
  if (signerError || placementError || eventError || !signers || !placements || !events) {
    return { error: "Impossible de charger le dossier de signature complet." };
  }

  const { data: version, error: versionError } = await admin.from("document_versions")
    .select("id,storage_path,mime_type,checksum_sha256,original_filename,byte_size")
    .eq("id", request.document_version_id)
    .eq("document_id", request.document_id)
    .eq("organization_id", request.organization_id)
    .maybeSingle();
  if (versionError || !version || version.mime_type !== "application/pdf"
    || version.checksum_sha256 !== request.document_sha256) {
    return { error: "La version PDF source n'est pas disponible ou son empreinte ne correspond plus." };
  }

  const { data: sourceBlob, error: sourceError } = await admin.storage
    .from("pactora-private-documents")
    .download(version.storage_path);
  if (sourceError || !sourceBlob) return { error: "Impossible de télécharger la version source du coffre privé." };
  const sourcePdf = new Uint8Array(await sourceBlob.arrayBuffer());
  if (sha256(sourcePdf) !== request.document_sha256) {
    return { error: "Le contenu du PDF source ne correspond plus à l'empreinte approuvée." };
  }

  let sourceDocument: PDFDocument;
  try {
    sourceDocument = await PDFDocument.load(sourcePdf, { updateMetadata: false });
  } catch {
    return { error: "Le fichier source n'est pas un PDF lisible." };
  }
  const pdfPages = sourceDocument.getPages();
  if (pdfPages.length < 1 || pdfPages.length > 1000) {
    return { error: "Le nombre de pages du PDF dépasse les limites de finalisation." };
  }

  let pages: PdfPageGeometry[];
  try {
    pages = pdfPages.map((page, index) => {
      const size = page.getSize();
      return {
        pageNumber: index + 1,
        width: size.width,
        height: size.height,
        rotation: pageRotation(page.getRotation().angle),
      };
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Géométrie PDF invalide." };
  }

  const normalizedPlacements: SignaturePlacement[] = placements.map((placement) => ({
    id: placement.id,
    signerId: placement.signer_id,
    assetId: placement.asset_id,
    kind: placement.placement_kind,
    pageNumber: placement.page_number,
    rect: {
      x: Number(placement.x),
      y: Number(placement.y),
      width: Number(placement.width),
      height: Number(placement.height),
    },
    rotationDegrees: placement.rotation_degrees,
    required: placement.required,
  }));

  const assetIds = [...new Set(normalizedPlacements.map((placement) => placement.assetId))];
  if (assetIds.length === 0) return { error: "Aucun placement de signature n'est enregistré." };

  const { data: assetRows, error: assetLookupError } = await admin.from("signature_assets")
    .select("id,storage_path,checksum_sha256,status,asset_type")
    .eq("organization_id", parsed.data.organizationId)
    .in("id", assetIds);
  if (assetLookupError || !assetRows || assetRows.length !== assetIds.length) {
    return { error: "Un ou plusieurs actifs de signature sont introuvables." };
  }

  const assets = [];
  for (const asset of [...assetRows].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!["ready", "archived"].includes(asset.status)) {
      return { error: "Un actif utilisé dans le document n'est plus disponible." };
    }
    const { data: assetBlob, error: assetError } = await admin.storage
      .from("pactora-signature-assets")
      .download(asset.storage_path);
    if (assetError || !assetBlob) {
      return { error: "Impossible de récupérer un actif de signature du stockage privé." };
    }
    assets.push({
      assetId: asset.id,
      bytes: new Uint8Array(await assetBlob.arrayBuffer()),
      sha256: asset.checksum_sha256,
    });
  }

  let rendered;
  try {
    rendered = await renderFinalSignedPdf({
      sourcePdf,
      expectedSourceSha256: request.document_sha256,
      requestId: request.id,
      documentTitle: document.title,
      placements: normalizedPlacements,
      pages,
      signers: signers.map((signer) => ({
        signerId: signer.id,
        status: signer.status,
        displayName: signer.display_name,
        consentedAt: signer.consented_at,
        consentVersion: signer.consent_version,
        signedAt: signer.signed_at,
        typedSignatureName: signer.typed_signature_name,
      })),
      assets,
      auditEvents: events.map((event) => ({
        id: event.id,
        signer_id: event.signer_id,
        type: event.event_type,
        actor_user_id: event.actor_user_id,
        occurred_at: event.created_at,
        metadata: event.metadata,
      })),
    });
  } catch (error) {
    return {
      error: error instanceof PdfFinalizationError
        ? error.message
        : "Le moteur de génération n'a pas pu finaliser ce document.",
    };
  }

  if (rendered.pdfBytes.byteLength > 52428800) {
    return { error: "Le PDF final dépasse la limite de stockage de 50 Mio." };
  }

  const { data: reservationData, error: reservationError } = await supabase.rpc(
    "reserve_signature_pdf_finalization",
    {
      target_request_id: request.id,
      expected_source_sha256: request.document_sha256,
    },
  );
  const reservation = Array.isArray(reservationData) ? reservationData[0] : reservationData;
  if (reservationError || !reservation?.finalization_id || !reservation?.storage_path) {
    return { error: "La réservation du PDF final a échoué. Le document est peut-être déjà finalisé." };
  }

  const expectedStoragePath = `${request.organization_id}/${request.document_id}/${request.id}/${reservation.finalization_id}.pdf`;
  if (reservation.storage_path !== expectedStoragePath) {
    await markFinalizationFailed(supabase, reservation.finalization_id, "invalid_storage_path");
    return { error: "Le chemin de stockage retourné par le serveur est incohérent." };
  }

  const { data: failedAttempts } = await admin.from("signature_pdf_finalizations")
    .select("storage_path")
    .eq("signature_request_id", request.id)
    .eq("organization_id", request.organization_id)
    .eq("status", "failed");
  if (failedAttempts?.length) {
    await admin.storage.from("pactora-finalized-signatures")
      .remove(failedAttempts.map((attempt) => attempt.storage_path));
  }

  const { error: uploadError } = await admin.storage
    .from("pactora-finalized-signatures")
    .upload(reservation.storage_path, rendered.pdfBytes, {
      contentType: "application/pdf",
      upsert: false,
    });
  if (uploadError) {
    await markFinalizationFailed(supabase, reservation.finalization_id, "storage_upload_failed");
    return { error: "Le PDF a été généré mais son enregistrement privé a échoué. Réessayez." };
  }

  const { error: completionError } = await supabase.rpc("complete_signature_pdf_finalization", {
    target_finalization_id: reservation.finalization_id,
    target_final_pdf_sha256: rendered.finalPdfSha256,
    target_evidence_sha256: rendered.evidenceSha256,
    target_byte_size: rendered.pdfBytes.byteLength,
    target_page_count: rendered.pageCount,
    target_placed_graphic_count: rendered.placedGraphicCount,
  });

  if (completionError) {
    await admin.storage.from("pactora-finalized-signatures").remove([reservation.storage_path]);
    await markFinalizationFailed(supabase, reservation.finalization_id, "record_completion_failed");
    return { error: "Le PDF a été téléversé mais sa preuve de finalisation n'a pas pu être enregistrée." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}/signatures/${parsed.data.requestId}`);
  return {
    success: "PDF finalisé, dossier de preuve intégré et empreinte enregistrée.",
    finalizationId: reservation.finalization_id,
  };
}
