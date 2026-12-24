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
  const { data, error } = await supabase.rpc("record_public_signature", {
    provided_token: token,
    provided_name: name,
    provided_consent: consent,
  });
  if (error) {
    if (error.code === "42501") return { error: "Cette demande de signature est invalide ou a déjà été utilisée." };
    if (error.code === "23514") return { error: "Le circuit est fermé, expiré ou attend la signature d’un signataire précédent." };
    return { error: "La signature n’a pas pu être enregistrée. Vérifiez le lien et réessayez." };
  }
  return { success: "Votre signature a été enregistrée. Vous pouvez fermer cette page." };
}
