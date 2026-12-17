import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PersonalVaultAnalyticsChart, type PersonalAnalyticsDatum, type PersonalAnalyticsSeries } from "../analytics-chart";

type DocumentRow = {
  id: string;
  title: string;
  category: string;
  status: string;
  expires_on: string | null;
  created_at: string;
  folder_id: string | null;
};

const categoryNames: Record<string, string> = {
  identity: "Identité", education: "Études", employment: "Emploi", finance: "Finances",
  health_admin: "Administratif santé", housing: "Logement", legal: "Juridique",
  certificate: "Attestations", other: "Autre",
};

function countBy(values: string[], labels?: Record<string, string>): PersonalAnalyticsDatum[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].map(([key, value]) => ({ label: labels?.[key] ?? key, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "fr"));
}

function monthLabel(date: Date) {
  return new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" }).format(date);
}

export default async function PersonalVaultAnalyticsPage() {
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [documentsResult, foldersResult, tagsResult, assignmentsResult] = await Promise.all([
    supabase.from("personal_documents")
      .select("id,title,category,status,expires_on,created_at,folder_id")
      .eq("owner_user_id", auth.user.id)
      .in("status", ["active", "archived", "trashed"])
      .order("created_at", { ascending: false }).range(0, 5000),
    supabase.from("personal_document_folders").select("id,name")
      .eq("owner_user_id", auth.user.id),
    supabase.from("personal_document_tags").select("id,name")
      .eq("owner_user_id", auth.user.id),
    supabase.from("personal_document_tag_assignments").select("document_id,tag_id")
      .eq("owner_user_id", auth.user.id),
  ]);

  const failed = documentsResult.error || foldersResult.error || tagsResult.error || assignmentsResult.error;
  const documentRows = documentsResult.data ?? [];
  const documents = documentRows.slice(0, 5000) as DocumentRow[];
  const truncated = documentRows.length > 5000;
  const active = documents.filter((doc) => doc.status === "active");
  const archived = documents.filter((doc) => doc.status === "archived");
  const trashed = documents.filter((doc) => doc.status === "trashed");
  const today = new Date().toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const in90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const expired = active.filter((doc) => doc.expires_on && doc.expires_on < today).length;
  const expiring30 = active.filter((doc) => doc.expires_on && doc.expires_on >= today && doc.expires_on <= in30).length;
  const withoutDate = active.filter((doc) => !doc.expires_on).length;
  const folders = foldersResult.data ?? [];
  const tags = tagsResult.data ?? [];
  const folderName = new Map<string, string>(folders.map((folder) => [folder.id, folder.name] as const));
  const tagName = new Map<string, string>(tags.map((tag) => [tag.id, tag.name] as const));
  const assignments = assignmentsResult.data ?? [];
  const activeOrArchived = documents.filter((doc) => doc.status === "active" || doc.status === "archived");
  const categoryData = countBy(activeOrArchived.map((doc) => doc.category), categoryNames);
  const folderData = countBy(activeOrArchived.map((doc) => doc.folder_id ? (folderName.get(doc.folder_id) ?? "Dossier indisponible") : "Sans dossier"));
  const reportableDocumentIds = new Set(activeOrArchived.map((doc) => doc.id));
  const tagCounts = new Map<string, number>();
  for (const assignment of assignments) {
    if (reportableDocumentIds.has(assignment.document_id)) {
      const name = tagName.get(assignment.tag_id);
      if (name) tagCounts.set(name, (tagCounts.get(name) ?? 0) + 1);
    }
  }
  const tagData = [...tagCounts.entries()].map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "fr")).slice(0, 8);
  const expiryData = [
    { label: "En retard", value: expired },
    { label: "0–7 jours", value: active.filter((doc) => doc.expires_on && doc.expires_on >= today && doc.expires_on <= in7).length },
    { label: "8–30 jours", value: active.filter((doc) => doc.expires_on && doc.expires_on > in7 && doc.expires_on <= in30).length },
    { label: "31–90 jours", value: active.filter((doc) => doc.expires_on && doc.expires_on > in30 && doc.expires_on <= in90).length },
    { label: "Plus de 90 j", value: active.filter((doc) => doc.expires_on && doc.expires_on > in90).length },
    { label: "Sans échéance", value: withoutDate },
  ];
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + index, 1));
    const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
    return { label: monthLabel(date), value: documents.filter((doc) => {
      const created = new Date(doc.created_at);
      return created >= date && created < next;
    }).length };
  });
  const series: PersonalAnalyticsSeries = {
    lifecycle: [
      { label: "Actifs", value: active.length },
      { label: "Archivés", value: archived.length },
      { label: "Corbeille", value: trashed.length },
    ],
    categories: categoryData,
    expiry: expiryData,
    folders: folderData.slice(0, 10),
    tags: tagData,
    timeline: months,
  };

  return <WorkspaceShell active="personal"><main className="workspace-content">
    <section className="workspace-intro">
      <p className="eyebrow">ESPACE PERSONNEL / ANALYTIQUE</p>
      <h1>Comprendre votre coffre.</h1>
      <p>Une vue de pilotage de vos documents, de leur classement et de leurs échéances. Les indicateurs reflètent les données réellement enregistrées dans votre espace privé.</p>
      <div className="personal-vault-shortcuts">
        <Link className="quiet-button" href="/app/personal">← Retour au coffre</Link>
        <Link className="quiet-button" href="/app/personal/organize">Gérer dossiers et étiquettes ↗</Link>
        <Link className="quiet-button" href="/app/personal/reminders">Centre des rappels ↗</Link>
        <a className="quiet-button" href="/api/personal/analytics/export">Exporter les données CSV ↓</a>
      </div>
    </section>
    {failed ? <p className="auth-error" role="alert">Les statistiques n’ont pas pu être chargées. Réessayez après vérification de la connexion au coffre.</p> : <>
      <section className="personal-analytics-kpis" aria-label="Indicateurs du coffre">
        <article><span>Documents actifs</span><strong>{active.length}</strong><small>Disponibles dans le coffre</small></article>
        <article><span>À renouveler sous 30 jours</span><strong>{expiring30}</strong><small>Échéance proche ou aujourd’hui</small></article>
        <article><span>Déjà expirés</span><strong>{expired}</strong><small>Documents actifs à vérifier</small></article>
        <article><span>Archivés</span><strong>{archived.length}</strong><small>Conservés hors de la liste active</small></article>
        <article><span>Dans la corbeille</span><strong>{trashed.length}</strong><small>Récupérables selon leur délai</small></article>
        <article><span>Sans échéance</span><strong>{withoutDate}</strong><small>Parmi les documents actifs</small></article>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">EXPLORATION</p><h2>Vos données en graphiques</h2></div><span>6 dimensions · 3 styles</span></div>
        <PersonalVaultAnalyticsChart series={series} />
      </section>
      <section className="personal-analytics-insights">
        <article><span>Catégories renseignées</span><strong>{categoryData.length}</strong><small>Documents actifs et archivés</small></article>
        <article><span>Dossiers utilisés</span><strong>{new Set(activeOrArchived.map((doc) => doc.folder_id).filter(Boolean)).size}</strong><small>Sur {folders.length} dossiers créés</small></article>
        <article><span>Étiquettes utilisées</span><strong>{tagCounts.size}</strong><small>Sur {tags.length} étiquettes créées</small></article>
        <article><span>Documents classés</span><strong>{activeOrArchived.filter((doc) => doc.folder_id).length}</strong><small>Avec un dossier attribué</small></article>
      </section>
      {truncated ? <p className="form-hint">Affichage analytique limité aux 5 000 documents les plus récents. Les indicateurs sont calculés sur cet échantillon.</p> : null}
    </>}
  </main></WorkspaceShell>;
}
