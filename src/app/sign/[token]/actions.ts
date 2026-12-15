"use server";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

export interface InvitationResponseState {
  error?: string;
  success?: string;
}

const schema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{32,256}$/),
  action: z.enum(["sign", "decline"]),
  typedName: z.string().trim().min(2).max(120),
  consent: z.literal("accepted").optional(),
});

export async function respondToSignatureInvitationAction(
  _previous: InvitationResponseState,
  formData: FormData,
): Promise<InvitationResponseState> {
  const parsed = schema.safeParse({
    token: formData.get("token"),
    action: formData.get("action"),
    typedName: formData.get("typedName"),
    consent: formData.get("consent") || undefined,
  });
  if (!parsed.success) return { error: "Vérifiez votre nom et votre choix avant de continuer." };
  if (parsed.data.action === "sign" && parsed.data.consent !== "accepted") {
    return { error: "Vous devez confirmer votre consentement explicite avant de signer." };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return { error: "Le service de signature est momentanément indisponible." };

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("respond_to_signature_invitation", {
    raw_invitation_token: parsed.data.token,
    signer_action: parsed.data.action,
    typed_name: parsed.data.typedName,
    consent_accepted: parsed.data.action === "sign" && parsed.data.consent === "accepted",
  });
  if (error || !data) return { error: "Cette invitation n'est plus disponible ou les conditions de signature ne sont pas remplies." };

  return parsed.data.action === "sign"
    ? { success: "Votre signature a été enregistrée et horodatée dans l'historique de la demande." }
    : { success: "Votre refus a été enregistré. La demande a été clôturée comme refusée." };
}
