import Link from "next/link";
import { Suspense } from "react";
import { WorkspacePulseSection } from "./workspace-pulse-section";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { notFound, redirect } from "next/navigation";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { DeferredSalesDocumentForm } from "./deferred-sales-document-form";
import { CreateContactForm } from "./create-contact-form";
import { ContactManagementForms } from "./contact-management-forms";
import { formatMinorAmount } from "@/lib/money";
import { ActivitySignatureChart } from "./activity-signature-chart";
import { buildWorkspaceSetupTasks } from "@/lib/workspace-onboarding";

export default async function OrganizationPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));
  const { supabase, user, membership, organization, organizationError, membershipError, authError } = context;
  if (authError || !user) redirect("/auth/sign-in");
  if (organizationError || !organization) notFound();
  // Enforce tenant membership explicitly at the route boundary; the layout shares this cached check.
  if (membershipError || membership?.status !== "active") notFound();

  const canViewAudit = membership?.status === "active" && ["owner", "admin"].includes(membership.role);
  const canEditOperations = membership?.status === "active" && membership.role !== "viewer";
  const canManageOperations = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);

  const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${todayParts.find((part) => part.type === "year")?.value}-${todayParts.find((part) => part.type === "month")?.value}-${todayParts.find((part) => part.type === "day")?.value}`;

  const activityStart = new Date();
  activityStart.setMonth(activityStart.getMonth() - 5, 1);
  activityStart.setHours(0, 0, 0, 0);

  // Independent dashboard reads share one request wave instead of blocking one another.
  const [contactsResult, monthlyActivityResults, documentsResult, pulseResults] = await Promise.all([
    // Keep full contact details only for the small, editable dashboard preview.
    // The document composer receives only the fields needed by its contact selector.
    supabase.from("business_contacts")
      .select("id, display_name, kind, email, phone, tax_identifier, address, notes")
      .eq("organization_id", organizationId)
      .is("archived_at", null)
      .order("display_name", { ascending: true })
      .limit(13),
    supabase.rpc("get_organization_monthly_document_activity", {
      p_organization_id: organizationId,
      p_from: new Date(Date.UTC(activityStart.getFullYear(), activityStart.getMonth(), 1)).toISOString().slice(0, 10),
      p_to: new Date(Date.UTC(activityStart.getFullYear(), activityStart.getMonth() + 6, 1)).toISOString().slice(0, 10),
    }),
    supabase.from("sales_documents")
      .select("id, document_number, document_type, status, issue_date, total_minor, currency")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(10),
    canManageOperations
      ? Promise.all([
          supabase.from("cash_accounts").select("id,currency,status").eq("organization_id", organizationId).eq("status", "active").limit(1001),
          supabase.from("cash_account_balances").select("account_id,balance_minor").eq("organization_id", organizationId).limit(1001),
          supabase.from("sales_documents").select("id,total_minor,currency,due_date,status")
            .eq("organization_id", organizationId).eq("document_type", "invoice")
            .in("status", ["sent", "accepted", "partially_paid", "overdue"]).limit(2001),
          supabase.from("crm_opportunities").select("id,amount_minor,currency_code,probability,stage")
            .eq("organization_id", organizationId).not("stage", "in", "(won,lost)").limit(1001),
        ])
      : Promise.resolve([
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ]),
  ]);

  const { data: contactsResultRows, error: contactsError } = contactsResult;
  // A 13th row is a cheap sentinel: the dashboard needs a bounded preview, not a full-table COUNT(*).
  const contactsHaveMore = (contactsResultRows?.length ?? 0) > 12;
  const contacts = (contactsResultRows ?? []).slice(0, 12);
  const contactsCountLabel = contactsHaveMore ? "12+" : String(contacts.length);
  const { data: documents, error: documentsError } = documentsResult;
  const { data: monthlyActivityRows, error: activityError } = monthlyActivityResults;
  const [{ data: pulseAccounts, error: pulseAccountsError }, { data: pulseBalances, error: pulseBalancesError },
    { data: pulseInvoices, error: pulseInvoicesError }, { data: pulseOpportunities, error: pulseOpportunitiesError }] = pulseResults;
  type MonthlyActivityRow = { month_start: string; document_count: number | string };
  const monthlyActivity = ((monthlyActivityRows ?? []) as MonthlyActivityRow[]).map((month) => {
    const monthDate = new Date(month.month_start + "T00:00:00.000Z");
    return {
      key: month.month_start,
      label: monthDate.toLocaleDateString(organization.locale, { month: "short", timeZone: "UTC" }).replace(".", ""),
      count: Number(month.document_count) || 0,
    };
  });
  const activityTotal = monthlyActivity.reduce((sum: number, month: { count: number }) => sum + month.count, 0);
  const pulseCurrency = organization.currency_code;
  const setupTasks = buildWorkspaceSetupTasks({
    organizationId,
    canEditOperations,
    canManageOperations,
    contactsCount: contacts.length,
    hasDocuments: (documents ?? []).length > 0,
    hasCashAccount: (pulseAccounts ?? []).some((account) => account.currency === pulseCurrency),
  });
  const setupCompleted = setupTasks.filter((task) => task.done).length;
  const setupProgress = setupTasks.length ? Math.round(setupCompleted / setupTasks.length * 100) : 100;

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="overview" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageOperations}><main className="workspace-content workspace-dashboard">
      <WorkspaceModuleRail organizationId={organizationId} active="overview" showOperations={canViewAudit} />
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / {organization.slug.toUpperCase()}</p>
        <h1>{organization.name}</h1>
        <p>Gérez les documents et les opérations de cet espace.</p>
      </section>
      <section className="workspace-dashboard-summary" aria-label="Repères de votre organisation">
        <Link className="workspace-summary-card" href="#contacts">
          <span className="workspace-summary-label">CONTACTS ACTIFS</span>
          <strong>{contactsError ? "—" : contactsCountLabel}</strong>
          <small>{contactsError ? "Données indisponibles" : "Clients et fournisseurs"}</small>
          <span className="workspace-summary-arrow" aria-hidden="true">↗</span>
        </Link>
        <Link className="workspace-summary-card" href="#pactora-pulse-title">
          <span className="workspace-summary-label">DOCUMENTS · 6 MOIS</span>
          <strong>{activityError ? "—" : activityTotal}</strong>
          <small>{activityError ? "Données indisponibles" : "Documents créés sur la période"}</small>
          <span className="workspace-summary-arrow" aria-hidden="true">↗</span>
        </Link>
        <article className="workspace-summary-card workspace-summary-setup">
          <span className="workspace-summary-label">MISE EN PLACE</span>
          <strong>{setupTasks.length ? `${setupCompleted}/${setupTasks.length}` : "Prêt"}</strong>
          <small>{setupTasks.length ? "Étapes de configuration terminées" : "Aucune étape en attente"}</small>
          <span className="workspace-summary-progress" role="progressbar" aria-label="Progression de configuration" aria-valuemin={0} aria-valuemax={100} aria-valuenow={setupProgress}><i style={{ width: `${setupProgress}%` }} /></span>
        </article>
      </section>
      {setupTasks.length > 0 && setupCompleted < setupTasks.length && <section className="workspace-onboarding" aria-labelledby="workspace-onboarding-title">
        <div className="workspace-onboarding-heading">
          <div><p className="eyebrow">VOTRE ESPACE</p><h2 id="workspace-onboarding-title">Les premiers pas avec Pactora</h2><p>Quelques réglages simples pour rendre votre espace opérationnel.</p></div>
          <div className="workspace-onboarding-progress"><strong>{setupCompleted}/{setupTasks.length}</strong><span>étapes terminées</span></div>
        </div>
        <div className="workspace-onboarding-track" role="progressbar" aria-label="Progression de configuration" aria-valuemin={0} aria-valuemax={100} aria-valuenow={setupProgress}><span style={{ width: `${setupProgress}%` }} /></div>
        <ol className="workspace-onboarding-list">
          {setupTasks.map((task, index) => <li key={task.id} className={task.done ? "is-complete" : ""}>
            <span className="workspace-onboarding-step" aria-hidden="true">{task.done ? "✓" : String(index + 1).padStart(2, "0")}</span>
            <div><strong>{task.label}</strong><small>{task.done ? "Cette étape est terminée." : task.detail}</small></div>
            <Link href={task.href} aria-label={task.done ? `Consulter : ${task.label}` : `Commencer : ${task.label}`}>{task.done ? "Consulter ↗" : "Commencer ↗"}</Link>
          </li>)}
        </ol>
      </section>}
      {setupTasks.length > 0 && setupCompleted === setupTasks.length && <p className="workspace-onboarding-complete" role="status"><span aria-hidden="true">✓</span> Les bases de votre espace sont configurées. Vous pouvez poursuivre vos opérations.</p>}
      <section className="workspace-quick-actions" aria-label="Actions rapides">
        <div className="workspace-quick-intro"><p className="eyebrow">POUR ALLER PLUS VITE</p><h2>Que souhaitez-vous faire ?</h2><p>Retrouvez les actions essentielles sans parcourir tous les modules.</p></div>
        <div className="workspace-quick-grid">
          <a href="#operations" className="workspace-quick-card">
            <span className="workspace-quick-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6m-3 3h6"/></svg></span>
            <strong>Créer un document</strong><small>Devis, facture et autres pièces commerciales</small><span className="workspace-quick-arrow" aria-hidden="true">↗</span>
          </a>
          <a href="#contacts" className="workspace-quick-card">
            <span className="workspace-quick-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
            <strong>Gérer les contacts</strong><small>Clients et fournisseurs de l’organisation</small><span className="workspace-quick-arrow" aria-hidden="true">↗</span>
          </a>
          {canManageOperations ? <Link href={`/app/${organizationId}/cash`} className="workspace-quick-card">
            <span className="workspace-quick-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3m7-3v4"/></svg></span>
            <strong>Suivre la trésorerie</strong><small>Encaissements, décaissements et rapprochements</small><span className="workspace-quick-arrow" aria-hidden="true">↗</span>
          </Link> : <article className="workspace-quick-card workspace-quick-card-restricted" aria-label="Trésorerie réservée aux responsables">
            <span className="workspace-quick-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span>
            <strong>Trésorerie réservée</strong><small>Accessible aux responsables financiers de l’organisation.</small>
          </article>}
          <Link href={`/app/${organizationId}/marketplace`} className="workspace-quick-card">
            <span className="workspace-quick-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m12 2 9 5v10l-9 5-9-5V7z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg></span>
            <strong>Explorer le Marketplace</strong><small>Découvrir et installer des créations .pact</small><span className="workspace-quick-arrow" aria-hidden="true">↗</span>
          </Link>
        </div>
      </section>
      <section className="workspace-section" id="contacts">
        <div className="workspace-section-heading"><div><p className="eyebrow">CARNET DE CONTACTS</p><h2>Clients et fournisseurs</h2></div><span>{contactsError ? "—" : contactsCountLabel} contact(s) actif(s)</span></div>
        {contactsError ? <p className="auth-error">Impossible de charger les contacts.</p> : <>
          {(contacts ?? []).length > 0 ? <div className="contact-list">{(contacts ?? []).map((contact) => (
          <article className="contact-card contact-card-managed" key={contact.id}>
            <span className="organization-mark">{contact.display_name.slice(0, 1).toUpperCase()}</span>
            <div className="contact-card-summary"><h3>{contact.display_name}</h3><p>{contact.kind === "both" ? "Client et fournisseur" : contact.kind === "customer" ? "Client" : "Fournisseur"}</p><small>{contact.email || contact.phone || "Aucune coordonnée"}</small></div>
            {canManageOperations && <ContactManagementForms organizationId={organizationId} contact={contact} />}
          </article>
        ))}</div> : <div className="workspace-empty workspace-empty-compact"><span className="empty-symbol" aria-hidden="true">◎</span><h3>Votre carnet est encore vide.</h3><p>Ajoutez un client ou un fournisseur pour retrouver ses coordonnées et l’utiliser directement dans vos devis et factures.</p></div>}
          {contactsHaveMore && <p className="team-governance-note">Aperçu limité aux 12 premiers contacts. Retrouvez le carnet complet dans les sélecteurs et le module CRM.</p>}
        </>}
        {canEditOperations ? <div className="workspace-create"><p className="eyebrow">NOUVEAU CONTACT</p><CreateContactForm organizationId={organizationId} /></div> : <p className="team-governance-note">Votre rôle autorise la consultation des contacts, mais pas leur création ou leur modification.</p>}
      </section>
      <section className="workspace-section" id="operations">
        <div className="workspace-section-heading"><div><p className="eyebrow">GESTION COMMERCIALE</p><h2>Créer un document</h2></div><div className="workspace-header-actions"><Link className="quiet-button" href="/app">Tous les espaces</Link><Link className="quiet-button" href={`/app/${organizationId}/files`}>Documents ↗</Link></div></div>
        {canEditOperations ? <div className="workspace-create"><DeferredSalesDocumentForm organizationId={organizationId} userId={user.id} currencyCode={organization.currency_code} today={today} /></div> : <p className="team-governance-note">Votre rôle est en consultation seule. La création de documents est désactivée.</p>}
      </section>
      {canManageOperations && <Suspense fallback={<section className="workspace-section pactora-pulse-card pactora-pulse-loading" aria-busy="true" aria-live="polite" aria-labelledby="pactora-pulse-loading-title">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">PACTORA PULSE · INDICATEUR BÊTA</p><h2 id="pactora-pulse-loading-title">Santé opérationnelle</h2><p className="team-governance-note">Calcul des indicateurs financiers…</p></div>
        </div>
        <div className="pactora-pulse-loading-grid" aria-hidden="true">
          {Array.from({ length: 3 }, (_, index) => <article className="pactora-pulse-loading-tile" key={index}><i /><strong /><span /></article>)}
        </div>
        <div className="pactora-pulse-loading-footer" aria-hidden="true"><i /><span /></div>
      </section>}>
        <WorkspacePulseSection
          supabase={supabase}
          organizationId={organizationId}
          currency={pulseCurrency}
          today={today}
          accounts={pulseAccounts ?? []}
          balances={pulseBalances ?? []}
          invoices={pulseInvoices ?? []}
          opportunities={pulseOpportunities ?? []}
          truncated={(pulseAccounts?.length ?? 0) > 1000 || (pulseBalances?.length ?? 0) > 1000 || (pulseInvoices?.length ?? 0) > 2000 || (pulseOpportunities?.length ?? 0) > 1000}
          sourceError={Boolean(pulseAccountsError || pulseBalancesError || pulseInvoicesError || pulseOpportunitiesError)}
        />
      </Suspense>}
      <section className="workspace-section pactora-pulse-section" aria-labelledby="pactora-pulse-title">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">SIGNATURE D’ACTIVITÉ · 06 MOIS</p><h2 id="pactora-pulse-title">Le rythme de votre activité</h2></div>
          <div className="pulse-total"><strong>{activityTotal}</strong><span>documents sur 6 mois</span></div>
        </div>
        {activityError ? <p className="auth-error">Les données d’activité ne sont pas disponibles.</p> : (
          <ActivitySignatureChart months={monthlyActivity} total={activityTotal} />
        )}
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">ACTIVITÉ RÉCENTE</p><h2>Devis et factures</h2></div><span>{documents?.length ?? 0} affiché(s)</span></div>
        {documentsError ? <p className="auth-error">Impossible de charger les documents. Vérifiez que la migration commerciale est appliquée.</p> : documents && documents.length ? (
          <div className="sales-document-list">{documents.map((document) => (
            <Link className="sales-document-card" key={document.id} href={`/app/${organizationId}/documents/${document.id}`}>
              <div><h3>{document.document_number}</h3><p>{document.document_type.replaceAll("_", " ")} · {document.issue_date}</p></div>
              <span className={`document-status status-${document.status}`}>{document.status}</span>
              <strong>{formatMinorAmount(BigInt(String(document.total_minor)), document.currency)}</strong>
            </Link>
          ))}</div>
        ) : <div className="workspace-empty"><h3>Aucun document pour le moment.</h3><p>Créez votre premier devis ou votre première facture avec le formulaire ci-dessus.</p></div>}
      </section>
    </main></WorkspaceShell>
  );
}
