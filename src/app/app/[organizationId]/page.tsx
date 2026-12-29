import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { notFound, redirect } from "next/navigation";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { DeferredSalesDocumentForm } from "./deferred-sales-document-form";
import { CreateContactForm } from "./create-contact-form";
import { ContactManagementForms } from "./contact-management-forms";
import { formatMinorAmount } from "@/lib/money";
import { ActivitySignatureChart } from "./activity-signature-chart";
import { fetchAllPages } from "@/lib/paginated-query";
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
  const [contactsResult, documentContactsResult, monthlyActivityResults, documentsResult, pulseResults] = await Promise.all([
    // Keep full contact details only for the small, editable dashboard preview.
    // The document composer receives only the fields needed by its contact selector.
    supabase.from("business_contacts")
      .select("id, display_name, kind, email, phone, tax_identifier, address, notes", { count: "exact" })
      .eq("organization_id", organizationId)
      .is("archived_at", null)
      .order("display_name", { ascending: true })
      .limit(12),
    fetchAllPages((from, to) => supabase.from("business_contacts")
      .select("id, display_name, kind")
      .eq("organization_id", organizationId)
      .is("archived_at", null)
      .order("display_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)),
    Promise.all(Array.from({ length: 6 }, async (_, index) => {
      const monthStart = new Date(activityStart.getFullYear(), activityStart.getMonth() + index, 1);
      const nextMonthStart = new Date(activityStart.getFullYear(), activityStart.getMonth() + index + 1, 1);
      const key = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}`;
      const { count, error } = await supabase.from("sales_documents")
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
    })),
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

  const { data: contacts, error: contactsError, count: contactsCount } = contactsResult;
  const { data: documentContacts, error: documentContactsError } = documentContactsResult;
  const { data: documents, error: documentsError } = documentsResult;
  const [{ data: pulseAccounts, error: pulseAccountsError }, { data: pulseBalances, error: pulseBalancesError },
    { data: pulseInvoices, error: pulseInvoicesError }, { data: pulseOpportunities, error: pulseOpportunitiesError }] = pulseResults;
  const activityError = monthlyActivityResults.find((month) => month.error)?.error ?? null;
  const monthlyActivity = monthlyActivityResults.map(({ key, label, count }) => ({ key, label, count }));
  const activityTotal = monthlyActivity.reduce((sum, month) => sum + month.count, 0);
  const pulseInvoiceIds = (pulseInvoices ?? []).map(invoice => invoice.id);
  const [{ data: pulsePayments, error: pulsePaymentsError }, { data: pulseCredits, error: pulseCreditsError },
    { data: pulseRefunds, error: pulseRefundsError }] = await Promise.all([
    pulseInvoiceIds.length ? supabase.from("sales_payments").select("sales_document_id,amount_minor")
      .eq("organization_id", organizationId).in("sales_document_id", pulseInvoiceIds) : Promise.resolve({ data: [], error: null }),
    pulseInvoiceIds.length ? supabase.from("sales_documents").select("credited_invoice_id,total_minor")
      .eq("organization_id", organizationId).eq("document_type", "credit_note").eq("status", "sent")
      .in("credited_invoice_id", pulseInvoiceIds) : Promise.resolve({ data: [], error: null }),
    pulseInvoiceIds.length ? supabase.from("sales_refunds").select("sales_document_id,amount_minor")
      .eq("organization_id", organizationId).in("sales_document_id", pulseInvoiceIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const pulseTruncated = (pulseAccounts?.length ?? 0) > 1000
    || (pulseBalances?.length ?? 0) > 1000
    || (pulseInvoices?.length ?? 0) > 2000
    || (pulseOpportunities?.length ?? 0) > 1000;
  const pulseError = pulseAccountsError || pulseBalancesError || pulseInvoicesError || pulseOpportunitiesError
    || pulsePaymentsError || pulseCreditsError || pulseRefundsError
    || (pulseTruncated ? new Error("Le volume dépasse la limite de calcul du tableau de bord.") : null);
  const pulseCurrency = organization.currency_code;
  const pulseAccountIds = new Set((pulseAccounts ?? []).filter(account => account.currency === pulseCurrency).map(account => account.id));
  const pulseCash = (pulseBalances ?? []).filter(row => pulseAccountIds.has(row.account_id))
    .reduce((sum, row) => sum + BigInt(String(row.balance_minor)), 0n);
  const pulsePaidByInvoice = new Map<string, bigint>();
  for (const row of pulsePayments ?? []) pulsePaidByInvoice.set(row.sales_document_id,
    (pulsePaidByInvoice.get(row.sales_document_id) ?? 0n) + BigInt(String(row.amount_minor)));
  const pulseCreditByInvoice = new Map<string, bigint>();
  for (const row of pulseCredits ?? []) if (row.credited_invoice_id) pulseCreditByInvoice.set(row.credited_invoice_id,
    (pulseCreditByInvoice.get(row.credited_invoice_id) ?? 0n) + BigInt(String(row.total_minor)));
  const pulseRefundByInvoice = new Map<string, bigint>();
  for (const row of pulseRefunds ?? []) pulseRefundByInvoice.set(row.sales_document_id,
    (pulseRefundByInvoice.get(row.sales_document_id) ?? 0n) + BigInt(String(row.amount_minor)));
  const pulseOpenInvoices = (pulseInvoices ?? []).filter(invoice => invoice.currency === pulseCurrency).map(invoice => ({
    dueDate: invoice.due_date ?? today,
    outstanding: BigInt(String(invoice.total_minor))
      - (pulsePaidByInvoice.get(invoice.id) ?? 0n)
      - (pulseCreditByInvoice.get(invoice.id) ?? 0n)
      + (pulseRefundByInvoice.get(invoice.id) ?? 0n),
  })).filter(invoice => invoice.outstanding > 0n);
  const pulseReceivables = pulseOpenInvoices.reduce((sum, invoice) => sum + invoice.outstanding, 0n);
  const pulseOverdue = pulseOpenInvoices.filter(invoice => invoice.dueDate < today)
    .reduce((sum, invoice) => sum + invoice.outstanding, 0n);
  const pulsePipeline = (pulseOpportunities ?? []).filter(item => item.currency_code === pulseCurrency)
    .reduce((sum, item) => sum + BigInt(String(item.amount_minor)) * BigInt(item.probability) / 100n, 0n);
  const pulseCashScore = pulseCash > 0n ? 40 : pulseCash === 0n ? 25 : 0;
  const pulseReceivableScore = pulseReceivables === 0n ? 35
    : Math.max(0, 35 - Number(pulseOverdue * 35n / pulseReceivables));
  const pulsePipelineScore = (pulseOpportunities ?? []).length === 0 ? 10 : pulsePipeline > 0n ? 25 : 15;
  const pulseScore = pulseAccountIds.size === 0 ? null
    : Math.max(0, Math.min(100, Math.round(pulseCashScore + pulseReceivableScore + pulsePipelineScore)));
  const pulseBand = pulseScore === null ? "À configurer" : pulseScore >= 75 ? "Stable" : pulseScore >= 50 ? "À surveiller" : "Vigilance";
  const setupTasks = buildWorkspaceSetupTasks({
    organizationId,
    canEditOperations,
    canManageOperations,
    contactsCount: contactsCount ?? contacts?.length ?? 0,
    hasDocuments: (documents ?? []).length > 0,
    hasCashAccount: (pulseAccounts ?? []).length > 0,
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
          <strong>{contactsError ? "—" : contactsCount ?? contacts?.length ?? 0}</strong>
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
          <Link href={`/app/${organizationId}/cash`} className="workspace-quick-card">
            <span className="workspace-quick-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3m7-3v4"/></svg></span>
            <strong>Suivre la trésorerie</strong><small>Encaissements, décaissements et rapprochements</small><span className="workspace-quick-arrow" aria-hidden="true">↗</span>
          </Link>
          <Link href={`/app/${organizationId}/marketplace`} className="workspace-quick-card">
            <span className="workspace-quick-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m12 2 9 5v10l-9 5-9-5V7z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg></span>
            <strong>Explorer le Marketplace</strong><small>Découvrir et installer des créations .pact</small><span className="workspace-quick-arrow" aria-hidden="true">↗</span>
          </Link>
        </div>
      </section>
      <section className="workspace-section" id="contacts">
        <div className="workspace-section-heading"><div><p className="eyebrow">CARNET DE CONTACTS</p><h2>Clients et fournisseurs</h2></div><span>{contactsCount ?? contacts?.length ?? 0} contact(s) actif(s)</span></div>
        {contactsError ? <p className="auth-error">Impossible de charger les contacts.</p> : <>
          {(contacts ?? []).length > 0 ? <div className="contact-list">{(contacts ?? []).map((contact) => (
          <article className="contact-card contact-card-managed" key={contact.id}>
            <span className="organization-mark">{contact.display_name.slice(0, 1).toUpperCase()}</span>
            <div className="contact-card-summary"><h3>{contact.display_name}</h3><p>{contact.kind === "both" ? "Client et fournisseur" : contact.kind === "customer" ? "Client" : "Fournisseur"}</p><small>{contact.email || contact.phone || "Aucune coordonnée"}</small></div>
            {canManageOperations && <ContactManagementForms organizationId={organizationId} contact={contact} />}
          </article>
        ))}</div> : <div className="workspace-empty workspace-empty-compact"><span className="empty-symbol" aria-hidden="true">◎</span><h3>Votre carnet est encore vide.</h3><p>Ajoutez un client ou un fournisseur pour retrouver ses coordonnées et l’utiliser directement dans vos devis et factures.</p></div>}
          {(contactsCount ?? 0) > (contacts?.length ?? 0) && <p className="team-governance-note">Aperçu des {contacts?.length ?? 0} premiers contacts. Le total complet reste disponible dans les sélecteurs de documents.</p>}
        </>}
        {canEditOperations ? <div className="workspace-create"><p className="eyebrow">NOUVEAU CONTACT</p><CreateContactForm organizationId={organizationId} /></div> : <p className="team-governance-note">Votre rôle autorise la consultation des contacts, mais pas leur création ou leur modification.</p>}
      </section>
      <section className="workspace-section" id="operations">
        <div className="workspace-section-heading"><div><p className="eyebrow">GESTION COMMERCIALE</p><h2>Créer un document</h2></div><div className="workspace-header-actions"><Link className="quiet-button" href="/app">Tous les espaces</Link><Link className="quiet-button" href={`/app/${organizationId}/files`}>Coffre privé ↗</Link></div></div>
        {canEditOperations ? <div className="workspace-create">{documentContactsError ? <p className="auth-error">Impossible de charger les contacts du sélecteur de documents.</p> : <DeferredSalesDocumentForm organizationId={organizationId} userId={user.id} contacts={documentContacts ?? []} currencyCode={organization.currency_code} today={today} />}</div> : <p className="team-governance-note">Votre rôle est en consultation seule. La création de documents est désactivée.</p>}
      </section>
      {canManageOperations && <section className="workspace-section pactora-pulse-card" aria-labelledby="pactora-pulse-score-title">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">PACTORA PULSE · INDICATEUR BÊTA</p><h2 id="pactora-pulse-score-title">Santé opérationnelle</h2></div>
          {!pulseError && <div className="pulse-score"><strong>{pulseScore === null ? "—" : <>{pulseScore}<small>/100</small></>}</strong><span>{pulseBand}</span></div>}
        </div>
        {pulseError ? <p className="auth-error">Le Pulse est indisponible : certaines sources financières ne répondent pas. Aucun score incomplet n’est présenté.</p> : <>
          <div className="pulse-signal-grid">
            <article><span>TRÉSORERIE AFFECTÉE</span><strong>{formatMinorAmount(pulseCash, pulseCurrency)}</strong><small>{pulseAccountIds.size} compte(s) actif(s) · {pulseCurrency}</small></article>
            <article><span>CRÉANCES OUVERTES</span><strong>{formatMinorAmount(pulseReceivables, pulseCurrency)}</strong><small>{formatMinorAmount(pulseOverdue, pulseCurrency)} en retard</small></article>
            <article><span>PIPELINE PONDÉRÉ</span><strong>{formatMinorAmount(pulsePipeline, pulseCurrency)}</strong><small>{(pulseOpportunities ?? []).length} opportunité(s) active(s)</small></article>
          </div>
          {pulseScore !== null ? <div className="pulse-score-track" role="img" aria-label={`Indice opérationnel bêta : ${pulseScore} sur 100`}><span style={{ width: pulseScore + "%" }} /></div> : <p className="pulse-method-note">Créez ou reliez un compte de trésorerie pour initialiser un score. Les indicateurs disponibles restent consultables ci-dessous.</p>}
          <p className="pulse-method-note">Indice bêta indicatif calculé à partir des soldes de trésorerie connus, des créances nettes après paiements/avoirs/remboursements et du pipeline CRM pondéré. Il n’intègre pas encore les dettes fournisseurs, les échéances contractuelles ni les engagements hors trésorerie : ce n’est pas un diagnostic comptable. Devise analysée : {pulseCurrency}.</p>
          <div className="pulse-links"><Link href={`/app/${organizationId}/cash`}>Trésorerie ↗</Link><Link href={`/app/${organizationId}/receivables`}>Créances ↗</Link><Link href={`/app/${organizationId}/crm`}>Pipeline CRM ↗</Link></div>
        </>}
      </section>}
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
