import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSalesDocumentForm } from "./create-document-form";
import { CreateContactForm } from "./create-contact-form";
import { ContactManagementForms } from "./contact-management-forms";
import { formatMinorAmount } from "@/lib/money";
import { ActivitySignatureChart } from "./activity-signature-chart";

export default async function OrganizationPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", authData.user.id)
    .maybeSingle();
  const canViewAudit = membership?.status === "active" && ["owner", "admin"].includes(membership.role);
  const canEditOperations = membership?.status === "active" && membership.role !== "viewer";
  const canManageOperations = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);

  const { data: organization, error: organizationError } = await supabase
    .from("organizations").select("id, name, slug, currency_code, timezone, locale").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const { data: contacts, error: contactsError } = await supabase
    .from("business_contacts")
    .select("id, display_name, kind, email, phone, tax_identifier, address, notes")
    .eq("organization_id", organizationId)
    .is("archived_at", null)
    .order("display_name", { ascending: true });

  const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${todayParts.find((part) => part.type === "year")?.value}-${todayParts.find((part) => part.type === "month")?.value}-${todayParts.find((part) => part.type === "day")?.value}`;

  const activityStart = new Date();
  activityStart.setMonth(activityStart.getMonth() - 5, 1);
  activityStart.setHours(0, 0, 0, 0);
  const monthlyActivityResults = await Promise.all(
    Array.from({ length: 6 }, async (_, index) => {
      const monthStart = new Date(activityStart.getFullYear(), activityStart.getMonth() + index, 1);
      const nextMonthStart = new Date(activityStart.getFullYear(), activityStart.getMonth() + index + 1, 1);
      const key = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}`;
      const { count, error } = await supabase
        .from("sales_documents")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .gte("created_at", monthStart.toISOString())
        .lt("created_at", nextMonthStart.toISOString());
      return {
        key,
        label: monthStart.toLocaleDateString(organization.locale, { month: "short" }).replace(".", ""),
        count: count ?? 0,
        error,
      };
    }),
  );
  const activityError = monthlyActivityResults.find((month) => month.error)?.error ?? null;
  const monthlyActivity = monthlyActivityResults.map(({ key, label, count }) => ({ key, label, count }));
  const activityTotal = monthlyActivity.reduce((sum, month) => sum + month.count, 0);

  const { data: documents, error: documentsError } = await supabase
    .from("sales_documents")
    .select("id, document_number, document_type, status, issue_date, total_minor, currency")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(10);

  const [documentCountResult, invoiceCountResult, outstandingInvoiceCountResult] = await Promise.all([
    supabase.from("sales_documents").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
    supabase.from("sales_documents").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("document_type", "invoice"),
    supabase.from("sales_documents").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("document_type", "invoice").in("status", ["sent", "accepted", "partially_paid", "overdue"]),
  ]);
  const dashboardStatsError = documentCountResult.error ?? invoiceCountResult.error ?? outstandingInvoiceCountResult.error;
  const dashboardStats = {
    documents: documentCountResult.count ?? 0,
    invoices: invoiceCountResult.count ?? 0,
    outstandingInvoices: outstandingInvoiceCountResult.count ?? 0,
    contacts: contacts?.length ?? 0,
  };

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="overview" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageOperations}>
      <main className="workspace-content dashboard-page">
        <section className="dashboard-welcome">
          <div className="dashboard-welcome-copy">
            <p className="eyebrow">VOTRE ESPACE · {organization.slug.toUpperCase()}</p>
            <h1>Bonjour, bienvenue chez vous.</h1>
            <p>Retrouvez vos opérations essentielles et le rythme de votre organisation.</p>
          </div>
          <div className="dashboard-welcome-orb" aria-hidden="true"><span className="dashboard-orb-core">P</span><i/><b/></div>
          <span className="dashboard-welcome-meta">PACTORA / WORKSPACE</span>
        </section>
        <section className="dashboard-stat-grid" aria-label="Indicateurs de l'organisation">
          <article className="dashboard-stat-card dashboard-stat-primary"><div className="dashboard-stat-top"><span className="dashboard-stat-icon">▤</span><span className="dashboard-stat-label">Documents</span><span className="dashboard-stat-spark" aria-hidden="true">↗</span></div><strong>{dashboardStatsError ? "—" : dashboardStats.documents.toLocaleString(organization.locale)}</strong><span className="dashboard-stat-foot">Documents commerciaux enregistrés</span></article>
          <article className="dashboard-stat-card"><div className="dashboard-stat-top"><span className="dashboard-stat-icon is-violet">▧</span><span className="dashboard-stat-label">Factures</span></div><strong>{dashboardStatsError ? "—" : dashboardStats.invoices.toLocaleString(organization.locale)}</strong><span className="dashboard-stat-foot">Factures dans votre espace</span></article>
          <article className="dashboard-stat-card"><div className="dashboard-stat-top"><span className="dashboard-stat-icon is-amber">◷</span><span className="dashboard-stat-label">À suivre</span></div><strong>{dashboardStatsError ? "—" : dashboardStats.outstandingInvoices.toLocaleString(organization.locale)}</strong><span className="dashboard-stat-foot">Factures non soldées</span></article>
          <article className="dashboard-stat-card"><div className="dashboard-stat-top"><span className="dashboard-stat-icon is-green">◎</span><span className="dashboard-stat-label">Contacts actifs</span></div><strong>{contactsError ? "—" : dashboardStats.contacts.toLocaleString(organization.locale)}</strong><span className="dashboard-stat-foot">Clients et fournisseurs</span></article>
        </section>
        {dashboardStatsError ? <p className="dashboard-data-note">Certains indicateurs n’ont pas pu être chargés. Les valeurs concernées sont masquées plutôt que remplacées par des estimations.</p> : null}
        <section className="dashboard-main-grid">
          <article className="dashboard-panel dashboard-activity-panel">
            <div className="dashboard-panel-heading"><div><p className="eyebrow">VOTRE RYTHME</p><h2>Évolution de l’activité</h2><span>Documents créés · six derniers mois</span></div><span className="dashboard-panel-mark">01 / 03</span></div>
            {activityError ? <p className="auth-error">Les données d’activité ne sont pas disponibles.</p> : <ActivitySignatureChart months={monthlyActivity} total={activityTotal} />}
          </article>
          <article className="dashboard-panel dashboard-recent-panel">
            <div className="dashboard-panel-heading"><div><p className="eyebrow">EN UN COUP D’ŒIL</p><h2>Activité récente</h2><span>Vos derniers documents</span></div><Link href={`/app/${organizationId}/files`} className="dashboard-text-link">Coffre ↗</Link></div>
            {documentsError ? <p className="auth-error">Impossible de charger les documents récents.</p> : documents?.length ? <div className="dashboard-recent-list">{documents.slice(0, 6).map((document) => (
              <Link className="dashboard-recent-item" key={document.id} href={`/app/${organizationId}/documents/${document.id}`}>
                <span className={`dashboard-document-glyph glyph-${document.document_type}`}>{document.document_type === "invoice" ? "▧" : "▤"}</span>
                <span className="dashboard-recent-copy"><strong>{document.document_number}</strong><small>{document.document_type.replaceAll("_", " ")} · {document.issue_date}</small></span>
                <span className={`document-status status-${document.status}`}>{document.status}</span>
                <strong className="dashboard-recent-amount">{formatMinorAmount(BigInt(String(document.total_minor)), document.currency)}</strong>
              </Link>
            ))}</div> : <div className="workspace-empty"><h3>Votre activité commence ici.</h3><p>Vos devis et factures apparaîtront dans cette liste.</p></div>}
          </article>
        </section>
        <section className="dashboard-quick-section" aria-labelledby="dashboard-quick-title">
          <div className="dashboard-section-heading"><div><p className="eyebrow">ALLER À L’ESSENTIEL</p><h2 id="dashboard-quick-title">Actions rapides</h2></div><span>Les outils de votre espace</span></div>
          <div className="dashboard-quick-grid">
            {canEditOperations ? <a className="dashboard-quick-card quick-violet" href="#operations"><span>＋</span><strong>Créer un document</strong><small>Devis et factures</small><i>↗</i></a> : null}
            <Link className="dashboard-quick-card quick-blue" href={`/app/${organizationId}/files`}><span>▤</span><strong>Mes documents</strong><small>Coffre documentaire privé</small><i>↗</i></Link>
            <Link className="dashboard-quick-card quick-green" href={`/app/${organizationId}/budgets`}><span>⌁</span><strong>Suivre les budgets</strong><small>Enveloppes et engagements</small><i>↗</i></Link>
            <a className="dashboard-quick-card quick-amber" href="#contacts"><span>♧</span><strong>Ajouter un contact</strong><small>Clients et fournisseurs</small><i>↗</i></a>
          </div>
        </section>
        <section className="workspace-section dashboard-lower-section" id="contacts">
          <div className="workspace-section-heading"><div><p className="eyebrow">CARNET DE CONTACTS</p><h2>Clients et fournisseurs</h2></div><span>{contacts?.length ?? 0} contact(s) actif(s)</span></div>
          {contactsError ? <p className="auth-error">Impossible de charger les contacts.</p> : <div className="contact-list">{(contacts ?? []).slice(0, 8).map((contact) => (
            <article className="contact-card contact-card-managed" key={contact.id}><span className="organization-mark">{contact.display_name.slice(0, 1).toUpperCase()}</span><div className="contact-card-summary"><h3>{contact.display_name}</h3><p>{contact.kind === "both" ? "Client et fournisseur" : contact.kind === "customer" ? "Client" : "Fournisseur"}</p><small>{contact.email || contact.phone || "Aucune coordonnée"}</small></div>{canManageOperations && <ContactManagementForms organizationId={organizationId} contact={contact} />}</article>
          ))}</div>}
          {canEditOperations ? <div className="workspace-create"><p className="eyebrow">NOUVEAU CONTACT</p><CreateContactForm organizationId={organizationId} /></div> : <p className="team-governance-note">Votre rôle autorise la consultation des contacts, mais pas leur création ou leur modification.</p>}
          {contacts && contacts.length > 8 ? <p className="dashboard-data-note">Les huit premiers contacts sont affichés sur l’accueil. Consultez le carnet complet depuis la navigation.</p> : null}
        </section>
        <section className="workspace-section dashboard-lower-section" id="operations">
          <div className="workspace-section-heading"><div><p className="eyebrow">GESTION COMMERCIALE</p><h2>Créer un document</h2></div><div className="workspace-header-actions"><Link className="quiet-button" href="/app">Tous les espaces</Link><Link className="quiet-button" href={`/app/${organizationId}/files`}>Coffre privé ↗</Link></div></div>
          {canEditOperations ? <div className="workspace-create"><CreateSalesDocumentForm organizationId={organizationId} contacts={contacts ?? []} currencyCode={organization.currency_code} today={today} /></div> : <p className="team-governance-note">Votre rôle est en consultation seule. La création de documents est désactivée.</p>}
        </section>
        <p className="dashboard-footnote">Les indicateurs reflètent les données enregistrées dans votre organisation et les autorisations de votre compte. Aucune donnée de démonstration n’est injectée dans cet espace.</p>
      </main>
    </WorkspaceShell>
  );
}
