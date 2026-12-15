"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface PublicSignatureState { error?: string; success?: string; outcome?: "signed" | "declined"; }

export async function respondToPublicSignatureAction(_previous: PublicSignatureState, formData: FormData): Promise<PublicSignatureState> {
  const parsed = z.object({
    token: z.string().min(32).max(256),
    intent: z.enum(["sign", "decline"]),
    typedName: z.string().trim().min(2).max(120),
    consent: z.boolean(),
  }).safeParse({
    token: formData.get("token"),
    intent: formData.get("intent"),
    typedName: formData.get("typedName"),
    consent: formData.get("consent") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations saisies." };
  if (parsed.data.intent === "sign" && !parsed.data.consent) {
    return { error: "Vous devez accepter explicitement le consentement avant de signer." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("respond_to_signature_invitation", {
    raw_invitation_token: parsed.data.token,
    signer_action: parsed.data.intent,
    typed_name: parsed.data.typedName,
    consent_accepted: parsed.data.intent === "sign" ? parsed.data.consent : false,
  });
  if (error || !data) {
    return { error: "Cette invitation n'est plus disponible. Elle a peut-être expiré ou une décision a déjà été enregistrée." };
  }

  revalidatePath(`/sign/${parsed.data.token}`);
  return parsed.data.intent === "sign"
    ? { success: "Votre signature a été enregistrée. La décision est maintenant inscrite dans l'historique de preuve.", outcome: "signed" }
    : { success: "Votre refus a été enregistré. La demande de signature est clôturée.", outcome: "declined" };
}
