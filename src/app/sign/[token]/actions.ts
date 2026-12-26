"use server";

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

  const { data, error } = await supabase.rpc("record_public_signature_with_optional_location", {
    provided_token: token,
    provided_name: name,
    provided_signature_consent: consent,
    ...locationPayload,
  });
  if (error) {
    if (error.code === "42501") return { error: "Cette demande de signature est invalide ou a déjà été utilisée." };
    if (error.code === "23514") return { error: "Le circuit est fermé, expiré ou attend la signature d’un signataire précédent." };
    return { error: "La signature n’a pas pu être enregistrée. Vérifiez le lien et réessayez." };
  }
  return { success: "Votre signature a été enregistrée. Vous pouvez fermer cette page." };
}
