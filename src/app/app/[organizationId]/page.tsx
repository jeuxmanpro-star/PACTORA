import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSalesDocumentForm } from "./create-document-form";
import { CreateContactForm } from "./create-contact-form";
import { archiveContactAction, updateContactAction } from "./contact-actions";
import { formatMinorAmount } from "@/lib/money";

export default async function OrganizationPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) redirect("/auth/sign-in");

  const { data: organization, error: organizationError } = await supabase
    .from("organizations").select("id, name, slug").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const { data: contacts, error: contactsError } = await supabase
    .from("business_contacts")
    .select("id, display_name, kind, email, phone, tax_identifier, address, notes")
    .eq("organization_id", organizationId)
    .is("archived_at", null)
    .order("display_name", { ascending: true });

  const activityStart = new Date();
  activityStart.setMonth(activityStart.getMonth() - 5, 1);
  activityStart.setHours(0, 0, 0, 0);
  const { data: activityRows, error: activityError } = await supabase
    .from("sales_documents")
    .select("created_at")
    .eq("organization_id", organizationId)
    .gte("created_at", activityStart.toISOString())
    .order("created_at", { ascending: true })
    .limit(1000);

  const monthlyActivity = Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(activityStart.getFullYear(), activityStart.getMonth() + index, 1);
    const key = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, "0")}`;
    const count = (activityRows ?? []).filter((row) => {
      const createdAt = new Date(row.created_at);
      return createdAt.getFullYear() === monthDate.getFullYear() && createdAt.getMonth() === monthDate.getMonth();
    }).length;
    return { key, label: monthDate.toLocaleDateString("fr-FR", { month: "short" }).replace(".", ""), count };
  });
  const activityTotal = monthlyActivity.reduce((sum, month) => sum + month.count, 0);
  const activityMax = Math.max(1, ...monthlyActivity.map((month) => month.count));
  const activityPoints = monthlyActivity.map((month, index) => `${30 + index * 108},${110 - (month.count / activityMax) * 80}`).join(" ");

  const { data: documents, error: documentsError } = await supabase
    .from("sales_documents")
    .select("id, document_number, document_type, status, issue_date, total_minor, currency")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(10);

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="overview"><main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / {organization.slug.toUpperCase()}</p>
        <h1>{organization.name}</h1>
        <p>Gérez les documents et les opérations de cet espace.</p>
      </section>
      <section className="workspace-section" id="contacts">
        <div className="workspace-section-heading"><div><p className="eyebrow">CARNET DE CONTACTS</p><h2>Clients et fournisseurs</h2></div><span>{contacts?.length ?? 0} contact(s) actif(s)</span></div>
        {contactsError ? <p className="auth-error">Impossible de charger les contacts.</p> : <div className="contact-list">{(contacts ?? []).map((contact) => (
          <article className="contact-card contact-card-managed" key={contact.id}>
            <span className="organization-mark">{contact.display_name.slice(0, 1).toUpperCase()}</span>
            <div className="contact-card-summary"><h3>{contact.display_name}</h3><p>{contact.kind === "both" ? "Client et fournisseur" : contact.kind === "customer" ? "Client" : "Fournisseur"}</p><small>{contact.email || contact.phone || "Aucune coordonnée"}</small></div>
            <details className="contact-management"><summary>Gérer</summary>
              <form action={updateContactAction} className="contact-edit-form">
                <input type="hidden" name="organizationId" value={organizationId} />
                <input type="hidden" name="contactId" value={contact.id} />
                <div className="sales-form-grid">
                  <label>Type<select name="kind" defaultValue={contact.kind}><option value="customer">Client</option><option value="supplier">Fournisseur</option><option value="both">Client et fournisseur</option></select></label>
                  <label>Nom / raison sociale<input name="displayName" defaultValue={contact.display_name} minLength={2} maxLength={180} required /></label>
                  <label>E-mail<input name="email" type="email" defaultValue={contact.email ?? ""} maxLength={254} /></label>
                  <label>Téléphone<input name="phone" defaultValue={contact.phone ?? ""} maxLength={40} /></label>
                  <label>Identifiant fiscal<input name="taxIdentifier" defaultValue={contact.tax_identifier ?? ""} maxLength={80} /></label>
                  <label>Adresse<input name="address" defaultValue={contact.address ?? ""} maxLength={1000} /></label>
                </div>
                <label className="contact-notes-label">Notes<textarea name="notes" defaultValue={contact.notes ?? ""} maxLength={5000} rows={3} /></label>
                <button className="sales-submit" type="submit">Enregistrer les modifications</button>
              </form>
              <form action={archiveContactAction} className="contact-archive-form">
                <input type="hidden" name="organizationId" value={organizationId} />
                <input type="hidden" name="contactId" value={contact.id} />
                <p>L&apos;archivage masque ce contact des nouvelles opérations sans supprimer son historique.</p>
                <button className="contact-archive-button" type="submit">Archiver ce contact</button>
              </form>
            </details>
          </article>
        ))}</div>}
        <div className="workspace-create"><p className="eyebrow">NOUVEAU CONTACT</p><CreateContactForm organizationId={organizationId} /></div>
      </section>
      <section className="workspace-section" id="operations">
        <div className="workspace-section-heading"><div><p className="eyebrow">GESTION COMMERCIALE</p><h2>Créer un document</h2></div><div className="workspace-header-actions"><Link className="quiet-button" href="/app">Tous les espaces</Link><Link className="quiet-button" href={`/app/${organizationId}/files`}>Coffre privé ↗</Link></div></div>
        <div className="workspace-create"><CreateSalesDocumentForm organizationId={organizationId} contacts={contacts ?? []} /></div>
      </section>
      <section className="workspace-section pactora-pulse-section" aria-labelledby="pactora-pulse-title">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">SIGNATURE D’ACTIVITÉ · 06 MOIS</p><h2 id="pactora-pulse-title">Le rythme de votre activité</h2></div>
          <div className="pulse-total"><strong>{activityTotal}</strong><span>documents créés</span></div>
        </div>
        {activityError ? <p className="auth-error">Les données d’activité ne sont pas disponibles.</p> : (
          <div className="pactora-pulse-chart">
            <div className="pulse-chart-summary"><span>Évolution mensuelle</span><span>{(activityRows?.length ?? 0) >= 1000 ? "Échantillon : 1 000 derniers documents" : "Source : vos documents"}</span></div>
            <svg className="pulse-chart-svg" viewBox="0 0 600 140" role="img" aria-label={monthlyActivity.map((month) => `${month.label} : ${month.count} documents`).join(", ")}>
              <path className="pulse-chart-gridline" d="M30 30H570 M30 70H570 M30 110H570" />
              <polyline className="pulse-chart-line" points={activityPoints} />
              {monthlyActivity.map((month, index) => <circle key={month.key} className="pulse-chart-point" cx={30 + index * 108} cy={110 - (month.count / activityMax) * 80} r="4.5" />)}
            </svg>
            <div className="pulse-chart-months">{monthlyActivity.map((month) => <div key={month.key}><strong>{month.count}</strong><span>{month.label}</span></div>)}</div>
          </div>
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
