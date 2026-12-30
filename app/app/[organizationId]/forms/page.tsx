import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function FormsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }, { data: forms, error }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organization_forms").select("id,title,description,status,public_slug,updated_at").eq("organization_id", organizationId).order("updated_at", { ascending: false }).limit(100),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="forms" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <section className="workspace-intro"><p className="eyebrow">PACTORA · COLLECTE & INTERACTION</p><h1>Formulaires & sondages</h1><p>Créez des formulaires, publiez un lien public et centralisez les réponses de votre organisation.</p></section>
      {membership.role !== "viewer" ? <CreateForm organizationId={organizationId} /> : <p className="team-governance-note">Votre rôle permet de consulter les formulaires, mais pas d'en créer.</p>}
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">VOTRE BIBLIOTHÈQUE</p><h2>Formulaires enregistrés</h2></div><span>{forms?.length ?? 0} formulaire(s)</span></div>
        {error ? <p className="auth-error">Impossible de charger les formulaires. Vérifiez que la migration PACTORA Forms est appliquée.</p> : forms?.length ? <div className="file-list">{forms.map((form) => <Link key={form.id} className="file-card" href={`/app/${organizationId}/forms/${form.id}`}><span className="file-icon">FORM</span><div className="min-w-0 flex-1"><h3>{form.title}</h3><p>{form.description || "Sans description"} · {new Date(form.updated_at).toLocaleDateString("fr-FR")}</p></div><span className={form.status === "published" ? "document-status status-paid" : "document-status"}>{form.status === "published" ? "Publié" : "Brouillon"}</span></Link>)}</div> : <div className="workspace-empty"><h3>Votre premier formulaire commence ici.</h3><p>Créez un questionnaire de satisfaction, une fiche de contact, une enquête interne ou un formulaire de demande.</p></div>}
      </section>
    </main>
  </WorkspaceShell>;
}

function CreateForm({ organizationId }: { organizationId: string }) {
  return <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">NOUVEAU PROJET</p><h2>Créer un formulaire</h2></div></div><CreateFormClient organizationId={organizationId} /></section>;
}

import { CreateFormClient } from "./create-form-client";
