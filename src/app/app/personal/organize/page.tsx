import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PersonalOrganizationPanel } from "../organization-panel";

export default async function PersonalOrganizationPage() {
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [documentsResult, foldersResult, tagsResult, assignmentsResult] = await Promise.all([
    supabase.from("personal_documents").select("id,title,category,folder_id")
      .eq("owner_user_id", auth.user.id).in("status", ["active","archived"])
      .order("updated_at", { ascending: false }),
    supabase.from("personal_document_folders").select("id,name,color")
      .eq("owner_user_id", auth.user.id).order("name"),
    supabase.from("personal_document_tags").select("id,name,color")
      .eq("owner_user_id", auth.user.id).order("name"),
    supabase.from("personal_document_tag_assignments").select("document_id,tag_id")
      .eq("owner_user_id", auth.user.id),
  ]);

  return <WorkspaceShell active="personal"><main className="workspace-content">
    <section className="workspace-intro">
      <p className="eyebrow">ESPACE PERSONNEL / ORGANISATION</p>
      <h1>Un coffre à votre façon.</h1>
      <p>Classez vos documents dans des dossiers privés et combinez des étiquettes pour les retrouver selon votre propre méthode.</p>
      <div className="personal-vault-shortcuts"><Link className="quiet-button" href="/app/personal">← Retour au coffre</Link></div>
    </section>
    {documentsResult.error || foldersResult.error || tagsResult.error || assignmentsResult.error
      ? <p className="auth-error" role="alert">Le classement n’a pas pu être chargé. Vérifiez les migrations du coffre personnel.</p>
      : <PersonalOrganizationPanel
          documents={documentsResult.data ?? []}
          folders={foldersResult.data ?? []}
          tags={tagsResult.data ?? []}
          assignments={assignmentsResult.data ?? []}
        />}
  </main></WorkspaceShell>;
}
