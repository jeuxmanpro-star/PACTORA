"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PublicSignatureState = { error?: string; success?: string };

export async function submitPublicSignatureAction(
  _previous: PublicSignatureState,
  formData: FormData,
): Promise<PublicSignatureState> {
  const token = String(formData.get("token") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const consent = String(formData.get("consent") ?? "").trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { error: "Ce lien de signature est invalide." };
  if (name.length < 1 || name.length > 160) return { error: "Saisissez votre nom (160 caractères maximum)." };
  if (consent.length < 20 || consent.length > 1000) return { error: "Le texte de consentement est requis." };
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service de signature est momentanément indisponible." }; }

  const locationConsent = formData.get("locationConsent") === "on";
  const latitudeRaw = String(formData.get("locationLatitude") ?? "");
  const longitudeRaw = String(formData.get("locationLongitude") ?? "");
  const accuracyRaw = String(formData.get("locationAccuracy") ?? "");
  const capturedAtRaw = String(formData.get("locationCapturedAt") ?? "");
  const hasLocationPayload = Boolean(latitudeRaw || longitudeRaw || accuracyRaw || capturedAtRaw);

  let locationPayload: {
    provided_location_consent: string | null;
    provided_latitude: number | null;
    provided_longitude: number | null;
    provided_accuracy_meters: number | null;
    provided_captured_at: string | null;
  } = {
    provided_location_consent: null,
    provided_latitude: null,
    provided_longitude: null,
    provided_accuracy_meters: null,
    provided_captured_at: null,
  };

  if (locationConsent && hasLocationPayload) {
    const latitude = Number(latitudeRaw);
    const longitude = Number(longitudeRaw);
    const accuracy = Number(accuracyRaw);
    const capturedAt = new Date(capturedAtRaw);
    if (!latitudeRaw || !longitudeRaw || !accuracyRaw || !capturedAtRaw
      || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || !Number.isFinite(accuracy) || Number.isNaN(capturedAt.getTime())) {
      return { error: "La preuve LOCUS est incomplète. Reprenez la capture ou décochez l’option facultative." };
    }
    locationPayload = {
      provided_location_consent: "Je consens explicitement à transmettre la position de mon terminal pour joindre une preuve LOCUS facultative à ce circuit de signature.",
      provided_latitude: latitude,
      provided_longitude: longitude,
      provided_accuracy_meters: accuracy,
      provided_captured_at: capturedAt.toISOString(),
    };
  }

  const signatureData = String(formData.get("signatureImage") ?? "");
  const encoded = signatureData.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!signatureData) return { error: "Dessinez votre signature dans la zone prévue avant de valider." };
  if (!encoded || encoded[1].length > 360000) {
    return { error: "L’image de signature PNG est invalide ou trop volumineuse." };
  }
  const signatureBytes = Buffer.from(encoded[1], "base64");
  if (signatureBytes.byteLength < 100 || signatureBytes.byteLength > 270000
    || signatureBytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
    return { error: "L’image de signature PNG est invalide ou trop volumineuse." };
  }
  const signatureWidth = signatureBytes.readUInt32BE(16);
  const signatureHeight = signatureBytes.readUInt32BE(20);
  if (signatureWidth < 20 || signatureHeight < 10 || signatureWidth > 1600 || signatureHeight > 600) {
    return { error: "Les dimensions de la signature sont invalides." };
  }

  const tokenHash = createHash("sha256").update(token).digest("hex");
  let admin: ReturnType<typeof createSupabaseAdminClient>;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { error: "Le service de signature est momentanément indisponible." };
  }

  let participant: {
    id: string;
    envelope_id: string;
    organization_id: string;
    status: string;
  } | null;
  try {
    const lookup = await admin.from("signature_participants")
      .select("id,envelope_id,organization_id,status")
      .eq("token_hash", tokenHash).maybeSingle();
    if (lookup.error) return { error: "Le service de signature est momentanément indisponible." };
    participant = lookup.data;
  } catch {
    return { error: "Le service de signature est momentanément indisponible." };
  }
  if (!participant || participant.status !== "viewed") {
    return { error: "Le document doit être consulté et le lien doit être encore actif avant de signer." };
  }

  const signatureImagePath = participant.organization_id + "/" + participant.envelope_id
    + "/signatures/" + participant.id + ".png";
  const signatureImageHash = createHash("sha256").update(signatureBytes).digest("hex");
  const storage = admin.storage.from("pactora-private-documents");
  try {
    const { error: uploadError } = await storage.upload(signatureImagePath, signatureBytes, {
      contentType: "image/png", upsert: false,
    });
    if (uploadError) return { error: "La signature manuscrite n’a pas pu être archivée de façon sécurisée." };
  } catch {
    return { error: "La signature manuscrite n’a pas pu être archivée de façon sécurisée." };
  }

  let signingError: { code?: string } | null = null;
  let signingOutcomeUnknown = false;
  try {
    const result = await supabase.rpc("record_public_signature_with_image", {
      provided_token: token,
      provided_name: name,
      provided_signature_consent: consent,
      provided_signature_image_path: signatureImagePath,
      provided_signature_image_sha256: signatureImageHash,
      ...locationPayload,
    });
    signingError = result.error;
  } catch {
    // A lost response does not prove that PostgreSQL rolled back the transaction.
    signingOutcomeUnknown = true;
  }

  if (signingOutcomeUnknown) {
    try {
      const verification = await admin.from("signature_participants")
        .select("status,signature_image_path,signature_image_sha256")
        .eq("id", participant.id).maybeSingle();
      if (!verification.error && verification.data?.status === "signed"
        && verification.data.signature_image_path === signatureImagePath
        && verification.data.signature_image_sha256 === signatureImageHash) {
        return { success: "Votre signature manuscrite a été enregistrée avec son empreinte SHA-256 et votre consentement." };
      }
      if (!verification.error && verification.data?.status === "viewed"
        && !verification.data.signature_image_path && !verification.data.signature_image_sha256) {
        try {
          await storage.remove([signatureImagePath]);
        } catch {
          // Keep the original database/network failure as the user-visible error.
        }
      }
    } catch {
      // Preserve the staged image when the commit outcome cannot be established.
      // Deleting it could destroy evidence if the signing transaction actually committed.
    }
    return { error: "La confirmation de signature est incertaine. Actualisez la demande avant toute nouvelle tentative." };
  }

  if (signingError) {
    try {
      await storage.remove([signatureImagePath]);
    } catch {
      // Never mask the original signing failure with a secondary cleanup failure.
    }
    if (signingError.code === "42501") return { error: "Cette demande de signature est invalide ou a déjà été utilisée." };
    if (signingError.code === "23514") return { error: "Le circuit est fermé, expiré ou attend la signature d’un signataire précédent." };
    return { error: "La signature n’a pas pu être enregistrée. Vérifiez le lien et réessayez." };
  }
  return { success: "Votre signature manuscrite a été enregistrée avec son empreinte SHA-256 et votre consentement." };
}


