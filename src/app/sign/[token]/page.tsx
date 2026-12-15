import { notFound } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashSigningToken, sha256Hex } from "@/lib/signature";
import { SignatureCeremony } from "./signature-ceremony";
import { submitExternalSignatureAction } from "../actions";
import styles from "./signature-ceremony.module.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = {
  title: "Signature sécurisée | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ExternalSignaturePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  let tokenHash: string;
  try {
    tokenHash = hashSigningToken(token);
  } catch {
    notFound();
  }

  const admin = createSupabaseAdminClient();
  const { data: signer } = await admin.from("signature_signers")
    .select("id,request_id,organization_id,signer_kind,signer_name,signer_email,status")
    .eq("access_token_hash", tokenHash)
    .maybeSingle();
  if (!signer || signer.signer_kind !== "external" || !["pending", "viewed"].includes(signer.status)) notFound();

  const { data: request } = await admin.from("signature_requests")
    .select("title,status,expires_at,document_id,document_version_id,document_sha256,organization_id")
    .eq("id", signer.request_id)
    .eq("organization_id", signer.organization_id)
    .maybeSingle();
  if (!request || request.status !== "open" || new Date(request.expires_at).getTime() <= Date.now()) notFound();

  const [{ data: document }, { data: version }, { data: organization }] = await Promise.all([
    admin.from("documents").select("title").eq("id", request.document_id).eq("organization_id", signer.organization_id).maybeSingle(),
    admin.from("document_versions").select("storage_path,original_filename,mime_type,checksum_sha256").eq("id", request.document_version_id).eq("document_id", request.document_id).eq("organization_id", signer.organization_id).maybeSingle(),
    admin.from("organizations").select("name").eq("id", signer.organization_id).maybeSingle(),
  ]);
  if (!document || !version) notFound();

  const { data: sourceFile, error: downloadError } = await admin.storage
    .from("pactora-private-documents")
    .download(version.storage_path);
  if (downloadError || !sourceFile) notFound();
  const sourceDigest = sha256Hex(new Uint8Array(await sourceFile.arrayBuffer()));
  if (sourceDigest !== request.document_sha256 || (version.checksum_sha256 && version.checksum_sha256 !== sourceDigest)) notFound();

  const { data: signedFile, error: signedUrlError } = await admin.storage
    .from("pactora-private-documents")
    .createSignedUrl(version.storage_path, 300, { download: false });
  if (signedUrlError || !signedFile?.signedUrl) notFound();

  return <main className={styles.page}>
    <header className={styles.header}>
      <span className={styles.brand}><span className={styles.brandMark}>P</span> PACTORA</span>
      <span className={styles.headerLabel}>CÉRÉMONIE DE SIGNATURE</span>
    </header>
    <section className={styles.card}>
      <p className={styles.eyebrow}>{organization?.name ?? "Organisation"}</p>
      <h1>{request.title}</h1>
      <p className={styles.description}>Vous êtes invité(e) à signer une version précise d&apos;un document. Vérifiez son contenu avant de confirmer.</p>
      <div className={styles.documentMeta}>
        <div><span>Document</span><strong>{document.title}</strong></div>
        <div><span>Fichier</span><strong>{version.original_filename}</strong></div>
        <div><span>Signataire</span><strong>{signer.signer_name} · {signer.signer_email}</strong></div>
        <div><span>Expiration</span><strong>{new Date(request.expires_at).toLocaleString("fr-FR")}</strong></div>
      </div>
      <SignatureCeremony
        signerMode="external"
        submitAction={submitExternalSignatureAction}
        token={token}
        signerName={signer.signer_name}
        signerEmail={signer.signer_email}
        documentUrl={signedFile.signedUrl}
        documentMimeType={version.mime_type}
        documentFilename={version.original_filename}
      />
      <p className={styles.disclaimer}>La signature dessinée ou saisie ne constitue pas, à elle seule, une vérification officielle de votre identité civile. Cette cérémonie ne délivre pas de signature électronique qualifiée.</p>
    </section>
  </main>;
}
