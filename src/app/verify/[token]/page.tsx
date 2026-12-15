import { createHash } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  hashPublicVerificationToken,
  isPublicVerificationToken,
} from "@/lib/signature-public-verification";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = {
  title: "Vérification de document | PACTORA",
  robots: { index: false, follow: false },
};

export default async function PublicSignatureVerificationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!isPublicVerificationToken(token)) notFound();

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return <VerificationUnavailable />;
  }

  const tokenSha256 = hashPublicVerificationToken(token);
  const { data: verification, error: verificationError } = await admin
    .from("signature_public_verifications")
    .select("id,finalization_id,created_at")
    .eq("token_sha256", tokenSha256)
    .eq("status", "active")
    .maybeSingle();

  if (verificationError || !verification) notFound();

  const { data: finalization, error: finalizationError } = await admin
    .from("signature_pdf_finalizations")
    .select("id,organization_id,document_id,signature_request_id,storage_path,source_document_sha256,final_pdf_sha256,evidence_sha256,byte_size,page_count,placed_graphic_count,ready_at,status")
    .eq("id", verification.finalization_id)
    .eq("status", "ready")
    .maybeSingle();

  if (finalizationError || !finalization) notFound();

  const { data: document } = await admin.from("documents")
    .select("title")
    .eq("id", finalization.document_id)
    .eq("organization_id", finalization.organization_id)
    .maybeSingle();

  const { data: blob, error: downloadError } = await admin.storage
    .from("pactora-finalized-signatures")
    .download(finalization.storage_path);

  let integrity: "verified" | "mismatch" | "unavailable" = "unavailable";
  if (!downloadError && blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    integrity = digest === finalization.final_pdf_sha256
      && bytes.byteLength === finalization.byte_size
      ? "verified"
      : "mismatch";
  }

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="auth-brand" href="/"><span className="wordmark-mark">P</span> PACTORA</Link>
        <span className="team-governance-note">Vérification publique</span>
      </header>
      <section className="workspace-intro">
        <p className="eyebrow">PACTORA SIGN / CONTRÔLE D’INTÉGRITÉ</p>
        <h1>Vérification du document</h1>
        <p>Cette page contrôle les octets du PDF final conservé dans le stockage privé de Pactora.</p>
      </section>
      <section className="workspace-section">
        {integrity === "verified" ? (
          <div className="workspace-section-heading">
            <div><p className="eyebrow">RÉSULTAT DU CONTRÔLE</p><h2>Intégrité confirmée</h2></div>
            <span className="status-pill status-paid">SHA-256 conforme</span>
          </div>
        ) : (
          <div className="workspace-section-heading">
            <div><p className="eyebrow">RÉSULTAT DU CONTRÔLE</p><h2>{integrity === "mismatch" ? "Échec du contrôle d’intégrité" : "Vérification indisponible"}</h2></div>
            <span className="status-pill status-overdue">{integrity === "mismatch" ? "Empreinte différente" : "Non vérifié"}</span>
          </div>
        )}
        <div className="file-list">
          <div className="file-card"><div><h3>Document</h3><p>{document?.title ?? "Document Pactora Sign"}</p></div></div>
          <div className="file-card"><div><h3>PDF final SHA-256</h3><p className="verification-digest">{finalization.final_pdf_sha256}</p></div></div>
          <div className="file-card"><div><h3>Document source SHA-256</h3><p className="verification-digest">{finalization.source_document_sha256}</p></div></div>
          <div className="file-card"><div><h3>Dossier de preuve SHA-256</h3><p className="verification-digest">{finalization.evidence_sha256}</p></div></div>
          <div className="file-card"><div><h3>Caractéristiques</h3><p>{(finalization.byte_size / 1024).toFixed(0)} Ko · {finalization.page_count} page(s) · {finalization.placed_graphic_count} élément(s) graphique(s)</p></div></div>
          <div className="file-card"><div><h3>Finalisation</h3><p>{finalization.ready_at ? new Date(finalization.ready_at).toLocaleString("fr-FR", { timeZone: "UTC" }) + " UTC" : "Date indisponible"}</p></div></div>
        </div>
        <p className="team-governance-note">Le contrôle confirme uniquement que les octets téléchargés depuis le stockage Pactora correspondent à l’empreinte SHA-256 enregistrée lors de la finalisation. Il ne certifie pas l’identité des signataires, leur capacité juridique, leur intention, ni le statut de signature électronique qualifiée. Le lien public peut être révoqué par un gestionnaire de l’organisation.</p>
      </section>
      <footer className="team-governance-note">Référence de vérification : {verification.id}</footer>
    </main>
  );
}

function VerificationUnavailable() {
  return (
    <main className="workspace-shell">
      <section className="workspace-section">
        <h1>Vérification temporairement indisponible</h1>
        <p>Le service de vérification n’est pas configuré. Réessayez plus tard.</p>
      </section>
    </main>
  );
}
