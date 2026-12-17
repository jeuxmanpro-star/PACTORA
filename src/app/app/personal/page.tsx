import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PersonalDocumentUploadForm } from "./upload-form";
import { PersonalDocumentList } from "./document-list";

export default async function PersonalVaultPage() {
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: documents, error }, { data: archived }, { count: unreadReminderCount }, { data: savedViews }] = await Promise.all([
    supabase.from("personal_documents")
      .select("id,title,category,expires_on,updated_at")
      .eq("owner_user_id",auth.user.id).eq("status","active")
      .order("updated_at",{ascending:false}),
    supabase.from("personal_documents")
      .select("id,title,category,expires_on,updated_at")
      .eq("owner_user_id",auth.user.id).eq("status","archived")
      .order("updated_at",{ascending:false}).limit(100),
    supabase.from("personal_document_reminders")
      .select("id", { count: "exact", head: true })
      .eq("owner_user_id", auth.user.id).is("read_at", null).is("superseded_at", null),
    supabase.from("personal_document_saved_views")
      .select("id,name,document_mode,filters").eq("owner_user_id", auth.user.id)
      .order("created_at", { ascending: false }),
  ]);
  const today = new Date().toISOString().slice(0,10);
  const expiring = (documents ?? []).filter(d=>d.expires_on && d.expires_on >= today && d.expires_on <= new Date(Date.now()+30*86400000).toISOString().slice(0,10)).length;
  const expired = (documents ?? []).filter(d=>d.expires_on && d.expires_on < today).length;

  return <WorkspaceShell active="personal"><main className="workspace-content">
    <section className="workspace-intro">
      <p className="eyebrow">ESPACE PERSONNEL / COFFRE PRIVÉ</p>
      <h1>Vos documents, votre espace.</h1>
      <p>Un coffre indépendant de vos organisations. Vos fichiers personnels restent accessibles uniquement depuis votre compte.</p>
      <div className="personal-vault-shortcuts"><Link className="quiet-button" href="/app/personal/reminders">Mes rappels d’expiration · {unreadReminderCount ?? 0} non lu(s) ↗</Link><Link className="quiet-button" href="/app/personal/trash">Corbeille ↗</Link><Link className="quiet-button" href="/app/personal/organize">Organiser mes documents ↗</Link><Link className="quiet-button" href="/app/personal/analytics">Analyser mon coffre ↗</Link></div>
    </section>
    <section className="personal-vault-metrics">
      <article className="personal-vault-metric"><span>Documents actifs</span><strong>{documents?.length ?? 0}</strong><small>Versions conservées</small></article>
      <article className="workspace-metric"><span>À renouveler sous 30 jours</span><strong>{expiring}</strong><small>Dates d’expiration renseignées</small></article>
      <article className="workspace-metric"><span>Expirés</span><strong>{expired}</strong><small>À vérifier ou renouveler</small></article>
    </section>
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">AJOUTER</p><h2>Constituer mon coffre</h2></div><span>50 Mio maximum / fichier</span></div>
      <div className="workspace-create"><PersonalDocumentUploadForm /></div>
    </section>
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">ARCHIVE PERSONNELLE</p><h2>Mes documents</h2></div><span>{documents?.length ?? 0} actif(s)</span></div>
      {error ? <p className="auth-error" role="alert">Impossible de charger votre coffre. Vérifiez les migrations personnelles.</p> : documents?.length ? <PersonalDocumentList documents={documents} mode="active" savedViews={savedViews ?? []} /> : <div className="workspace-empty"><h3>Votre coffre personnel est vide.</h3><p>Ajoutez une pièce d’identité, un diplôme, un contrat ou une attestation pour commencer.</p></div>}
    </section>
    {archived?.length ? <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">ARCHIVES</p><h2>Documents archivés</h2></div><span>{archived.length}</span></div><PersonalDocumentList documents={archived} mode="archived" savedViews={savedViews ?? []} /></section> : null}
  </main></WorkspaceShell>;
}
