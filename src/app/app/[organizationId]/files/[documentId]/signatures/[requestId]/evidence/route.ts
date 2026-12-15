import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ organizationId: string; documentId: string; requestId: string }> },
) {
  const { organizationId, documentId, requestId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 });
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { data: request, error: requestError } = await supabase.from("signature_requests")
    .select("id,organization_id,document_id,document_version_id,document_sha256,status,created_by,created_at,expires_at,completed_at")
    .eq("id", requestId)
    .eq("organization_id", organizationId)
    .eq("document_id", documentId)
    .maybeSingle();
  if (requestError || !request) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [{ data: document }, { data: version }, { data: signers, error: signerError }, { data: events, error: eventError }] = await Promise.all([
    supabase.from("documents").select("id,title,document_type").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id,version_number,original_filename,mime_type,byte_size,checksum_sha256,created_at").eq("id", request.document_version_id).eq("document_id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("signature_signers").select("id,signer_type,display_name,email,signing_order,status,signed_at,consented_at,consent_version,typed_signature_name,declined_at,invitation_email_status,invitation_email_sent_at,invitation_email_provider_id,invitation_email_error_code").eq("signature_request_id", requestId).eq("organization_id", organizationId).order("signing_order", { ascending: true }),
    supabase.from("signature_events").select("id,signer_id,event_type,actor_user_id,metadata,created_at").eq("signature_request_id", requestId).eq("organization_id", organizationId).order("created_at", { ascending: true }).order("id", { ascending: true }),
  ]);

  if (!document || !version || version.checksum_sha256 !== request.document_sha256 || signerError || eventError || !signers || !events) {
    return NextResponse.json({ error: "Evidence dossier unavailable or inconsistent" }, { status: 409 });
  }

  const dossier = {
    dossier_type: "PACTORA_SIGNATURE_EVIDENCE",
    schema_version: 1,
    generated_at: new Date().toISOString(),
    legal_notice: "Ce dossier rassemble les données et événements enregistrés par Pactora. Il ne constitue pas une certification qualifiée, une expertise indépendante ni une garantie universelle de validité juridique.",
    request: {
      id: request.id,
      status: request.status,
      created_at: request.created_at,
      expires_at: request.expires_at,
      completed_at: request.completed_at,
      created_by: request.created_by,
    },
    organization: { id: organizationId },
    document: {
      id: document.id,
      title: document.title,
      type: document.document_type,
      version_id: version.id,
      version_number: version.version_number,
      filename: version.original_filename,
      mime_type: version.mime_type,
      byte_size: version.byte_size,
      sha256: request.document_sha256,
      version_created_at: version.created_at,
      checksum_matches_version_record: true,
    },
    signers: signers.map((signer) => ({
      id: signer.id,
      type: signer.signer_type,
      name: signer.display_name,
      email: signer.email,
      order: signer.signing_order,
      status: signer.status,
      signed_at: signer.signed_at,
      consented_at: signer.consented_at,
      consent_version: signer.consent_version,
      typed_signature_name: signer.typed_signature_name,
      declined_at: signer.declined_at,
      invitation_email: {
        status: signer.invitation_email_status,
        sent_at: signer.invitation_email_sent_at,
        provider_message_id: signer.invitation_email_provider_id,
        error_code: signer.invitation_email_error_code,
      },
    })),
    events: events.map((event) => ({
      id: event.id,
      signer_id: event.signer_id,
      type: event.event_type,
      actor_user_id: event.actor_user_id,
      occurred_at: event.created_at,
      metadata: event.metadata,
    })),
    integrity_scope: {
      document_binding: "SHA-256 recorded at signature-request creation and matched to the immutable document-version record at export time.",
      event_history: "Append-only event rows as currently stored by Pactora.",
      limitations: [
        "This export does not independently certify the identity of an external signer.",
        "Append-only database controls do not constitute an externally anchored cryptographic timestamp or tamper-evident hash chain.",
        "Email provider acceptance does not prove that the recipient read the email.",
      ],
    },
  };

  const filename = `pactora-signature-evidence-${request.id}.json`;
  return new NextResponse(JSON.stringify(dossier, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
