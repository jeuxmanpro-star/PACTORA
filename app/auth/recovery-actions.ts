"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "../../lib/supabase/server";
import type { AuthActionState } from "./actions";

const emailSchema = z.string().trim().email().max(254);
const passwordSchema = z.string().min(8).max(128);

const NOT_CONFIGURED = "Le service d'authentification n'est pas encore configuré.";
const UNAVAILABLE = "Le service d’authentification est momentanément indisponible. Réessayez.";
/** Identical whether or not an account exists, so the form cannot be used to enumerate accounts. */
const RESET_REQUESTED = "Si un compte correspond à cette adresse, un e-mail contenant un lien de réinitialisation vient d’être envoyé. Le lien est valable pour une durée limitée.";

export async function requestPasswordResetAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const email = emailSchema.safeParse(formData.get("email"));
  if (!email.success) return { error: "Saisissez une adresse e-mail valide." };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: NOT_CONFIGURED };
  }

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
      redirectTo: new URL("/auth/callback?next=/auth/update-password", process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").toString(),
    });

    // Supabase treats unknown accounts as a successful no-op. Provider throttling
    // also receives the same neutral response; unexpected failures stay actionable.
    if (error && error.status !== 429) return { error: UNAVAILABLE };
  } catch {
    return { error: UNAVAILABLE };
  }
  return { message: RESET_REQUESTED };
}

export async function updatePasswordAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!password.success) return { error: "Choisissez un mot de passe de 8 à 128 caractères." };
  if (formData.get("passwordConfirmation") !== password.data) return { error: "Les deux mots de passe ne sont pas identiques." };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: NOT_CONFIGURED };
  }

  try {
    // The recovery link must have opened a session: never accept an identity from the form.
    const { data, error: userError } = await supabase.auth.getUser();
    if (userError || !data.user) return { error: "Ce lien de réinitialisation est invalide ou a expiré. Demandez un nouveau lien." };

    const { error } = await supabase.auth.updateUser({ password: password.data });
    if (error) return { error: "Modification impossible. Choisissez un mot de passe différent de l’ancien, puis réessayez." };
  } catch {
    return { error: UNAVAILABLE };
  }

  try {
    // Best effort: a stolen session must not survive a password reset.
    await supabase.auth.signOut({ scope: "others" });
  } catch {
    // The password is already changed; the remaining sessions expire with their tokens.
  }
  redirect("/app?password=updated");
}
