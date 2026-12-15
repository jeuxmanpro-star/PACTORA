import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSignatureRequestForm } from "./create-request-form";
import { SignaturePad } from "@/components/signatures/signature-pad";
import { SignatureImageStudio } from "@/components/signatures/signature-image-studio";
import { SignatureAssetUploadForm } from "./asset-upload-form";
import { archiveSignatureAssetAction } from "./asset-actions";
import { cancelSignatureRequestAction } from "./request-actions";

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
  const [{ data: versions }, { data: requests, error: requestsError }, { data: assets, error: assetsError }] = await Promise.all([
    supabase.from("document_versions").select("id,document_id,version_number").eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("signature_requests").select("id,document_id,status,created_at,expires_at,signature_signers(display_name,email,status,signing_order)").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(30),
    supabase.from("signature_assets").select("id,asset_type,label,storage_path,byte_size,image_width,image_height,created_at").eq("organization_id", organizationId).eq("status", "ready").order("created_at", { ascending: false }),
  ]);

  const assetCards = await Promise.all((assets ?? []).map(async (asset) => {
    const { data } = await supabase.storage.from("pactora-signature-assets").createSignedUrl(asset.storage_path, 300);
    return { ...asset, signedUrl: data?.signedUrl ?? null };
  }));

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

        <section className="workspace-section signature-asset-library">
          <div className="workspace-section-heading"><div><p className="eyebrow">BIBLIOTHÈQUE PRIVÉE</p><h2>Signatures et tampons enregistrés</h2></div><span>{assetCards.length} actif(s)</span></div>
          {canManage ? <div className="workspace-create"><SignatureAssetUploadForm organizationId={organizationId} /></div> : <p className="team-governance-note">Votre rôle permet de consulter les actifs, mais pas d’en ajouter ou d’en archiver.</p>}
          {assetsError ? <p className="auth-error">Impossible de charger la bibliothèque. Vérifiez la migration de stockage des actifs Pactora Sign.</p> : assetCards.length ? (
            <div className="signature-asset-grid">
              {assetCards.map((asset) => (
                <article className="signature-asset-card" key={asset.id}>
                  <div className="signature-asset-preview">
                    {asset.signedUrl ? <img src={asset.signedUrl} alt={asset.label} /> : <span>Aperçu temporairement indisponible</span>}
                  </div>
                  <div className="signature-asset-copy">
                    <strong>{asset.label}</strong>
                    <span>{asset.asset_type === "stamp" ? "Tampon / cachet" : "Signature"} · {asset.image_width} × {asset.image_height} px</span>
                    <small>{(asset.byte_size / 1024).toFixed(0)} Ko · {new Date(asset.created_at).toLocaleDateString("fr-FR")}</small>
                  </div>
                  {canManage && <form action={archiveSignatureAssetAction}>
                    <input type="hidden" name="organizationId" value={organizationId} />
                    <input type="hidden" name="assetId" value={asset.id} />
                    <button className="quiet-button" type="submit">Archiver</button>
                  </form>}
                </article>
              ))}
            </div>
          ) : <div className="workspace-empty"><h3>Votre bibliothèque est vide.</h3><p>Ajoutez une signature ou un tampon PNG pour le réutiliser dans les prochains documents.</p></div>}
          <p className="team-governance-note">Les actifs archivés restent conservés dans le stockage privé et dans l’historique d’audit. Ils ne sont plus proposés dans la bibliothèque active.</p>
        </section>

        <section className="workspace-section">
          <SignaturePad />
          <div className="signature-image-studio-divider"><SignatureImageStudio /></div>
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
                  {canManage && ["pending", "partially_signed"].includes(request.status) && (
                    <form action={cancelSignatureRequestAction}>
                      <input type="hidden" name="organizationId" value={organizationId} />
                      <input type="hidden" name="requestId" value={request.id} />
                      <button className="quiet-button" type="submit">Annuler la demande</button>
                    </form>
                  )}
                </article>
              ))}
            </div>
          ) : <div className="workspace-empty"><h3>Aucune demande pour le moment.</h3><p>Les demandes créées apparaîtront ici avec leur statut.</p></div>}
        </section>
        <p className="team-governance-note">Le lien d&apos;invitation reste à transmettre manuellement. L&apos;envoi automatique d&apos;e-mails et l&apos;intégration graphique des signatures dans le PDF final restent à terminer.</p>
      </main>
    </WorkspaceShell>
  );
}
