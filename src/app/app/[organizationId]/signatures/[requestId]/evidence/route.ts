import { createHash } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { serializeEvidenceDossier, type EvidenceEventType, type EvidenceSignerStatus } from "@/lib/signature-evidence-dossier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const eventTypes: Record<string, EvidenceEventType> = {
  "signature_request.created": "request_created",
  "signature_signer.added": "invited",
  "signature_invitation.viewed": "viewed",
  "signature_consent.accepted": "consent_accepted",
  "signature_signer.signed": "signed",
  "signature_signer.declined": "declined",
  "signature_request.completed": "request_completed",
  "signature_request.declined": "request_declined",
};

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ organizationId: string; requestId: string }> },
) {
  const { organizationId, requestId } = await params;
  if (!uuidPattern.test(organizationId) || !uuidPattern.test(requestId)) {
    return jsonError("Identifiant de demande invalide.", 404);
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return jsonError("Authentification requise.", 401);
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return jsonError("Authentification requise.", 401);

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    return jsonError("Seuls les propriétaires et administrateurs peuvent exporter le dossier de preuve.", 403);
  }

  const { data: signatureRequest, error: requestError } = await supabase
    .from("signature_requests")
    .select("id,organization_id,document_id,document_version_id,document_sha256,status,created_at,expires_at,completed_at")
    .eq("id", requestId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (requestError || !signatureRequest) return jsonError("Demande de signature introuvable.", 404);

  const [{ data: version, error: versionError }, { data: document, error: documentError }, { data: signers, error: signersError }, { data: events, error: eventsError }] = await Promise.all([
    supabase.from("document_versions")
      .select("id,document_id,organization_id,storage_path,original_filename,mime_type,byte_size,checksum_sha256")
      .eq("id", signatureRequest.document_version_id)
      .eq("document_id", signatureRequest.document_id)
      .eq("organization_id", organizationId)
      .maybeSingle(),
    supabase.from("documents")
      .select("id,title")
      .eq("id", signatureRequest.document_id)
      .eq("organization_id", organizationId)
      .maybeSingle(),
    supabase.from("signature_signers")
      .select("id,display_name,email,status,signing_order,signed_at,consented_at,consent_version,typed_signature_name,declined_at")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .order("signing_order", { ascending: true }),
    supabase.from("signature_events")
      .select("id,signer_id,event_type,metadata,created_at")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);

  if (versionError || documentError || signersError || eventsError || !version || !document || !signers || !events) {
    return jsonError("Les éléments du dossier de preuve ne peuvent pas être chargés.", 409);
  }
  if (!/^[a-f0-9]{64}$/.test(signatureRequest.document_sha256)
    || version.checksum_sha256 !== signatureRequest.document_sha256) {
    return jsonError("L'empreinte de la version enregistrée est incohérente.", 409);
  }

  const { data: originalFile, error: downloadError } = await supabase.storage
    .from("pactora-private-documents")
    .download(version.storage_path);
  if (downloadError || !originalFile) return jsonError("Le document source n'est plus accessible.", 404);

  const originalBytes = new Uint8Array(await originalFile.arrayBuffer());
  if (originalBytes.byteLength !== Number(version.byte_size)) {
    return jsonError("La taille du document source ne correspond plus aux métadonnées de la version.", 409);
  }
  const actualDigest = createHash("sha256").update(originalBytes).digest("hex");
  if (actualDigest !== signatureRequest.document_sha256) {
    return jsonError("L'intégrité du document source ne correspond plus à l'empreinte enregistrée.", 409);
  }

  const unknownEvent = events.find((event) => !eventTypes[event.event_type]);
  if (unknownEvent) return jsonError("Le dossier contient un événement non pris en charge ; export interrompu pour éviter une preuve incomplète.", 409);

  let dossier: string;
  try {
    dossier = serializeEvidenceDossier({
      documentVersionId: version.id,
      documentName: version.original_filename || document.title,
      documentSha256: actualDigest,
      documentByteSize: originalBytes.byteLength,
      documentMimeType: version.mime_type,
      createdAt: new Date(signatureRequest.created_at).toISOString(),
      generatedAt: new Date().toISOString(),
      requestId: signatureRequest.id,
      requestStatus: signatureRequest.status as "pending" | "partially_signed" | "completed" | "declined" | "cancelled" | "expired",
      requestExpiresAt: signatureRequest.expires_at ? new Date(signatureRequest.expires_at).toISOString() : null,
      requestCompletedAt: signatureRequest.completed_at ? new Date(signatureRequest.completed_at).toISOString() : null,
      signers: signers.map((signer) => ({
        signerId: signer.id,
        displayName: signer.display_name,
        email: signer.email,
        status: signer.status as EvidenceSignerStatus,
        signingOrder: signer.signing_order,
        signedAt: signer.signed_at ? new Date(signer.signed_at).toISOString() : null,
        consentedAt: signer.consented_at ? new Date(signer.consented_at).toISOString() : null,
        consentVersion: signer.consent_version,
        typedSignatureName: signer.typed_signature_name,
        declinedAt: signer.declined_at ? new Date(signer.declined_at).toISOString() : null,
      })),
      events: events.map((event) => ({
        eventId: event.id,
        signerId: event.signer_id,
        type: eventTypes[event.event_type],
        occurredAt: new Date(event.created_at).toISOString(),
        documentSha256: actualDigest,
        metadata: event.metadata && typeof event.metadata === "object"
          ? event.metadata as Record<string, unknown>
          : {},
      })),
    });
  } catch {
    return jsonError("Les événements enregistrés ne forment pas un dossier de preuve cohérent.", 409);
  }

  const safeRequestId = signatureRequest.id.replace(/[^a-f0-9-]/gi, "");
  return new Response(dossier, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="pactora-sign-evidence-${safeRequestId}.json"`,
      "Cache-Control": "private, no-store, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "X-Pactora-Document-SHA256": actualDigest,
    },
  });
}
