import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { StampEvidenceVerifier } from "./stamp-evidence-verifier";
import { DocumentEvidenceTimeline } from "./document-evidence-timeline";
import { PactDocumentEditorLoader } from "./pact-document-editor-loader";
import { DocumentFilePreview } from "../document-file-preview";
import { RestoreDocxVersionButton } from "./restore-docx-version-button";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions }, { data: organization }, { data: stampApplications }, { data: membership }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, created_at").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, checksum_sha256, restored_from_version_id, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("document_stamp_applications")
      .select("id, source_version_id, output_version_id, source_checksum_sha256, output_checksum_sha256, placement_count, placements, created_by, created_at")
      .eq("document_id", documentId).eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (error || !document) notFound();

  const canViewTimeline = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const { data: timelineEvents } = canViewTimeline
    ? await supabase.rpc("get_document_evidence_timeline", {
        target_organization_id: organizationId,
        target_document_id: documentId,
        target_limit: 100,
      })
    : { data: [] };

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}/files`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versions?.length ?? 0} version(s)</p>{versions?.[0]?.mime_type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && <div className="workspace-actions"><Link className="button-primary" href={`/app/${organizationId}/word-studio?documentId=${documentId}&versionId=${versions[0].id}`}>Ouvrir et modifier dans Word ↗</Link></div>}</section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p>{version.checksum_sha256 && <p className="file-checksum">SHA-256 · <code>{version.checksum_sha256}</code></p>}{version.restored_from_version_id && <p className="file-checksum">Restaurée depuis la version {versions?.find((item) => item.id === version.restored_from_version_id)?.version_number ?? "historique"} · copie indépendante</p>}</div><div className="flex flex-wrap gap-2"><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link>{version.mime_type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && <Link className="file-open" href={`/app/${organizationId}/word-studio?documentId=${documentId}&versionId=${version.id}`}>Ouvrir dans Word ↗</Link>}{version.id !== versions?.[0]?.id && version.mime_type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && versions?.[0]?.mime_type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && membership?.status === "active" && membership.role !== "viewer" && <RestoreDocxVersionButton organizationId={organizationId} documentId={documentId} sourceVersionId={version.id} latestVersionId={versions[0].id} sourceVersionNumber={version.version_number} />}</div></div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>
    {versions?.[0] && <DocumentFilePreview organizationId={organizationId} documentId={documentId} versionId={versions[0].id} filename={versions[0].original_filename} mimeType={versions[0].mime_type} byteSize={versions[0].byte_size} />}
    {versions?.some((version) => version.mime_type === "application/vnd.pactora.document") && <div className="document-export-actions"><Link className="quiet-button" href={`/api/organizations/${organizationId}/documents/pact/${documentId}/docx`} prefetch={false}>Exporter le contenu Word (.docx) ↓</Link><p className="team-governance-note">L’export Word conserve les textes, tableaux et images dans un document modifiable. La disposition absolue du canevas est réorganisée en paragraphes Word.</p></div>}
    {versions?.some((version) => version.mime_type === "application/vnd.pactora.document") && <PactDocumentEditorLoader organizationId={organizationId} documentId={documentId} />}

    {canViewTimeline && <section className="workspace-section">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">REGISTRE DE PREUVES</p><h2>Chronologie documentaire</h2><p>Versions, cachetages, contrats et pièces commerciales liés à ce document.</p></div>
        <span className="quiet-button">{timelineEvents?.length ?? 0} événement(s)</span>
      </div>
      <DocumentEvidenceTimeline events={(timelineEvents ?? []) as Array<{ event_id: string; event_type: string; occurred_at: string; actor_user_id: string | null; title: string; description: string; metadata: Record<string, unknown> }>} />
    </section>}

    <section className="workspace-section">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">TRAÇABILITÉ DOCUMENTAIRE</p><h2>Preuves d’apposition des cachets</h2></div>
        <span className="quiet-button">{stampApplications?.length ?? 0} opération(s)</span>
      </div>
      {stampApplications?.length ? <div className="file-list">
        {stampApplications.map((application) => {
          const placements = (Array.isArray(application.placements) ? application.placements : []) as Array<{
            stamp_id: string; stamp_name: string; stamp_sha256: string;
            page_number: number; x: number; y: number; width: number; height: number; rotation: number;
          }>;
          return <article className="file-card" key={application.id}>
            <span className="file-icon">PDF</span>
            <div>
              <h3>{application.placement_count} cachet(s) · {new Date(application.created_at).toLocaleString("fr-FR")}</h3>
              <p>Version source : <Link href={`/app/${organizationId}/files/${documentId}/versions/${application.source_version_id}`}>{application.source_version_id.slice(0, 8)}</Link> · Version produite : <Link href={`/app/${organizationId}/files/${documentId}/versions/${application.output_version_id}`}>{application.output_version_id.slice(0, 8)}</Link></p>
              <p className="file-checksum">SHA-256 source · <code>{application.source_checksum_sha256}</code></p>
              <p className="file-checksum">SHA-256 résultat · <code>{application.output_checksum_sha256}</code></p>
              <ul className="stamp-evidence-placements">
                {placements.map((placement, index) => <li key={placement.stamp_id + "-" + index}>
                  <strong>{placement.stamp_name}</strong> · page {placement.page_number} · X {Math.round(placement.x * 100)} % · Y {Math.round(placement.y * 100)} % · {Math.round(placement.width * 100)} × {Math.round(placement.height * 100)} % · rotation {placement.rotation}°
                  <small>Empreinte du cachet : {placement.stamp_sha256}</small>
                </li>)}
              </ul>
              <p>Enregistré par le compte {application.created_by.slice(0, 8)} · preuve immuable.</p>
              <StampEvidenceVerifier organizationId={organizationId} documentId={documentId} applicationId={application.id} />
            </div>
          </article>;
        })}
      </div> : <div className="workspace-empty"><p>Aucune apposition enregistrée pour ce document.</p></div>}
    </section>
  </main>;
}
