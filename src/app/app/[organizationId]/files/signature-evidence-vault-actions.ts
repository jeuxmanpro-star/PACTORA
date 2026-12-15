"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface EvidenceVaultState { error?: string; success?: string; vaultId?: string; }

const schema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  requestId: z.string().uuid(),
  finalizationId: z.string().uuid(),
});

export async function createSignatureEvidenceVaultAction(
  _previous: EvidenceVaultState,
  formData: FormData,
): Promise<EvidenceVaultState> {
  const parsed = schema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    requestId: formData.get("requestId"),
    finalizationId: formData.get("finalizationId"),
  });
  if (!parsed.success) return { error: "Paramètres du coffre de preuve invalides." };

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Service d’authentification indisponible." }; }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Accès gestionnaire requis pour constituer le coffre de preuve." };
  }

  let admin;
  try { admin = createSupabaseAdminClient(); }
  catch { return { error: "Le service sécurisé de données n’est pas configuré." }; }

  const [
    { data: finalization },
    { data: request },
    { data: signers, error: signerError },
    { data: events, error: eventError },
    { data: placements, error: placementError },
    { data: document },
    { data: auditEvents, error: auditError },
  ] = await Promise.all([
    admin.from("signature_pdf_finalizations")
      .select("id,organization_id,signature_request_id,document_id,document_version_id,source_document_sha256,final_pdf_sha256,evidence_sha256,byte_size,page_count,placed_graphic_count,status,created_at,ready_at")
      .eq("id", parsed.data.finalizationId).eq("organization_id", parsed.data.organizationId)
      .eq("document_id", parsed.data.documentId).eq("signature_request_id", parsed.data.requestId)
      .eq("status", "ready").maybeSingle(),
    admin.from("signature_requests")
      .select("id,organization_id,document_id,document_version_id,document_sha256,status,completed_at,created_at,expires_at")
      .eq("id", parsed.data.requestId).eq("organization_id", parsed.data.organizationId)
      .eq("document_id", parsed.data.documentId).maybeSingle(),
    admin.from("signature_signers")
      .select("id,display_name,status,signing_order,consented_at,consent_version,signed_at,typed_signature_name,invitation_expires_at")
      .eq("signature_request_id", parsed.data.requestId).eq("organization_id", parsed.data.organizationId)
      .order("signing_order", { ascending: true }),
    admin.from("signature_events")
      .select("id,signer_id,event_type,actor_user_id,metadata,created_at")
      .eq("signature_request_id", parsed.data.requestId).eq("organization_id", parsed.data.organizationId)
      .order("created_at", { ascending: true }).order("id", { ascending: true }),
    admin.from("signature_placements")
      .select("id,signer_id,placement_kind,page_number,x,y,width,height,rotation_degrees,required")
      .eq("signature_request_id", parsed.data.requestId).eq("organization_id", parsed.data.organizationId)
      .order("page_number", { ascending: true }),
    admin.from("documents").select("id,title")
      .eq("id", parsed.data.documentId).eq("organization_id", parsed.data.organizationId).maybeSingle(),
    admin.from("audit_logs")
      .select("id,actor_user_id,action,entity_type,entity_id,metadata,created_at")
      .eq("organization_id", parsed.data.organizationId)
      .in("entity_id", [parsed.data.requestId, parsed.data.finalizationId])
      .order("created_at", { ascending: true }).order("id", { ascending: true }),
  ]);

  if (!finalization || !request || request.status !== "completed" || !request.completed_at || !document) {
    return { error: "La finalisation ou la demande terminée est introuvable." };
  }
  if (signerError || eventError || placementError || auditError || !signers || !events || !placements || !auditEvents || signers.length < 1 || signers.length > 10) {
    return { error: "Le dossier chronologique ou les preuves des signataires sont incomplets." };
  }
  if (signers.some((s) => s.status !== "signed" || !s.consented_at || !s.consent_version || !s.signed_at || !s.typed_signature_name)) {
    return { error: "Chaque signataire doit posséder une preuve complète de consentement et de signature." };
  }

  const timeline = [
    ...events.map((event) => ({
      eventId: event.id,
      source: "signature_event",
      type: event.event_type,
      occurredAt: event.created_at,
      signerId: event.signer_id,
      actorUserId: event.actor_user_id,
      metadata: event.metadata,
    })),
    ...auditEvents.map((event) => ({
      eventId: event.id,
      source: "audit_log",
      type: event.action,
      occurredAt: event.created_at,
      entityType: event.entity_type,
      entityId: event.entity_id,
      actorUserId: event.actor_user_id,
      metadata: event.metadata,
    })),
  ].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.eventId.localeCompare(b.eventId));

  const payload = {
    schema: "pactora.signature-evidence-vault",
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    organizationId: parsed.data.organizationId,
    requestId: request.id,
    document: { id: document.id, title: document.title },
    request: {
      id: request.id, status: request.status, createdAt: request.created_at,
      completedAt: request.completed_at, expiresAt: request.expires_at,
      sourceDocumentSha256: request.document_sha256,
      documentVersionId: request.document_version_id,
    },
    finalization: {
      id: finalization.id, status: finalization.status, createdAt: finalization.created_at,
      finalizedAt: finalization.ready_at, sourceDocumentSha256: finalization.source_document_sha256,
      finalPdfSha256: finalization.final_pdf_sha256, evidenceSha256: finalization.evidence_sha256,
      byteSize: finalization.byte_size, pageCount: finalization.page_count,
      placedGraphicCount: finalization.placed_graphic_count,
    },
    finalizationId: finalization.id,
    finalPdfSha256: finalization.final_pdf_sha256,
    sourceDocumentSha256: finalization.source_document_sha256,
    evidenceSha256: finalization.evidence_sha256,
    signers: signers.map((signer) => ({
      signerId: signer.id, displayName: signer.display_name, signingOrder: signer.signing_order,
      status: signer.status, consentedAt: signer.consented_at, consentVersion: signer.consent_version,
      signedAt: signer.signed_at, typedSignatureName: signer.typed_signature_name,
      invitationExpiresAt: signer.invitation_expires_at,
    })),
    placements: placements.map((placement) => ({
      id: placement.id, signerId: placement.signer_id, kind: placement.placement_kind,
      page: placement.page_number, x: placement.x, y: placement.y,
      width: placement.width, height: placement.height,
      rotationDegrees: placement.rotation_degrees, required: placement.required,
    })),
    timeline,
    integrity: {
      algorithm: "SHA-256",
      finalPdfSha256: finalization.final_pdf_sha256,
      sourceDocumentSha256: finalization.source_document_sha256,
      embeddedEvidenceSha256: finalization.evidence_sha256,
      snapshotDigestScope: "Exact UTF-8 bytes of canonicalJson; independently reproducible from the JSON export.",
      note: "This dossier records Pactora application evidence and integrity digests. It is not an identity certificate, qualified electronic signature, or qualified external timestamp.",
    },
  };

  const { data: created, error } = await supabase.rpc("create_signature_evidence_vault", {
    target_finalization_id: finalization.id,
    target_snapshot_payload: payload,
    target_snapshot_canonical_json: JSON.stringify(payload),
    target_event_count: timeline.length,
    target_signer_count: signers.length,
  });
  const vault = Array.isArray(created) ? created[0] : created;
  if (error || !vault?.vault_id) {
    return { error: "Le coffre immuable n’a pas pu être créé. Vérifiez que la migration Evidence Vault est disponible." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}/signatures/${parsed.data.requestId}`);
  return {
    success: "Dossier de preuve scellé. Son instantané et son empreinte sont désormais immuables.",
    vaultId: vault.vault_id,
  };
}
