import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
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

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="overview" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageOperations}><main className="workspace-content">
      <WorkspaceModuleRail organizationId={organizationId} active="overview" showOperations={canViewAudit} />
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / {organization.slug.toUpperCase()}</p>
        <h1>{organization.name}</h1>
        <p>Gérez les documents et les opérations de cet espace.</p>
      </section>
      <section className="workspace-quick-actions" aria-label="Actions rapides">
        <div className="workspace-quick-intro"><p className="eyebrow">POUR ALLER PLUS VITE</p><h2>Que souhaitez-vous faire ?</h2><p>Retrouvez les actions essentielles sans parcourir tous les modules.</p></div>
        <div className="workspace-quick-grid">
          <a href="#operations" className="workspace-quick-card"><span className="workspace-quick-icon">＋</span><strong>Créer un document</strong><small>Devis, facture et autres pièces commerciales</small><span className="workspace-quick-arrow">↗</span></a>
          <a href="#contacts" className="workspace-quick-card"><span className="workspace-quick-icon">◎</span><strong>Gérer les contacts</strong><small>Clients et fournisseurs de l’organisation</small><span className="workspace-quick-arrow">↗</span></a>
          <Link href={`/app/${organizationId}/cash`} className="workspace-quick-card"><span className="workspace-quick-icon">◫</span><strong>Suivre la trésorerie</strong><small>Encaissements, décaissements et rapprochements</small><span className="workspace-quick-arrow">↗</span></Link>
          <Link href={`/app/${organizationId}/marketplace`} className="workspace-quick-card"><span className="workspace-quick-icon">◇</span><strong>Explorer le Marketplace</strong><small>Découvrir et installer des créations .pact</small><span className="workspace-quick-arrow">↗</span></Link>
        </div>
      </section>
      <section className="workspace-section" id="contacts">
        <div className="workspace-section-heading"><div><p className="eyebrow">CARNET DE CONTACTS</p><h2>Clients et fournisseurs</h2></div><span>{contacts?.length ?? 0} contact(s) actif(s)</span></div>
        {contactsError ? <p className="auth-error">Impossible de charger les contacts.</p> : <div className="contact-list">{(contacts ?? []).map((contact) => (
          <article className="contact-card contact-card-managed" key={contact.id}>
            <span className="organization-mark">{contact.display_name.slice(0, 1).toUpperCase()}</span>
            <div className="contact-card-summary"><h3>{contact.display_name}</h3><p>{contact.kind === "both" ? "Client et fournisseur" : contact.kind === "customer" ? "Client" : "Fournisseur"}</p><small>{contact.email || contact.phone || "Aucune coordonnée"}</small></div>
            {canManageOperations && <ContactManagementForms organizationId={organizationId} contact={contact} />}
          </article>
        ))}</div>}
        {canEditOperations ? <div className="workspace-create"><p className="eyebrow">NOUVEAU CONTACT</p><CreateContactForm organizationId={organizationId} /></div> : <p className="team-governance-note">Votre rôle autorise la consultation des contacts, mais pas leur création ou leur modification.</p>}
      </section>
      <section className="workspace-section" id="operations">
        <div className="workspace-section-heading"><div><p className="eyebrow">GESTION COMMERCIALE</p><h2>Créer un document</h2></div><div className="workspace-header-actions"><Link className="quiet-button" href="/app">Tous les espaces</Link><Link className="quiet-button" href={`/app/${organizationId}/files`}>Coffre privé ↗</Link></div></div>
        {canEditOperations ? <div className="workspace-create"><CreateSalesDocumentForm organizationId={organizationId} contacts={contacts ?? []} currencyCode={organization.currency_code} today={today} /></div> : <p className="team-governance-note">Votre rôle est en consultation seule. La création de documents est désactivée.</p>}
      </section>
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
