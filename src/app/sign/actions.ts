"use server";

import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashSigningToken, sha256Hex, signatureSubmissionSchema } from "@/lib/signature";

export interface ExternalSignatureState {
  error?: string;
  success?: string;
}

export async function submitExternalSignatureAction(
  _previous: ExternalSignatureState,
  formData: FormData,
): Promise<ExternalSignatureState> {
  const tokenResult = z.string().regex(/^[A-Za-z0-9_-]{40,64}$/).safeParse(formData.get("token"));
  if (!tokenResult.success) return { error: "Ce lien de signature est invalide ou a déjà été utilisé." };

  let signaturePayload: unknown;
  try {
    signaturePayload = JSON.parse(String(formData.get("signaturePayload") ?? ""));
  } catch {
    return { error: "La signature fournie est invalide." };
  }

  const submission = signatureSubmissionSchema.safeParse({
    signerName: formData.get("signerName"),
    signerEmail: formData.get("signerEmail"),
    consentToSign: formData.get("consentToSign") === "true",
    signature: signaturePayload,
  });
  if (!submission.success) return { error: "Dessinez ou saisissez votre signature et confirmez votre consentement." };

  try {
    const tokenHash = hashSigningToken(tokenResult.data);
    const admin = createSupabaseAdminClient();
    const { data: signer } = await admin.from("signature_signers")
      .select("id,request_id,organization_id,signer_kind,signer_name,signer_email,status")
      .eq("access_token_hash", tokenHash)
      .maybeSingle();

    if (!signer || signer.signer_kind !== "external" || !["pending", "viewed"].includes(signer.status)) {
      return { error: "Ce lien de signature est invalide, expiré ou déjà utilisé." };
    }
    if (
      submission.data.signerName !== signer.signer_name ||
      submission.data.signerEmail !== String(signer.signer_email).toLowerCase()
    ) {
      return { error: "Les informations du signataire ne correspondent pas à cette invitation." };
    }

    const { data: request } = await admin.from("signature_requests")
      .select("status,expires_at,document_version_id,document_sha256,consent_text_version")
      .eq("id", signer.request_id)
      .eq("organization_id", signer.organization_id)
      .maybeSingle();
    if (!request || request.status !== "open" || new Date(request.expires_at).getTime() <= Date.now()) {
      return { error: "Cette demande de signature n'est plus ouverte." };
    }

    const { data: version } = await admin.from("document_versions")
      .select("storage_path,checksum_sha256")
      .eq("id", request.document_version_id)
      .eq("organization_id", signer.organization_id)
      .maybeSingle();
    if (!version) return { error: "La version source du document est introuvable." };

    const { data: sourceFile, error: downloadError } = await admin.storage
      .from("pactora-private-documents")
      .download(version.storage_path);
    if (downloadError || !sourceFile) return { error: "Le document source ne peut pas être vérifié." };
    const currentDigest = sha256Hex(new Uint8Array(await sourceFile.arrayBuffer()));
    if (currentDigest !== request.document_sha256 || (version.checksum_sha256 && version.checksum_sha256 !== currentDigest)) {
      return { error: "L'intégrité du document source n'est plus vérifiable. Signature bloquée." };
    }

    const { error: signingError } = await admin.rpc("record_electronic_signature", {
      target_signer_id: signer.id,
      target_external_token_hash: tokenHash,
      target_signer_name: signer.signer_name,
      target_signer_email: signer.signer_email,
      target_consent: true,
      target_consent_text_version: request.consent_text_version,
      target_signature_payload: submission.data.signature,
    });
    if (signingError) return { error: "La signature n'a pas été enregistrée. Le lien a peut-être expiré ou été consommé." };

    return { success: "Votre signature a été enregistrée. Le document source original reste inchangé." };
  } catch {
    return { error: "La signature n'a pas pu être enregistrée. Réessayez avec votre lien sécurisé." };
  }
}
