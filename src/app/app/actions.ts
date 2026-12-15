"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toOrganizationSlug } from "@/lib/organization";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface WorkspaceActionState { error?: string; success?: string; }

const workspaceNameSchema = z.string().trim().min(2).max(160);

export async function createWorkspaceAction(_previous: WorkspaceActionState, formData: FormData): Promise<WorkspaceActionState> {
  const parsed = workspaceNameSchema.safeParse(formData.get("name"));
  if (!parsed.success) return { error: "Le nom doit contenir entre 2 et 160 caractères." };
  const slug = toOrganizationSlug(parsed.data);
  if (slug.length < 2) return { error: "Ce nom ne permet pas de créer un identifiant d'espace valide." };

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "La base de données n'est pas encore configurée." }; }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { error } = await supabase.rpc("create_organization", {
    organization_name: parsed.data,
    organization_slug: slug,
  });
  if (error) {
    if (error.code === "23505") return { error: "Ce nom d'espace existe déjà. Choisissez un autre nom." };
    return { error: "Impossible de créer l'espace pour le moment. Vérifiez la configuration Supabase." };
  }
  revalidatePath("/app");
  return { success: "Votre espace de travail est créé." };
}
