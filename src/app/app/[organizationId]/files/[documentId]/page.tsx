import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DocumentLifecycleActions } from "../document-lifecycle-actions";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions }, { data: organization }, { data: membership }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, created_at, created_by, status, archived_at, folder_name, reference_code, tags").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, checksum_sha256, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (error || !document) notFound();

  const canManage = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const canChangeLifecycle = canManage || document.created_by === auth.user.id;
  const archived = document.status === "archived";

  // Contract evidence is intentionally visible only to managers, matching contract_evidence RLS.
  let linkedContracts: { id: string; contract_number: string; title: string; counterparty_name: string; evidence: { id: string; label: string; created_at: string; obligation_id: string | null }[] }[] = [];
  let linkedContractsError = false;
  if (canManage) {
    const { data: evidenceRows, error: evidenceError } = await supabase
      .from("contract_evidence")
      .select("id, contract_id, obligation_id, label, created_at")
      .eq("organization_id", organizationId)
      .eq("document_id", documentId)
      .order("created_at", { ascending: false });
    if (evidenceError) {
      linkedContractsError = true;
    } else if (evidenceRows?.length) {
      const contractIds = [...new Set(evidenceRows.map((row) => row.contract_id))];
      const { data: contractRows, error: contractsError } = await supabase
        .from("contracts")
        .select("id, contract_number, title, counterparty_name")
        .eq("organization_id", organizationId)
        .in("id", contractIds);
      if (contractsError) {
        linkedContractsError = true;
      } else {
        linkedContracts = (contractRows ?? []).map((contract) => ({
          ...contract,
          evidence: evidenceRows
            .filter((row) => row.contract_id === contract.id)
            .map((row) => ({ id: row.id, label: row.label, created_at: row.created_at, obligation_id: row.obligation_id })),
        }));
      }
    }
  }

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}/files`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versions?.length ?? 0} version(s)</p>
      <p>{document.folder_name ?? "Sans dossier"}{document.reference_code ? ` · Réf. ${document.reference_code}` : ""}</p>
      {document.tags?.length > 0 && <p>Étiquettes : {document.tags.join(" · ")}</p>
      }
      {archived && <p className="team-governance-note">Ce document est archivé depuis le {document.archived_at ? new Date(document.archived_at).toLocaleDateString("fr-FR") : "une date inconnue"}. Les versions sont conservées, mais leurs téléchargements sont suspendus.</p>}
      {!archived && <p>Document actif · versions immuables · empreintes SHA-256 conservées.</p>}
      {canChangeLifecycle && <DocumentLifecycleActions organizationId={organizationId} documentId={documentId} archived={archived} />}
    </section>
    {canManage && <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">DOSSIERS LIÉS</p><h2>Contrats utilisant ce document</h2></div><span>{linkedContracts.reduce((total, contract) => total + contract.evidence.length, 0)} référence(s)</span></div>
      {linkedContractsError ? <p className="team-governance-note">Les références contractuelles ne peuvent pas être chargées pour le moment.</p> : linkedContracts.length ? <div className="file-list">{linkedContracts.map((contract) => <article className="file-card" key={contract.id}><span className="file-icon">CTR</span><div><h3>{contract.contract_number} · {contract.title}</h3><p>{contract.counterparty_name}</p>{contract.evidence.map((item) => <p key={item.id}>{item.label} · {new Date(item.created_at).toLocaleDateString("fr-FR")}{item.obligation_id ? " · preuve d’une obligation" : " · preuve générale du contrat"}</p>)}</div><Link className="file-open" href={`/app/${organizationId}/contracts/${contract.id}`}>Ouvrir le contrat ↗</Link></article>)}</div> : <div className="workspace-empty"><p>Ce document n’est actuellement référencé dans aucun contrat.</p><p>Les responsables peuvent l’ajouter comme preuve depuis le dossier contractuel concerné.</p></div>}
    </section>}
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p>{version.checksum_sha256 && <p className="file-checksum">SHA-256 · <code>{version.checksum_sha256}</code></p>}</div>{archived ? <span className="file-open" aria-label="Téléchargement suspendu">Suspendu</span> : <Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link>}</div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>
  </main>;
}
