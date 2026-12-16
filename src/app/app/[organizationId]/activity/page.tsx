import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { presentAuditEvent } from "@/lib/audit";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";

const PAGE_SIZE = 50;

type AuditPageProps = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ page?: string }>;
};

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default async function AuditActivityPage({ params, searchParams }: AuditPageProps) {
  const [{ organizationId }, query] = await Promise.all([params, searchParams]);
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  // The database independently enforces the same owner/admin restriction via RLS.
  if (!membership || membership.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    notFound();
  }

  const { data: organization } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("id", organizationId)
    .maybeSingle();
  if (!organization) notFound();

  const requestedPage = Number.parseInt(query.page ?? "1", 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100_000 ? requestedPage : 1;
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const { data: events, count, error } = await supabase
    .from("audit_logs")
    .select("id, action, entity_type, created_at", { count: "exact" })
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (page > pageCount) {
    redirect(`/app/${organizationId}/activity?page=${pageCount}`);
  }

  const currentEvents = events ?? [];
  const categoryCounts = currentEvents.reduce(
    (counts, event) => {
      const presentation = presentAuditEvent(event.action, event.entity_type);
      counts[presentation.category] += 1;
      return counts;
    },
    { documents: 0, commercial: 0, team: 0, system: 0 },
  );

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="activity" canViewAudit canManageTeam canManageFinance>
      <main className="workspace-content audit-page">
        <section className="workspace-intro audit-intro operations-hero" data-glass-host><GlassLayer material="clear" blur={0.16}/>
          <p className="eyebrow">{organization.name} / GOUVERNANCE</p>
          <h1>Journal d’activité.</h1>
          <p>Une chronologie des opérations importantes de votre organisation, réservée aux propriétaires et administrateurs.</p>
        </section>

        <section className="workspace-section audit-overview" data-glass-host aria-label="Synthèse du journal"><GlassLayer material="clear" blur={0.18}/>
          <div className="audit-total-card" data-glass-host><GlassLayer material="clear" blur={0.14}/>
            <span className="eyebrow">ÉVÉNEMENTS JOURNALISÉS</span>
            <strong>{total.toLocaleString("fr-FR")}</strong>
            <small>Depuis la création de cet espace</small>
          </div>
          <div className="audit-category-grid">
            <div><span className="audit-category-dot audit-dot-documents" /><strong>{categoryCounts.documents}</strong><small>Documents</small></div>
            <div><span className="audit-category-dot audit-dot-commercial" /><strong>{categoryCounts.commercial}</strong><small>Commerce</small></div>
            <div><span className="audit-category-dot audit-dot-team" /><strong>{categoryCounts.team}</strong><small>Organisation</small></div>
            <div><span className="audit-category-dot audit-dot-system" /><strong>{categoryCounts.system}</strong><small>Système</small></div>
          </div>
          <p className="audit-scope-note">Répartition calculée sur les {currentEvents.length} événements affichés sur cette page.</p>
        </section>

        <section className="workspace-section audit-timeline-section" data-glass-host><GlassLayer material="clear" blur={0.18}/>
          <div className="workspace-section-heading">
            <div><p className="eyebrow">TRAÇABILITÉ</p><h2>Événements récents</h2></div>
            <span>{total.toLocaleString("fr-FR")} au total</span>
          </div>

          {error ? (
            <div className="workspace-empty"><h3>Journal indisponible.</h3><p>Impossible de lire les événements. Vérifiez que les migrations sont appliquées et que votre rôle est administrateur.</p></div>
          ) : currentEvents.length ? (
            <>
              <ol className="audit-timeline">
                {currentEvents.map((event) => {
                  const presentation = presentAuditEvent(event.action, event.entity_type);
                  return (
                    <li className="audit-event" data-glass-host key={event.id}><GlassLayer material="clear" blur={0.1}/>
                      <span className={`audit-event-marker audit-tone-${presentation.tone}`} aria-hidden="true" />
                      <div className="audit-event-body">
                        <div className="audit-event-heading">
                          <div><span className={`audit-category-label audit-label-${presentation.category}`}>{presentation.category === "documents" ? "DOCUMENTS" : presentation.category === "commercial" ? "COMMERCE" : presentation.category === "team" ? "ORGANISATION" : "SYSTÈME"}</span><h3>{presentation.title}</h3></div>
                          <time dateTime={event.created_at}>{formatTimestamp(event.created_at)}</time>
                        </div>
                        <p>{presentation.description}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <nav className="audit-pagination" aria-label="Pagination du journal">
                <span>Page {page} sur {pageCount}</span>
                <div>
                  {page > 1 ? <Link className="quiet-button" href={`/app/${organizationId}/activity?page=${page - 1}`}>← Précédent</Link> : <span className="quiet-button is-disabled" aria-disabled="true">← Précédent</span>}
                  {page < pageCount ? <Link className="quiet-button" href={`/app/${organizationId}/activity?page=${page + 1}`}>Suivant →</Link> : <span className="quiet-button is-disabled" aria-disabled="true">Suivant →</span>}
                </div>
              </nav>
            </>
          ) : (
            <div className="workspace-empty audit-empty">
              <span className="audit-empty-mark" aria-hidden="true">↗</span>
              <h3>Aucun événement pour le moment.</h3>
              <p>Les créations, modifications, archivages et encaissements apparaîtront ici lorsqu’ils seront journalisés.</p>
              <Link className="quiet-button" href={`/app/${organizationId}`}>Retour à l’espace</Link>
            </div>
          )}
        </section>

        <p className="audit-integrity-note"><strong>Journal en lecture seule.</strong> Les membres ne peuvent ni modifier ni supprimer ces événements depuis l’application. Les données sensibles des métadonnées et les identifiants internes ne sont pas exposés dans cette vue.</p>
      </main>
    </WorkspaceShell>
  );
}
