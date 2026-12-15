import { notFound } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import styles from "./verification.module.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = {
  title: "Vérification de signature | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublicSignatureVerificationPage({
  params,
}: {
  params: Promise<{ requestId: string }>;
}) {
  const { requestId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) notFound();

  const admin = createSupabaseAdminClient();
  const { data: request } = await admin.from("signature_requests")
    .select("id,status,document_sha256,completed_at")
    .eq("id", requestId)
    .maybeSingle();
  if (!request || request.status !== "completed" || !request.completed_at) notFound();

  const [{ data: signers }, { data: signatures }] = await Promise.all([
    admin.from("signature_signers").select("id,status").eq("request_id", requestId),
    admin.from("electronic_signatures").select("id,document_sha256").eq("request_id", requestId),
  ]);
  const signerRows = signers ?? [];
  const signatureRows = signatures ?? [];
  const valid = signerRows.length > 0
    && signerRows.every((signer) => signer.status === "signed")
    && signatureRows.length === signerRows.length
    && signatureRows.every((signature) => signature.document_sha256 === request.document_sha256);
  if (!valid) notFound();

  return <main className={styles.page}>
    <article className={styles.card}>
      <span className={styles.mark}>P</span>
      <p className={styles.eyebrow}>VÉRIFICATION D&apos;INTÉGRITÉ</p>
      <h1>Intégrité des preuves confirmée</h1>
      <p className={styles.lead}>Les données de preuve enregistrées par PACTORA confirment que toutes les étapes de signature de cette demande sont finalisées et rattachées à la même empreinte de document.</p>
      <div className={styles.status}><span /> Demande finalisée</div>
      <dl className={styles.details}>
        <div><dt>Identifiant de vérification</dt><dd>{request.id}</dd></div>
        <div><dt>Date de finalisation (UTC)</dt><dd>{new Date(request.completed_at).toLocaleString("fr-FR", { timeZone: "UTC" })}</dd></div>
        <div><dt>Signatures enregistrées</dt><dd>{signatureRows.length}</dd></div>
        <div><dt>Empreinte SHA-256 du document</dt><dd className={styles.hash}>{request.document_sha256}</dd></div>
      </dl>
      <p className={styles.disclaimer}>Cette page vérifie la cohérence des preuves conservées par PACTORA. Elle ne constitue pas un certificat qualifié, une vérification d&apos;identité civile ou une validation juridique indépendante.</p>
    </article>
  </main>;
}
