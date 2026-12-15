import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { authenticateSignatureApi, signatureApiError } from "@/lib/signature-api";
import { createSigningToken, hashSigningToken, sha256Hex } from "@/lib/signature";

export const runtime = "nodejs";

const signerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("external"),
    name: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(254),
  }),
  z.object({
    kind: z.literal("internal"),
    userId: z.string().uuid(),
  }),
]);

const bodySchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  expiresInDays: z.number().int().min(1).max(30).default(7),
  signer: signerSchema,
});

function publicOrigin(): string | null {
  const value = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_URL
    ? "https://" + process.env.VERCEL_URL
    : process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
  if (!value) return null;
  try { return new URL(value).origin; } catch { return null; }
}

export async function POST(request: Request) {
  const context = await authenticateSignatureApi(request);
  if (!context) return signatureApiError(401, "unauthorized", "A valid Supabase access token is required.");

  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    return signatureApiError(400, "idempotency_key_required", "Provide an Idempotency-Key header of 8 to 128 safe characters.");
  }

  let rawBody: unknown;
  try { rawBody = await request.json(); }
  catch { return signatureApiError(400, "invalid_json", "The request body must be valid JSON."); }
  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) return signatureApiError(400, "invalid_request", "The request body does not match the Signature API schema.");

  const { supabase, user } = context;
  const input = parsed.data;
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", input.organizationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return signatureApiError(403, "forbidden", "An active organization owner, admin or manager role is required.");
  }

  const [{ data: document }, { data: version }] = await Promise.all([
    supabase.from("documents").select("id,status,archived_at")
      .eq("id", input.documentId).eq("organization_id", input.organizationId).maybeSingle(),
    supabase.from("document_versions").select("id,storage_path,checksum_sha256")
      .eq("id", input.documentVersionId).eq("document_id", input.documentId)
      .eq("organization_id", input.organizationId).maybeSingle(),
  ]);
  if (!document || document.status !== "active" || document.archived_at || !version) {
    return signatureApiError(404, "source_not_found", "The active document or requested version was not found.");
  }

  const { data: sourceFile, error: downloadError } = await supabase.storage
    .from("pactora-private-documents")
    .download(version.storage_path);
  if (downloadError || !sourceFile) return signatureApiError(409, "source_unavailable", "The private source document could not be read.");
  const documentDigest = sha256Hex(new Uint8Array(await sourceFile.arrayBuffer()));
  if (version.checksum_sha256 && version.checksum_sha256 !== documentDigest) {
    return signatureApiError(409, "source_integrity_mismatch", "The source file no longer matches its registered checksum.");
  }

  let signerPayload: Record<string, string>;
  let signingToken: string | null = null;
  let origin: string | null = publicOrigin();
  if (input.signer.kind === "external") {
    if (!origin) return signatureApiError(503, "public_origin_not_configured", "Configure NEXT_PUBLIC_APP_URL before creating external signing links.");
    signingToken = createSigningToken();
    signerPayload = {
      kind: "external",
      name: input.signer.name,
      email: input.signer.email.toLowerCase(),
      token_hash: hashSigningToken(signingToken),
    };
  } else {
    const { data: selectedMembership } = await supabase.from("organization_memberships")
      .select("user_id,status")
      .eq("organization_id", input.organizationId)
      .eq("user_id", input.signer.userId)
      .maybeSingle();
    if (selectedMembership?.status !== "active") {
      return signatureApiError(400, "internal_signer_not_active", "The selected internal signer is not an active organization member.");
    }
    const admin = createSupabaseAdminClient();
    const [{ data: profile }, userResult] = await Promise.all([
      admin.from("profiles").select("display_name").eq("user_id", input.signer.userId).maybeSingle(),
      admin.auth.admin.getUserById(input.signer.userId),
    ]);
    const selectedUser = userResult.data.user;
    if (userResult.error || !selectedUser?.email) {
      return signatureApiError(400, "internal_signer_unavailable", "The selected internal member has no usable account e-mail.");
    }
    const metadataName = selectedUser.user_metadata?.full_name;
    signerPayload = {
      kind: "internal",
      user_id: input.signer.userId,
      name: profile?.display_name?.trim() || (typeof metadataName === "string" ? metadataName : "") || selectedUser.email,
      email: selectedUser.email.toLowerCase(),
    };
  }

  const keyHash = sha256Hex(new TextEncoder().encode(idempotencyKey));
  const fingerprint = sha256Hex(new TextEncoder().encode(JSON.stringify({ ...input, documentSha256: documentDigest })));
  const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase.rpc("create_signature_request_idempotent", {
    target_organization_id: input.organizationId,
    target_document_id: input.documentId,
    target_document_version_id: input.documentVersionId,
    target_document_sha256: documentDigest,
    target_title: input.title,
    target_expires_at: expiresAt,
    target_signers: [signerPayload],
    target_idempotency_key_hash: keyHash,
    target_request_fingerprint: fingerprint,
  });

  if (error) {
    if (error.code === "23505") return signatureApiError(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request body.");
    if (error.code === "55P03") return signatureApiError(409, "request_in_progress", "A request with this Idempotency-Key is still being processed.");
    if (error.code === "42501") return signatureApiError(403, "forbidden", "The authenticated user cannot create this signature request.");
    return signatureApiError(400, "signature_request_rejected", "The signature request failed validation or could not be created.");
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.request_id) return signatureApiError(500, "invalid_api_response", "The signature service returned no request identifier.");
  const replayed = Boolean(row.replayed);
  const { data: requestMeta, error: requestMetaError } = await supabase.from("signature_requests")
    .select("status,expires_at,document_sha256")
    .eq("id", row.request_id)
    .maybeSingle();
  if (requestMetaError || !requestMeta) return signatureApiError(500, "request_lookup_failed", "The created request status could not be loaded.");

  const signingPath = signingToken
    ? "/sign/" + signingToken
    : "/app/" + input.organizationId + "/signatures/" + row.request_id + "/sign";
  const signingUrl = signingToken && replayed ? null : (origin ?? "") + signingPath;

  return Response.json({
    id: row.request_id,
    status: requestMeta.status,
    expiresAt: requestMeta.expires_at,
    documentSha256: requestMeta.document_sha256,
    replayed,
    signingUrl,
    ...(signingToken && replayed ? { note: "The one-time external link is only returned in the original creation response." } : {}),
  }, {
    status: replayed ? 200 : 201,
    headers: { "Cache-Control": "no-store" },
  });
}
