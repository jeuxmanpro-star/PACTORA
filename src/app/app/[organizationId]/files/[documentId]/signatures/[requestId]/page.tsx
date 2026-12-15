import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignatureFinalizationForm } from "@/app/app/[organizationId]/files/signature-finalization-form";
import { SignaturePublicVerificationManager } from "@/app/app/[organizationId]/files/signature-public-verification-manager";
import { SignatureEvidenceVault } from "@/app/app/[organizationId]/files/signature-evidence-vault";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function SignatureRequestPage({
  params,
}: {
  params: Promise<{ organizationId: string; documentId: string; requestId: string }>;
}) {
  const { organizationId, documentId, requestId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  const canManage = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);

  const [{ data: request }, { data: document }, { data: signers }, { data: placements }, { data: finalization }] = await Promise.all([
    supabase.from("signature_requests")
      .select("id,status,document_sha256,completed_at,expires_at")
      .eq("id", requestId)
      .eq("organization_id", organizationId)
      .eq("document_id", documentId)
      .maybeSingle(),
    supabase.from("documents")
      .select("id,title")
      .eq("id", documentId)
      .eq("organization_id", organizationId)
      .maybeSingle(),
    supabase.from("signature_signers")
      .select("id,display_name,email,status,consented_at,signed_at,typed_signature_name")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .order("signing_order", { ascending: true }),
    supabase.from("signature_placements")
      .select("id,signer_id,placement_kind,page_number,required")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .order("page_number", { ascending: true }),
    supabase.from("signature_pdf_finalizations")
      .select("id,status,final_pdf_sha256,byte_size,page_count,placed_graphic_count,ready_at,attempt_number")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .eq("status", "ready")
      .maybeSingle(),
  ]);

  if (!request || !document) notFound();

  const activeVerificationResult = finalization && canManage
    ? await supabase.from("signature_public_verifications")
      .select("id,public_reference,created_at")
      .eq("finalization_id", finalization.id)
      .eq("status", "active")
      .maybeSingle()
    : { data: null };
  const activeVerification = activeVerificationResult.data
    ? {
        id: activeVerificationResult.data.id,
        publicReference: activeVerificationResult.data.public_reference,
        createdAt: activeVerificationResult.data.created_at,
      }
    : null;

  const { data: evidenceVaults } = finalization && canManage
    ? await supabase.from("signature_evidence_vaults")
      .select("id,snapshot_sha256,event_count,signer_count,created_at")
      .eq("finalization_id", finalization.id)
      .order("created_at", { ascending: false })
    : { data: [] };

  const signedCount = (signers ?? []).filter((signer) => signer.status === "signed").length;
  const completed = request.status === "completed" && signedCount === (signers?.length ?? 0);
  const placementsReady = (signers ?? []).length > 0 && (signers ?? []).every((signer) =>
    (placements ?? []).some((placement) => placement.signer_id === signer.id && placement.placement_kind === "signature" && placement.required),
  );
  const downloadHref = `/app/${organizationId}/files/${documentId}/signatures/${requestId}/finalized`;

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="auth-brand" href={`/app/${organizationId}/files`}>
          <span className="wordmark-mark">P</span> PACTORA
        </Link>
        <Link className="quiet-button" href={`/app/${organizationId}/files/${documentId}`}>Retour au document</Link>
      </header>

      <section className="workspace-intro">
        <p className="eyebrow">PACTORA SIGN / DOSSIER DE SIGNATURE</p>
        <h1>{document.title}</h1>
        <p>Demande {request.id} · État : {request.status.replaceAll("_", " ")}</p>
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">PREUVES DES SIGNATAIRES</p><h2>{signedCount}/{signers?.length ?? 0} signature(s) recueillie(s)</h2></div>
        </div>
        <div className="file-list">
          {(signers ?? []).map((signer) => (
            <div className="file-card" key={signer.id}>
              <span className="file-icon">{signer.status === "signed" ? "✓" : "…"}</span>
              <div>
                <h3>{signer.display_name}</h3>
                <p>{signer.email} · {signer.status}</p>
                {signer.signed_at ? <p>Signé le {new Date(signer.signed_at).toLocaleString("fr-FR")}</p> : null}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">PLACEMENTS PDF FIGÉS</p><h2>{placements?.length ?? 0} élément(s) positionné(s)</h2></div>
        </div>
        <p>Les placements sont liés aux signataires et aux actifs privés. Leur modification est bloquée dès que la procédure de signature commence.</p>
        {request.status === "pending" ? <Link className="quiet-button" href={`/app/${organizationId}/files/${documentId}/signatures/${requestId}/placements`}>Ouvrir l&apos;éditeur visuel ↗</Link> : null}
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">DOCUMENT FINAL</p><h2>PDF signé et dossier de preuve</h2></div>
        </div>
        {finalization ? (
          <div className="file-card">
            <span className="file-icon">PDF</span>
            <div>
              <h3>PDF final vérifié</h3>
              <p>{(finalization.byte_size / 1024).toFixed(0)} Ko · {finalization.page_count} page(s) · {finalization.placed_graphic_count} signature(s)/tampon(s)</p>
              <p>SHA-256 : {finalization.final_pdf_sha256}</p>
              {finalization.ready_at ? <p>Finalisé le {new Date(finalization.ready_at).toLocaleString("fr-FR")}</p> : null}
            </div>
            <Link className="file-open" href={downloadHref}>Télécharger le PDF ↗</Link>
          </div>
        ) : completed && placementsReady ? (
          <>
            <p>Tous les signataires ont terminé. Le moteur va vérifier le document source, les actifs, les placements et les preuves avant de produire le PDF final.</p>
            <SignatureFinalizationForm organizationId={organizationId} documentId={documentId} requestId={requestId} />
          </>
        ) : completed ? (
          <div className="workspace-empty">
            <p>La signature est terminée, mais chaque signataire doit d’abord disposer d’un champ de signature obligatoire positionné sur le PDF. L’éditeur de placement visuel reste à intégrer.</p>
          </div>
        ) : (
          <div className="workspace-empty">
            <p>La génération restera verrouillée jusqu&apos;à la signature de tous les participants et la présence de placements valides.</p>
          </div>
        )}
      </section>
      {finalization && canManage ? (
        <SignatureEvidenceVault
          organizationId={organizationId}
          documentId={documentId}
          requestId={requestId}
          finalizationId={finalization.id}
          vaults={evidenceVaults ?? []}
        />
      ) : null}
      {finalization && canManage ? (
        <SignaturePublicVerificationManager
          organizationId={organizationId}
          documentId={documentId}
          requestId={requestId}
          finalizationId={finalization.id}
          activeVerification={activeVerification}
        />
      ) : null}
    </main>
  );
}
