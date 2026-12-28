import Link from "next/link";
import { WorkspaceShell } from "./workspace-shell"
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateWorkspaceForm } from "./create-workspace-form";

export default async function WorkspaceHomePage({ searchParams }: { searchParams: Promise<{ password?: string }> }) {
  const { password } = await searchParams;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in?error=configuration"); }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) redirect("/auth/sign-in");

  const { data: organizations, error } = await supabase
    .from("organizations")
    .select("id, name, slug, created_at")
    .order("created_at", { ascending: true });

  return (
    <WorkspaceShell><main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">ESPACE DE TRAVAIL</p>
        <h1>Bonjour{authData.user.user_metadata.full_name ? `, ${String(authData.user.user_metadata.full_name).split(" ")[0]}` : ""}.</h1>
        <p>Vos organisations et vos opérations commencent ici.</p>
      </section>
      {password === "updated" && <p className="auth-v2-success" role="status">Votre mot de passe a été modifié. Les autres appareils connectés à votre compte ont été déconnectés.</p>}
      {error ? (
        <p className="auth-error" role="alert">Impossible de charger vos espaces. Vérifiez que les migrations PACTORA sont appliquées dans Supabase.</p>
      ) : (
        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">VOS ORGANISATIONS</p><h2>Espaces de travail</h2></div><span>{organizations?.length ?? 0} espace(s)</span></div>
          {organizations && organizations.length > 0 ? (
            <div className="organization-list">
              {organizations.map((organization) => (
                <Link className="organization-card" key={organization.id} href={`/app/${organization.id}`}>
                  <span className="organization-mark">{organization.name.slice(0, 1).toUpperCase()}</span>
                  <div><h3>{organization.name}</h3><p>/{organization.slug}</p></div>
                  <span className="organization-role">Organisation</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="workspace-empty"><span className="empty-symbol">＋</span><h3>Votre premier espace vous attend.</h3><p>Créez une organisation pour commencer à structurer vos documents et vos opérations.</p></div>
          )}
          <div className="workspace-create" id="create-workspace"><p className="eyebrow">NOUVEL ESPACE</p><CreateWorkspaceForm /></div>
        </section>
      )}
      <section className="workspace-section personal-vault-entry">
        <div className="workspace-section-heading"><div><p className="eyebrow">VOTRE ESPACE PRIVÉ</p><h2>Espace personnel</h2></div><Link className="quiet-button" href="/app/personal">Ouvrir ↗</Link></div>
        <p>Un coffre documentaire indépendant de vos organisations, réservé à votre compte : identité, diplômes, attestations et documents personnels.</p>
      </section>
      <section className="workspace-onboarding" aria-labelledby="workspace-onboarding-title">
        <div className="workspace-onboarding-heading">
          <p className="eyebrow">POUR COMMENCER</p>
          <h2 id="workspace-onboarding-title">Votre espace prend forme.</h2>
          <p>Choisissez une première action. Vous pourrez compléter votre organisation au fil de votre activité.</p>
        </div>
        <div className="workspace-onboarding-grid">
          <Link className="workspace-onboarding-card" href="#create-workspace">
            <span className="workspace-onboarding-index">01</span>
            <span className="workspace-onboarding-copy"><strong>Créer une organisation</strong><small>Centralisez vos documents, vos équipes et vos opérations.</small></span>
            <span className="workspace-onboarding-arrow" aria-hidden="true">↗</span>
          </Link>
          <Link className="workspace-onboarding-card" href="/app/personal">
            <span className="workspace-onboarding-index">02</span>
            <span className="workspace-onboarding-copy"><strong>Ouvrir votre coffre privé</strong><small>Conservez vos pièces personnelles dans un espace séparé.</small></span>
            <span className="workspace-onboarding-arrow" aria-hidden="true">↗</span>
          </Link>
          <Link className="workspace-onboarding-card" href="/app/personal-finance">
            <span className="workspace-onboarding-index">03</span>
            <span className="workspace-onboarding-copy"><strong>Suivre vos finances</strong><small>Retrouvez votre journal et vos repères financiers personnels.</small></span>
            <span className="workspace-onboarding-arrow" aria-hidden="true">↗</span>
          </Link>
        </div>
      </section>
    </main></WorkspaceShell>
  );
}
