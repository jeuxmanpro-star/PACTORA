import Link from "next/link";
import { notFound,redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { updatePersonalDocumentLifecycleAction } from "../actions";
import { PersonalDocumentVersionUploadForm } from "./version-upload-form";
import { PersonalDocumentSharePanel } from "./share-panel";
import { PersonalDocumentTrashButton } from "./trash-button";
import { PersonalDocumentIntegrityButton } from "./integrity-button";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { PersonalDocumentMetadataForm } from "./metadata-form";

const categoryLabels: Record<string,string> = {
  identity:"Identité",education:"Études",employment:"Emploi",finance:"Finances",
  health_admin:"Administratif santé",housing:"Logement",legal:"Juridique",
  certificate:"Attestation",other:"Autre",
};

export default async function PersonalDocumentDetailPage({params}:{params:Promise<{documentId:string}>}) {
  const {documentId}=await params;
  let supabase;
  try {supabase=await createSupabaseServerClient();} catch {redirect("/auth/sign-in");}
  const {data:auth}=await supabase.auth.getUser();
  if(!auth.user) redirect("/auth/sign-in");
  const [{data:document},{data:versions},{data:events}] = await Promise.all([
    supabase.from("personal_documents").select("id,title,category,description,status,expires_on,created_at,updated_at").eq("id",documentId).eq("owner_user_id",auth.user.id).maybeSingle(),
    supabase.from("personal_document_versions").select("id,version_number,original_filename,mime_type,byte_size,checksum_sha256,created_at").eq("document_id",documentId).eq("owner_user_id",auth.user.id).order("version_number",{ascending:false}),
    supabase.from("personal_document_events").select("id,event_type,metadata,created_at").eq("document_id",documentId).eq("owner_user_id",auth.user.id).order("created_at",{ascending:false}).limit(30),
  ]);
  const versionIds = (versions ?? []).map((version) => version.id);
  const { data: integrityChecks } = versionIds.length
    ? await supabase.from("personal_document_integrity_checks")
        .select("version_id,result,checked_at")
        .eq("owner_user_id", auth.user.id)
        .in("version_id", versionIds)
        .order("checked_at", { ascending: false })
        .limit(200)
    : { data: [] };
  const latestIntegrityByVersion = new Map<string, { result: string; checked_at: string }>();
  for (const check of integrityChecks ?? []) {
    if (!latestIntegrityByVersion.has(check.version_id)) {
      latestIntegrityByVersion.set(check.version_id, { result: check.result, checked_at: check.checked_at });
    }
  }
  if(!document || !["active", "archived"].includes(document.status)) notFound();
  let shares: { id: string; permission: "view" | "download"; expires_at: string; access_count: number; max_access_count: number; revoked_at: string | null; created_at: string }[] = [];
  let shareEvents: { id: string; share_id: string; event_type: string; occurred_at: string }[] = [];
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin.from("personal_document_shares")
      .select("id,permission,expires_at,access_count,max_access_count,revoked_at,created_at")
      .eq("document_id", document.id)
      .eq("owner_user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    shares = data ?? [];
    const { data: events } = await admin.from("personal_document_share_events")
      .select("id,share_id,event_type,occurred_at")
      .eq("document_id", document.id)
      .eq("owner_user_id", auth.user.id)
      .order("occurred_at", { ascending: false })
      .limit(50);
    shareEvents = events ?? [];
  } catch {
    // The vault remains usable if the optional share-management service is unavailable.
  }
  const archived=document.status==="archived";
  return <WorkspaceShell active="personal"><main className="workspace-content">
    <section className="workspace-intro">
      <p className="eyebrow">ESPACE PERSONNEL / {categoryLabels[document.category] ?? "DOCUMENT"}</p>
      <h1>{document.title}</h1>
      <p>{document.description || "Aucune note personnelle."}</p>
    </section>
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">INFORMATIONS DU DOCUMENT</p><h2>Modifier les informations</h2></div></div>
      <PersonalDocumentMetadataForm document={{ id: document.id, title: document.title, category: document.category, description: document.description, expires_on: document.expires_on }} />
    </section>
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">ÉTAT DU DOCUMENT</p><h2>{archived?"Document archivé":"Document actif"}</h2></div><Link className="quiet-button" href="/app/personal">Retour au coffre</Link></div>
      <p>{document.expires_on ? `Date d’expiration : ${new Date(document.expires_on+"T00:00:00").toLocaleDateString("fr-FR")}` : "Aucune date d’expiration renseignée."}</p>
      <form action={updatePersonalDocumentLifecycleAction}><input type="hidden" name="documentId" value={document.id}/><input type="hidden" name="intent" value={archived?"restore":"archive"}/><button className="quiet-button" type="submit">{archived?"Restaurer le document":"Archiver sans supprimer l’historique"}</button></form>
      <PersonalDocumentTrashButton documentId={document.id} />
    </section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Fichiers conservés</h2></div><span>{versions?.length??0} version(s)</span></div>
      {!archived ? <div className="workspace-create"><PersonalDocumentVersionUploadForm documentId={document.id} /></div> : <p>Le document est archivé : restaurez-le pour ajouter une version.</p>}
      {versions?.length?<div className="file-list">{versions.map(v=><div className="file-card" key={v.id}><div><h3>Version {v.version_number} · {v.original_filename}</h3><p>{v.mime_type} · {(v.byte_size/1024).toFixed(0)} Ko · {new Date(v.created_at).toLocaleString("fr-FR")}</p><p className="file-checksum">SHA-256 · <code>{v.checksum_sha256}</code></p><PersonalDocumentIntegrityButton documentId={document.id} versionId={v.id} lastResult={latestIntegrityByVersion.get(v.id)?.result} lastCheckedAt={latestIntegrityByVersion.get(v.id)?.checked_at} /></div><Link className="file-open" href={`/app/personal/${document.id}/versions/${v.id}`}>Télécharger ↗</Link></div>)}</div>:<div className="workspace-empty">Aucune version enregistrée.</div>}
    </section>
    {!archived ? <PersonalDocumentSharePanel documentId={document.id} versions={(versions ?? []).map(v => ({ id: v.id, version_number: v.version_number, original_filename: v.original_filename }))} shares={shares} events={shareEvents} /> : null}
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL PRIVÉ</p><h2>Historique des actions</h2></div></div>{events?.length?<div className="file-list">{events.map(e=><div className="file-card" key={e.id}><div><h3>{e.event_type.replace("document.","").replace("."," ")}</h3><p>{new Date(e.created_at).toLocaleString("fr-FR")}</p></div></div>)}</div>:<p>Aucun événement.</p>}</section>
  </main></WorkspaceShell>;
}
