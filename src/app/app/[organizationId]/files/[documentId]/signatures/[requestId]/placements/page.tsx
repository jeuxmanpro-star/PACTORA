import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignaturePlacementEditor } from "@/app/app/[organizationId]/files/signature-placement-editor";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function SignaturePlacementPage({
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
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    notFound();
  }

  const [{ data: request }, { data: document }, { data: signers }, { data: assets }, { data: placements }] = await Promise.all([
    supabase.from("signature_requests")
      .select("id,status,document_version_id,document_sha256,expires_at")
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
      .select("id,display_name,email,status,signing_order")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .order("signing_order", { ascending: true }),
    supabase.from("signature_assets")
      .select("id,asset_type,label,storage_path")
      .eq("organization_id", organizationId)
      .eq("status", "ready")
      .order("created_at", { ascending: false }),
    supabase.from("signature_placements")
      .select("id,signer_id,asset_id,placement_kind,page_number,x,y,width,height,rotation_degrees,required")
      .eq("signature_request_id", requestId)
      .eq("organization_id", organizationId)
      .order("page_number", { ascending: true }),
  ]);

  if (!request || !document) notFound();

  const { data: version } = await supabase.from("document_versions")
    .select("id,mime_type,checksum_sha256")
    .eq("id", request.document_version_id)
    .eq("document_id", documentId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!version || version.mime_type !== "application/pdf" || version.checksum_sha256 !== request.document_sha256) {
    notFound();
  }

  const assetCards = await Promise.all((assets ?? []).map(async (asset) => {
    const { data } = await supabase.storage.from("pactora-signature-assets")
      .createSignedUrl(asset.storage_path, 3600);
    return { ...asset, signedUrl: data?.signedUrl ?? null };
  }));

  const initialPlacements = (placements ?? []).map((placement) => ({
    id: placement.id,
    signerId: placement.signer_id,
    assetId: placement.asset_id,
    kind: placement.placement_kind,
    pageNumber: placement.page_number,
    x: Number(placement.x),
    y: Number(placement.y),
    width: Number(placement.width),
    height: Number(placement.height),
    rotationDegrees: placement.rotation_degrees,
    required: placement.required,
  }));
  const canEdit = request.status === "pending"
    && new Date(request.expires_at).getTime() > Date.now()
    && (signers ?? []).every((signer) => signer.status === "pending");

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="auth-brand" href={`/app/${organizationId}/signatures`}><span className="wordmark-mark">P</span> PACTORA</Link>
        <Link className="quiet-button" href={`/app/${organizationId}/files/${documentId}/signatures/${requestId}`}>Retour au dossier</Link>
      </header>
      <section className="workspace-intro">
        <p className="eyebrow">PACTORA SIGN / PLACEMENT PDF</p>
        <h1>{document.title}</h1>
        <p>Placez les champs sur le PDF exact lié à la demande {request.id.slice(0, 8)}.</p>
      </section>
      {canEdit ? (
        assetCards.length && signers?.length ? (
          <SignaturePlacementEditor
            organizationId={organizationId}
            documentId={documentId}
            requestId={requestId}
            sourceUrl={`/app/${organizationId}/files/${documentId}/versions/${version.id}/preview`}
            signers={signers}
            assets={assetCards}
            initialPlacements={initialPlacements}
          />
        ) : <div className="workspace-empty"><p>Ajoutez au moins une signature PNG à la bibliothèque privée et vérifiez les signataires de la demande.</p></div>
      ) : (
        <div className="workspace-empty">
          <h2>Les placements sont verrouillés.</h2>
          <p>Un signataire a déjà ouvert son invitation ou la demande n&apos;est plus en attente. Les champs ne peuvent plus être modifiés pendant la procédure de signature.</p>
        </div>
      )}
    </main>
  );
}
