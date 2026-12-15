import Link from "next/link";
import { notFound } from "next/navigation";
import { PdfIntegrityCheck } from "@/app/verify/[token]/pdf-integrity-check";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isPublicVerificationToken } from "@/lib/signature-public-verification";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = {
  title: "Vérification de document | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type VerificationRecord = {
  verification_id: string;
  public_reference: string;
  final_pdf_sha256: string;
  source_document_sha256: string;
  evidence_sha256: string;
  byte_size: number;
  page_count: number;
  placed_graphic_count: number;
  signer_count: number;
  completed_at: string;
  finalized_at: string;
};

export default async function PublicSignatureVerificationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!isPublicVerificationToken(token)) notFound();

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return <VerificationUnavailable />;
  }

  const { data, error } = await supabase.rpc("resolve_signature_public_verification", {
    raw_token: token,
  });
  const verification = data as VerificationRecord | null;
  if (error || !verification) notFound();

  let integrity: "verified" | "mismatch" | "unavailable" = "unavailable";
  try {
    const admin = createSupabaseAdminClient();
    const { data: finalization } = await admin.from("signature_pdf_finalizations")
      .select("storage_path")
      .eq("id", verification.verification_id)
      .maybeSingle();
    if (finalization?.storage_path) {
      const { data: blob, error: downloadError } = await admin.storage
        .from("pactora-finalized-signatures")
        .download(finalization.storage_path);
      if (!downloadError && blob) {
        const { createHash } = await import("node:crypto");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const digest = createHash("sha256").update(bytes).digest("hex");
        integrity = digest === verification.final_pdf_sha256 && bytes.byteLength === verification.byte_size
          ? "verified"
          : "mismatch";
      }
    }
  } catch {
    integrity = "unavailable";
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
        <p>Référence publique : {verification.public_reference}</p>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">RÉSULTAT DU CONTRÔLE SERVEUR</p><h2>{integrity === "verified" ? "Intégrité confirmée" : integrity === "mismatch" ? "Échec du contrôle d’intégrité" : "Vérification temporairement indisponible"}</h2></div>
          <span className={integrity === "verified" ? "status-pill status-paid" : "status-pill status-overdue"}>
            {integrity === "verified" ? "SHA-256 conforme" : integrity === "mismatch" ? "Empreinte différente" : "Non vérifié"}
          </span>
        </div>
        <div className="file-list">
          <div className="file-card"><div><h3>Empreinte du PDF final</h3><p className="verification-digest">{verification.final_pdf_sha256}</p></div></div>
          <div className="file-card"><div><h3>Empreinte du document source</h3><p className="verification-digest">{verification.source_document_sha256}</p></div></div>
          <div className="file-card"><div><h3>Empreinte du dossier de preuve intégré</h3><p className="verification-digest">{verification.evidence_sha256}</p></div></div>
          <div className="file-card"><div><h3>Caractéristiques techniques</h3><p>{(verification.byte_size / 1024).toFixed(0)} Ko · {verification.page_count} page(s) · {verification.placed_graphic_count} élément(s) graphique(s) · {verification.signer_count} signataire(s)</p></div></div>
          <div className="file-card"><div><h3>Dates de référence</h3><p>Signatures terminées : {new Date(verification.completed_at).toLocaleString("fr-FR", { timeZone: "UTC" })} UTC</p><p>PDF finalisé : {new Date(verification.finalized_at).toLocaleString("fr-FR", { timeZone: "UTC" })} UTC</p></div></div>
        </div>
      </section>
      <PdfIntegrityCheck expectedDigest={verification.final_pdf_sha256} />
      <section className="workspace-section">
        <p className="team-governance-note">
          Ce contrôle confirme que les octets conservés par Pactora correspondent à l’empreinte enregistrée. Le contrôle local permet de comparer un fichier remis séparément, sans le téléverser. Cela ne certifie pas l’identité, la capacité juridique ou l’intention des signataires, et ne constitue pas une signature électronique qualifiée ni un horodatage externe qualifié.
        </p>
      </section>
      <footer className="team-governance-note">Référence : {verification.public_reference} · Vérification sans divulgation des identités ou coordonnées des signataires.</footer>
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