export type PublicSignatureDelegationState = {
  error?: string;
  success?: string;
  delegateLink?: string;
};

export async function delegatePublicSignatureAction(
  _previous: PublicSignatureDelegationState,
  formData: FormData,
): Promise<PublicSignatureDelegationState> {
  const token = String(formData.get("token") ?? "");
  const delegateName = String(formData.get("delegateName") ?? "").trim();
  const delegateEmail = String(formData.get("delegateEmail") ?? "").trim().toLowerCase();
  const reason = String(formData.get("reason") ?? "").trim();
  const consent = formData.get("delegateConsent") === "on";

  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { error: "Ce lien de signature est invalide." };
  if (delegateName.length < 1 || delegateName.length > 160) return { error: "Le nom du délégataire est requis." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(delegateEmail) || delegateEmail.length > 254) {
    return { error: "Saisissez une adresse e-mail valide pour le délégataire." };
  }
  if (reason.length < 10 || reason.length > 500) return { error: "Expliquez le motif de la délégation (10 à 500 caractères)." };
  if (!consent) return { error: "Votre consentement explicite à la délégation est requis." };

  const replacementToken = randomBytes(32).toString("base64url");
  const replacementTokenHash = createHash("sha256").update(replacementToken).digest("hex");
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service de signature est momentanément indisponible." }; }

  let delegationError: { code?: string } | null = null;
  let delegationOutcomeUnknown = false;
  try {
    const result = await supabase.rpc("delegate_public_signature", {
      provided_token: token,
      provided_delegate_name: delegateName,
      provided_delegate_email: delegateEmail,
      provided_reason: reason,
      provided_consent: "Je consens explicitement à déléguer cette demande de signature au destinataire indiqué.",
      provided_new_token_hash: replacementTokenHash,
    });
    delegationError = result.error;
  } catch {
    // The replacement token exists only in this request. Reconcile before losing it.
    delegationOutcomeUnknown = true;
  }

  if (delegationError?.code === "42501") {
    return { error: "Cette demande n’est plus délégable ou son lien est invalide." };
  }
  if (delegationError?.code === "23514") {
    return { error: "Cette signature a déjà été déléguée ou le circuit est fermé." };
  }
  if (delegationError || delegationOutcomeUnknown) {
    try {
      const admin = createSupabaseAdminClient();
      const verification = await admin.from("signature_participants")
        .select("id,status,email")
        .eq("token_hash", replacementTokenHash)
        .maybeSingle();
      if (!verification.error && verification.data?.status === "pending"
        && verification.data.email === delegateEmail) {
        return {
          success: "La délégation est enregistrée. Le lien d’accès du délégataire est affiché ci-dessous ; transmettez-le uniquement à cette personne.",
          delegateLink: `/sign/${replacementToken}`,
        };
      }
      if (verification.error || delegationOutcomeUnknown) {
        return { error: "La confirmation de délégation est incertaine. Ne relancez pas la délégation avant d’actualiser la demande." };
      }
    } catch {
      return { error: "La confirmation de délégation est incertaine. Ne relancez pas la délégation avant d’actualiser la demande." };
    }
    return { error: "La délégation n’a pas pu être enregistrée. Vérifiez le circuit et réessayez." };
  }

  return {
    success: "La délégation est enregistrée. Le lien d’accès du délégataire est affiché ci-dessous ; transmettez-le uniquement à cette personne.",
    delegateLink: `/sign/${replacementToken}`,
  };
}
