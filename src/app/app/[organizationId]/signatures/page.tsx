import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSignatureRequestForm } from "./create-request-form";
import { SignaturePad } from "@/components/signatures/signature-pad";
import { SignatureImageStudio } from "@/components/signatures/signature-image-studio";
import { SignatureAssetLibrary } from "@/components/signatures/signature-asset-library";

export default async function SignatureWorkspacePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }, { data: documents, error: documentsError }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("documents").select("id,title").eq("organization_id", organizationId).eq("status", "active").is("archived_at", null).order("updated_at", { ascending: false }),
  ]);

  if (!organization || membership?.status !== "active") redirect("/app");
  const canManage = ["owner", "admin", "manager"].includes(membership.role);
  const [{ data: versions }, { data: requests, error: requestsError }] = await Promise.all([
    supabase.from("document_versions").select("id,document_id,version_number").eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("signature_requests").select("id,document_id,status,created_at,expires_at,signature_signers(display_name,email,status,signing_order)").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(30),
  ]);

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={organization.name}
      active="files"
      canViewAudit={["owner", "admin"].includes(membership.role)}
      canManageTeam={["owner", "admin"].includes(membership.role)}
      canManageFinance={canManage}
    >
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">{organization.name} / PACTORA SIGN</p>
          <h1>Signature électronique.</h1>
          <p>Créez une demande liée à une version immuable de document, transmettez un lien privé au signataire et conservez les événements de signature.</p>
          <div className="workspace-actions">
            <Link className="quiet-button" href={`/app/${organizationId}/files`}>Ouvrir le coffre documentaire</Link>
          </div>
        </section>

        {canManage ? (
          <section className="workspace-section">
            <div className="workspace-section-heading"><div><p className="eyebrow">NOUVELLE DEMANDE</p><h2>Faire signer un document</h2></div></div>
            {documentsError ? <p className="auth-error">Impossible de charger les documents disponibles.</p> : documents?.length ? (
              <CreateSignatureRequestForm organizationId={organizationId} documents={documents} versions={versions ?? []} />
            ) : <div className="workspace-empty"><h3>Aucun document disponible.</h3><p>Ajoutez d&apos;abord un document actif au coffre privé.</p></div>}
          </section>
        ) : (
          <section className="workspace-section"><p className="team-governance-note">Votre rôle permet de consulter les demandes, mais pas d&apos;en créer.</p></section>
        )}

        <section className="workspace-section">
          <SignaturePad />
          <div className="signature-studio-separator"><SignatureImageStudio /></div>
          <div className="signature-studio-separator"><SignatureAssetLibrary organizationId={organizationId} /></div>
        </section>

        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">SUIVI ET TRAÇABILITÉ</p><h2>Demandes récentes</h2></div><span>{requests?.length ?? 0}</span></div>
          {requestsError ? <p className="auth-error">Impossible de charger les demandes de signature.</p> : requests?.length ? (
            <div className="file-list">
              {requests.map((request) => (
                <article className="file-card" key={request.id}>
                  <span className="file-icon">SIGN</span>
                  <div>
                    <h3>{request.signature_signers?.[0]?.display_name ?? "Signataire"}</h3>
                    <p>{request.signature_signers?.[0]?.email ?? "E-mail indisponible"} · {request.status.replaceAll("_", " ")} · Expire le {new Date(request.expires_at).toLocaleDateString("fr-FR")}</p>
                    <p>Créée le {new Date(request.created_at).toLocaleString("fr-FR")}</p>
                  </div>
                </article>
              ))}
            </div>
          ) : <div className="workspace-empty"><h3>Aucune demande pour le moment.</h3><p>Les demandes créées apparaîtront ici avec leur statut.</p></div>}
        </section>
        <p className="team-governance-note">Limite actuelle : le lien est généré pour transmission manuelle. L&apos;envoi automatique d&apos;e-mails, la signature graphique dans le PDF final et le dossier de preuve exportable restent des étapes distinctes à terminer.</p>
      </main>
    </WorkspaceShell>
  );
}
