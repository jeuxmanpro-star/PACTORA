import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PersonalBulkList } from "../personal-bulk-list";
export default async function PersonalTrashPage() {
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: documents, error } = await supabase.from("personal_documents")
    .select("id,title,category,trashed_at,purge_after,status_before_trash")
    .eq("owner_user_id", auth.user.id).eq("status", "trashed")
    .order("trashed_at", { ascending: false }).limit(100);
  return <WorkspaceShell active="personal"><main className="workspace-content">
    <section className="workspace-intro"><p className="eyebrow">ESPACE PERSONNEL / CONSERVATION</p>
      <h1>Corbeille</h1><p>Les documents supprimés restent récupérables pendant 30 jours. Les fichiers sont conservés dans le stockage privé ; les liens de partage sont révoqués dès le déplacement dans la corbeille.</p>
      <Link className="quiet-button" href="/app/personal">Retour au coffre ↗</Link></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">RÉCUPÉRATION</p><h2>Documents en attente</h2></div><span>{documents?.length ?? 0}</span></div>
      {error ? <p className="auth-error" role="alert">Impossible de charger la corbeille.</p> :
        documents?.length ? <PersonalBulkList mode="restore" documents={documents.map((doc) => ({
          ...doc,
          description: doc.purge_after && Date.now() >= new Date(String(doc.purge_after)).getTime()
            ? "Délai de récupération terminé"
            : "Récupérable jusqu’au " + new Date(String(doc.purge_after)).toLocaleDateString("fr-FR"),
        }))} /> : <div className="workspace-empty"><h3>Votre corbeille est vide.</h3><p>Les documents déplacés ici pourront être restaurés pendant 30 jours.</p></div>}
    </section></main></WorkspaceShell>;
}
