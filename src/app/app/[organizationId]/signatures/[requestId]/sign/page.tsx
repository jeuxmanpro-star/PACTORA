import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sha256Hex } from "@/lib/signature";
import { SignatureCeremony } from "@/app/sign/[token]/signature-ceremony";
import { submitInternalSignatureAction } from "../../actions";
import styles from "@/app/sign/[token]/signature-ceremony.module.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = {
  title: "Signature interne | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function InternalSignaturePage({
  params,
}: {
  params: Promise<{ organizationId: string; requestId: string }>;
}) {
  const { organizationId, requestId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active") notFound();

  const admin = createSupabaseAdminClient();
  const { data: signer } = await admin.from("signature_signers")
    .select("id,request_id,organization_id,signer_user_id,signer_kind,signer_name,signer_email,status")
    .eq("request_id", requestId)
    .eq("organization_id", organizationId)
    .eq("signer_user_id", auth.user.id)
    .eq("signer_kind", "internal")
    .maybeSingle();
  if (!signer || !["pending", "viewed"].includes(signer.status)) notFound();

  const { data: request } = await admin.from("signature_requests")
    .select("title,status,expires_at,document_id,document_version_id,document_sha256,organization_id")
    .eq("id", requestId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!request || request.status !== "open" || new Date(request.expires_at).getTime() <= Date.now()) notFound();

  const [{ data: document }, { data: version }, { data: organization }] = await Promise.all([
    admin.from("documents").select("title").eq("id", request.document_id).eq("organization_id", organizationId).maybeSingle(),
    admin.from("document_versions").select("storage_path,original_filename,mime_type,checksum_sha256").eq("id", request.document_version_id).eq("document_id", request.document_id).eq("organization_id", organizationId).maybeSingle(),
    admin.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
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
      <span className={styles.headerLabel}>SIGNATURE INTERNE AUTHENTIFIÉE</span>
    </header>
    <section className={styles.card}>
      <p className={styles.eyebrow}>{organization?.name ?? "Organisation"}</p>
      <h1>{request.title}</h1>
      <p className={styles.description}>Vous êtes désigné(e) comme signataire depuis votre compte Pactora. Vérifiez le document et confirmez votre consentement.</p>
      <div className={styles.documentMeta}>
        <div><span>Document</span><strong>{document.title}</strong></div>
        <div><span>Fichier</span><strong>{version.original_filename}</strong></div>
        <div><span>Compte</span><strong>{signer.signer_name} · {signer.signer_email}</strong></div>
        <div><span>Expiration</span><strong>{new Date(request.expires_at).toLocaleString("fr-FR")}</strong></div>
      </div>
      <SignatureCeremony
        signerMode="internal"
        submitAction={submitInternalSignatureAction}
        signerId={signer.id}
        signerName={signer.signer_name}
        signerEmail={signer.signer_email}
        documentUrl={signedFile.signedUrl}
        documentMimeType={version.mime_type}
        documentFilename={version.original_filename}
      />
      <p className={styles.disclaimer}>La session Pactora authentifie le compte attribué, mais ne constitue pas à elle seule une vérification officielle de l&apos;identité civile ni une signature électronique qualifiée.</p>
    </section>
  </main>;
}
