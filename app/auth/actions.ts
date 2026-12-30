"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "../../lib/supabase/server";

export interface AuthActionState {
  error?: string;
  message?: string;
}

const emailSchema = z.string().trim().email().max(254);
const passwordSchema = z.string().min(8).max(128);

export async function signInAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const email = emailSchema.safeParse(formData.get("email"));
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!email.success || !password.success) return { error: "Adresse e-mail ou mot de passe invalide." };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Le service d'authentification n'est pas encore configuré." };
  }

  try {
    const { error } = await supabase.auth.signInWithPassword({ email: email.data, password: password.data });
    if (error) return { error: "Connexion impossible. Vérifiez vos identifiants puis réessayez." };
  } catch {
    return { error: "Le service d’authentification est momentanément indisponible. Réessayez." };
  }
  redirect("/app");
}

export async function signUpAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const name = z.string().trim().min(2).max(120).safeParse(formData.get("fullName"));
  const email = emailSchema.safeParse(formData.get("email"));
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!name.success || !email.success || !password.success) {
    return { error: "Renseignez un nom, une adresse e-mail valide et un mot de passe de 8 caractères minimum." };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Le service d'authentification n'est pas encore configuré." };
  }

  let result;
  try {
    result = await supabase.auth.signUp({
      email: email.data,
      password: password.data,
      options: {
        data: { full_name: name.data },
        emailRedirectTo: new URL("/auth/callback?next=/app", process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").toString(),
      },
    });
  } catch {
    return { error: "Le service d’authentification est momentanément indisponible. Réessayez." };
  }
  if (result.error) return { error: "Création du compte impossible. Vérifiez les informations ou réessayez plus tard." };
  if (!result.data.session) return { message: "Si votre inscription peut être finalisée, consultez votre boîte e-mail pour confirmer votre adresse avant de vous connecter." };
  redirect("/app");
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/auth/sign-in");
}
