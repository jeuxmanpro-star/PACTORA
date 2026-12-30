import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSignatureEnvelopeForm } from "./create-signature-envelope-form";
import { GenerateSignatureCertificateForm } from "./generate-signature-certificate-form";
import { GenerateSignedDocumentForm } from "./generate-signed-document-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pactora Sign | PACTORA", robots: { index: false, follow: false } };

export default async function OrganizationSignPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) notFound();
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();
  const { data: documents } = await supabase.from("documents")
    .select("id,title,document_type")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(100);
  const documentIds = (documents ?? []).map((document) => document.id);
  const { data: pdfVersions } = documentIds.length
    ? await supabase.from("document_versions")
        .select("id,document_id,version_number,original_filename,byte_size,checksum_sha256,created_at")
        .eq("organization_id", organizationId)
        .in("document_id", documentIds)
        .eq("mime_type", "application/pdf")
        .not("checksum_sha256", "is", null)
        .order("version_number", { ascending: false })
    : { data: [] };
  const signableDocuments = (documents ?? []).map((document) => ({
    id: document.id,
    title: document.title,
    documentType: document.document_type,
    versions: (pdfVersions ?? []).filter((version) => version.document_id === document.id).map((version) => ({
      id: version.id,
      versionNumber: version.version_number,
      filename: version.original_filename,
      byteSize: version.byte_size,
      checksum: version.checksum_sha256,
      createdAt: version.created_at,
    })),
  })).filter((document) => document.versions.length > 0);
  const { data: envelopes } = await supabase.from("signature_envelopes")
    .select("id,title,status,completed_at,document_id,document_version_id")
    .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(50);
  const { data: artifacts } = await supabase.from("signature_artifacts")
    .select("id,envelope_id,artifact_type,checksum_sha256,generated_at")
    .eq("organization_id", organizationId);
  const { data: locusEvidence } = await supabase.from("signature_location_evidence")
    .select("id,envelope_id,participant_id,latitude,longitude,accuracy_meters,captured_at,recorded_at")
    .eq("organization_id", organizationId).order("recorded_at", { ascending: false }).limit(20);
  const { data: delegations } = await supabase.from("signature_delegations")
    .select("id,envelope_id,delegator_name,delegator_email,delegate_name,delegate_email,reason,delegated_at")
    .eq("organization_id", organizationId).order("delegated_at", { ascending: false }).limit(30);
  const certificateByEnvelope = new Map((artifacts ?? []).filter((artifact) => artifact.artifact_type === "evidence_certificate").map((artifact) => [artifact.envelope_id, artifact]));
  const signedDocumentByEnvelope = new Map((artifacts ?? []).filter((artifact) => artifact.artifact_type === "signed_document").map((artifact) => [artifact.envelope_id, artifact]));
  return (
    <WorkspaceShell organizationId={organizationId} active="sign" canManageFinance>
    <main className="workspace-content">
      <header className="workspace-page-header"><p className="eyebrow">PACTORA SIGN</p><h1>Circuits de signature</h1><p>Préparez un circuit rattaché à une version documentaire précise et partagez les liens individuels.</p></header>
      <section className="workspace-panel"><h2>Nouveau circuit</h2><CreateSignatureEnvelopeForm organizationId={organizationId} documents={signableDocuments} /></section>
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE DES CIRCUITS</p><h2>Signatures et certificats</h2></div></div>{envelopes?.length ? <div className="file-list">{envelopes.map((envelope) => {
          const certificate = certificateByEnvelope.get(envelope.id);
          const signedDocument = signedDocumentByEnvelope.get(envelope.id);
          return <article className="file-card" key={envelope.id}><div>
            <h3>{envelope.title}</h3>
            <p>État : {envelope.status} · Circuit {envelope.id.slice(0, 8)}</p>
            {envelope.completed_at && <p>Terminé le {new Date(envelope.completed_at).toLocaleString("fr-FR")}</p>}
            {signedDocument ? <><p className="file-checksum">PDF signé SHA-256 · <code>{signedDocument.checksum_sha256}</code></p><Link className="file-open" href={"/app/" + organizationId + "/sign/" + envelope.id + "/signed-document"}>Télécharger le PDF signé ↗</Link></> : envelope.status === "completed" ? <GenerateSignedDocumentForm organizationId={organizationId} envelopeId={envelope.id} /> : <p className="auth-copy">En attente de toutes les signatures manuscrites.</p>}
            {certificate ? <><p className="file-checksum">Certificat SHA-256 · <code>{certificate.checksum_sha256}</code></p><Link className="file-open" href={"/app/" + organizationId + "/sign/" + envelope.id + "/certificate"}>Télécharger le certificat de preuve ↗</Link></> : envelope.status === "completed" ? <GenerateSignatureCertificateForm organizationId={organizationId} envelopeId={envelope.id} /> : null}
          </div></article>;
        })}</div> : <div className="workspace-empty"><p>Aucun circuit enregistré.</p></div>}</section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">LOCUS · PREUVES DE LIEU</p><h2>Captures consenties</h2></div></div>
        <p className="auth-copy">Ces coordonnées ont été partagées volontairement par le signataire depuis son navigateur. Elles ne prouvent ni son identité ni sa présence physique.</p>
        {locusEvidence?.length ? <div className="file-list">{locusEvidence.map((evidence) => (
          <article className="file-card" key={evidence.id}>
            <div>
              <h3>Circuit {evidence.envelope_id.slice(0, 8)} · participant {evidence.participant_id.slice(0, 8)}</h3>
              <p>Latitude {Number(evidence.latitude).toFixed(6)} · longitude {Number(evidence.longitude).toFixed(6)}</p>
              <p>Précision annoncée ±{Math.round(Number(evidence.accuracy_meters))} m · capturé le {new Date(evidence.captured_at).toLocaleString("fr-FR")}</p>
              <p className="auth-copy">Enregistré côté serveur le {new Date(evidence.recorded_at).toLocaleString("fr-FR")}</p>
            </div>
          </article>
        ))}</div> : <div className="workspace-empty"><p>Aucune preuve LOCUS consentie n’a été enregistrée.</p></div>}
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">RELAY · DÉLÉGATIONS</p><h2>Historique des transferts</h2></div></div>
        {delegations?.length ? <div className="file-list">{delegations.map((delegation) => (
          <article className="file-card" key={delegation.id}>
            <div>
              <h3>{delegation.delegator_name} → {delegation.delegate_name}</h3>
              <p>{delegation.delegator_email} → {delegation.delegate_email}</p>
              <p>Motif : {delegation.reason}</p>
              <p className="auth-copy">Circuit {delegation.envelope_id.slice(0, 8)} · {new Date(delegation.delegated_at).toLocaleString("fr-FR")}</p>
            </div>
          </article>
        ))}</div> : <div className="workspace-empty"><p>Aucune délégation enregistrée.</p></div>}
        <p className="auth-copy">Le nom et l’adresse du délégataire sont déclarés par le détenteur du lien initial ; aucune vérification d’identité ni validation e-mail automatique n’est effectuée.</p>
      </section>
      <p className="auth-copy">Les invitations sont actuellement à transmettre manuellement. Le certificat technique conserve les empreintes et événements ; il ne constitue pas une signature qualifiée.</p>
      <Link href={`/app/${organizationId}/files`}>Retour au coffre documentaire</Link>
    </main>
    </WorkspaceShell>
  );
}
