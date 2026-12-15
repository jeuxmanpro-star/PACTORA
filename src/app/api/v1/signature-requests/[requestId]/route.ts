import { z } from "zod";
import { authenticateSignatureApi, signatureApiError } from "@/lib/signature-api";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ requestId: string }> },
) {
  const context = await authenticateSignatureApi(request);
  if (!context) return signatureApiError(401, "unauthorized", "A valid Supabase access token is required.");

  const { requestId } = await params;
  if (!z.string().uuid().safeParse(requestId).success) {
    return signatureApiError(400, "invalid_request_id", "The request ID must be a UUID.");
  }

  const { supabase, user } = context;
  const { data: signatureRequest } = await supabase.from("signature_requests")
    .select("id,organization_id,document_id,document_version_id,title,status,document_sha256,created_at,expires_at,completed_at")
    .eq("id", requestId)
    .maybeSingle();
  if (!signatureRequest) return signatureApiError(404, "not_found", "The signature request was not found.");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", signatureRequest.organization_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return signatureApiError(404, "not_found", "The signature request was not found.");
  }

  const { data: signers, error } = await supabase.from("signature_signers")
    .select("signer_order,signer_kind,signer_name,signer_email,status,invited_at,viewed_at,signed_at")
    .eq("request_id", requestId)
    .order("signer_order", { ascending: true });
  if (error) return signatureApiError(500, "signer_lookup_failed", "Signer status could not be loaded.");

  return Response.json({
    id: signatureRequest.id,
    organizationId: signatureRequest.organization_id,
    documentId: signatureRequest.document_id,
    documentVersionId: signatureRequest.document_version_id,
    title: signatureRequest.title,
    status: signatureRequest.status,
    documentSha256: signatureRequest.document_sha256,
    createdAt: signatureRequest.created_at,
    expiresAt: signatureRequest.expires_at,
    completedAt: signatureRequest.completed_at,
    signers: signers ?? [],
  }, { headers: { "Cache-Control": "no-store" } });
}
