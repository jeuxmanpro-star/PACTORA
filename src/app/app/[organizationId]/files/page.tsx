import Link from "next/link";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UploadDocumentForm } from "./upload-form";

export default async function PrivateFilesPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: documents, error }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("documents").select("id, title, document_type, status, updated_at").eq("organization_id", organizationId).is("archived_at", null).order("updated_at", { ascending: false }),
  ]);
  if (!organization) redirect("/app");

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization.name} / COFFRE PRIVÉ</p><h1>Vos documents.</h1><p>Stockage privé, accès contrôlé par organisation et versions immuables.</p></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">AJOUTER UN FICHIER</p><h2>Importer un document</h2></div><Link className="quiet-button" href={`/app/${organizationId}`}>Retour à l&apos;espace</Link></div><div className="workspace-create"><UploadDocumentForm organizationId={organizationId} /></div></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">ARCHIVE DOCUMENTAIRE</p><h2>Documents enregistrés</h2></div><span>{documents?.length ?? 0} document(s)</span></div>
      {error ? <p className="auth-error">Impossible de charger le coffre. Vérifiez les migrations et les politiques Storage.</p> : documents && documents.length ? <div className="file-list">{documents.map((document) => <Link className="file-card" href={`/app/${organizationId}/files/${document.id}`} key={document.id}><span className="file-icon">DOC</span><div><h3>{document.title}</h3><p>{document.document_type.replaceAll("_", " ")} · {new Date(document.updated_at).toLocaleDateString("fr-FR")}</p></div><span className="file-open">Ouvrir ↗</span></Link>)}</div> : <div className="workspace-empty"><h3>Le coffre est vide.</h3><p>Ajoutez votre premier fichier pour commencer à constituer votre archive privée.</p></div>}
    </section>
  </main>;
}
