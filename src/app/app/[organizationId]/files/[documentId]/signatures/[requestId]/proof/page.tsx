import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { signaturePayloadSchema } from "@/lib/signature";
import { PrintProofButton } from "./print-button";
import styles from "./signature-proof.module.css";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
}).format(new Date(value));

const eventLabels: Record<string, string> = {
  "signature.request_created": "Demande créée",
  "signature.signer_invited": "Signataire invité",
  "signature.signer_viewed": "Invitation consultée",
  "signature.signed": "Signature enregistrée",
  "signature.declined": "Signature refusée",
  "signature.revoked": "Invitation révoquée",
  "signature.expired": "Invitation expirée",
  "signature.request_completed": "Demande finalisée",
  "signature.request_cancelled": "Demande annulée",
};

function SignatureMark({ value }: { value: unknown }) {
  const parsed = signaturePayloadSchema.safeParse(value);
  if (!parsed.success) return <span className={styles.muted}>Représentation indisponible</span>;
  if (parsed.data.mode === "typed") return <div className={styles.typedSignature}>{parsed.data.text}</div>;
  return <svg className={styles.signatureSvg} viewBox="0 0 600 150" role="img" aria-label="Signature dessinée">
    {parsed.data.strokes.map((stroke, index) => <polyline
      key={index}
      points={stroke.map((point) => (point.x * 600) + "," + (point.y * 140)).join(" ")}
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />)}
  </svg>;
}

export default async function SignatureProofPage({
  params,
}: {
  params: Promise<{ organizationId: string; documentId: string; requestId: string }>;
}) {
  const { organizationId, documentId, requestId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const { data: request } = await supabase.from("signature_requests")
    .select("id,title,status,document_id,document_version_id,document_sha256,created_at,expires_at,completed_at,consent_text_version")
    .eq("id", requestId)
    .eq("organization_id", organizationId)
    .eq("document_id", documentId)
    .maybeSingle();
  if (!request) notFound();

  const [{ data: signers }, { data: signatures }, { data: events }, { data: document }, { data: version }, { data: organization }] = await Promise.all([
    supabase.from("signature_signers").select("id,signer_order,signer_kind,signer_name,signer_email,status,invited_at,viewed_at,signed_at").eq("request_id", requestId).order("signer_order"),
    supabase.from("electronic_signatures").select("id,signer_id,signer_name_snapshot,signer_email_snapshot,authentication_method,consent_text_version,consented_at,signed_at,document_sha256,signature_payload,signature_payload_sha256").eq("request_id", requestId).order("signed_at"),
    supabase.from("signature_events").select("id,event_type,actor_user_id,details,created_at").eq("request_id", requestId).order("created_at"),
    supabase.from("documents").select("title").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("version_number,original_filename,mime_type,byte_size").eq("id", request.document_version_id).eq("document_id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
  ]);
  if (!document || !version) notFound();

  const signerRows = signers ?? [];
  const signatureRows = signatures ?? [];
  const signatureBySigner = new Map(signatureRows.map((signature) => [signature.signer_id, signature]));
  const completed = request.status === "completed"
    && signerRows.length > 0
    && signerRows.every((signer) => signer.status === "signed")
    && signatureRows.length === signerRows.length
    && signatureRows.every((signature) => signature.document_sha256 === request.document_sha256);

  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href={"/app/" + organizationId + "/files/" + documentId} className={styles.brand}>PACTORA / COFFRE PRIVÉ</Link>
      <PrintProofButton />
    </header>
    <article className={styles.sheet}>
      <p className={styles.eyebrow}>DOSSIER DE PREUVE ÉLECTRONIQUE</p>
      <h1>{request.title}</h1>
      <p className={styles.lead}>{organization?.name ?? "Organisation"} · {document.title}</p>
      <div className={styles.statusLine}>
        <strong className={completed ? styles.complete : styles.pending}>{completed ? "SIGNATURES FINALISÉES" : "DEMANDE NON FINALISÉE"}</strong>
        <span>Créée le {dateLabel(request.created_at)}</span>
      </div>

      <section className={styles.section}>
        <h2>Objet signé</h2>
        <dl className={styles.details}>
          <div><dt>Document source</dt><dd>{version.original_filename}</dd></div>
          <div><dt>Version</dt><dd>V{version.version_number}</dd></div>
          <div><dt>Type</dt><dd>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko</dd></div>
          <div><dt>Empreinte SHA-256</dt><dd className={styles.hash}>{request.document_sha256}</dd></div>
          <div><dt>Consentement</dt><dd>{request.consent_text_version}</dd></div>
          <div><dt>Expiration</dt><dd>{dateLabel(request.expires_at)}</dd></div>
          {request.completed_at && <div><dt>Finalisation</dt><dd>{dateLabel(request.completed_at)}</dd></div>}
        </dl>
      </section>

      <section className={styles.section}>
        <h2>Signataires et preuves individuelles</h2>
        <div className={styles.signerList}>
          {signerRows.map((signer) => {
            const evidence = signatureBySigner.get(signer.id);
            return <div className={styles.signerCard} key={signer.id}>
              <div className={styles.signerHeader}>
                <div><span className={styles.eyebrow}>ÉTAPE {signer.signer_order} · {signer.signer_kind === "internal" ? "INTERNE" : "EXTERNE"}</span><h3>{signer.signer_name}</h3><p>{signer.signer_email}</p></div>
                <strong className={signer.status === "signed" ? styles.complete : styles.pending}>{signer.status === "signed" ? "Signé" : signer.status === "declined" ? "Refusé" : signer.status === "revoked" ? "Révoqué" : signer.status === "expired" ? "Expiré" : "En attente"}</strong>
              </div>
              {evidence ? <div className={styles.evidence}>
                <SignatureMark value={evidence.signature_payload} />
                <dl className={styles.details}>
                  <div><dt>Méthode d&apos;authentification</dt><dd>{evidence.authentication_method === "authenticated_account" ? "Compte authentifié" : "Lien externe à usage unique"}</dd></div>
                  <div><dt>Consentement affirmatif</dt><dd>{dateLabel(evidence.consented_at)} · {evidence.consent_text_version}</dd></div>
                  <div><dt>Signature enregistrée</dt><dd>{dateLabel(evidence.signed_at)}</dd></div>
                  <div><dt>Empreinte de la représentation</dt><dd className={styles.hash}>{evidence.signature_payload_sha256}</dd></div>
                </dl>
              </div> : <p className={styles.muted}>Aucune signature enregistrée pour cette étape.</p>}
            </div>;
          })}
        </div>
      </section>

      <section className={styles.section}>
        <h2>Journal de traçabilité</h2>
        <ol className={styles.timeline}>
          {(events ?? []).map((event) => <li key={event.id}>
            <span>{eventLabels[event.event_type] ?? event.event_type}</span>
            <time>{dateLabel(event.created_at)}</time>
          </li>)}
        </ol>
      </section>

      {completed && <section className={styles.verification}>
        <h2>Vérification publique de l&apos;intégrité</h2>
        <p>La page publique confirme uniquement l&apos;état final, l&apos;empreinte du document et le nombre de signatures. Elle ne divulgue pas les identités ni le contenu du fichier.</p>
        <Link href={"/verify/signature/" + request.id}>Ouvrir la vérification publique ↗</Link>
      </section>}
      <footer className={styles.footer}>PACTORA conserve les éléments de preuve présentés ci-dessus. Ce dossier ne constitue pas un certificat qualifié ni un avis juridique.</footer>
    </article>
  </main>;
}
