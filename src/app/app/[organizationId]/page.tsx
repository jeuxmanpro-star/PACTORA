import Link from "next/link";
import { PactoraMark } from "@/app/pactora-mark";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSalesDocumentForm } from "./create-document-form";
import { CreateContactForm } from "./create-contact-form";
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
    .select("id, display_name, kind")
    .eq("organization_id", organizationId)
    .is("archived_at", null)
    .order("display_name", { ascending: true });

  const { data: documents, error: documentsError } = await supabase
    .from("sales_documents")
    .select("id, document_number, document_type, status, issue_date, total_minor, currency")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(10);

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="auth-brand" href="/app"><PactoraMark size={34} /> PACTORA</Link>
        <form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form>
      </header>
      <section className="workspace-intro">
        <p className="eyebrow">ORGANISATION / {organization.slug.toUpperCase()}</p>
        <h1>{organization.name}</h1>
        <p>Gérez les documents et les opérations de cet espace.</p>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">CARNET DE CONTACTS</p><h2>Clients et fournisseurs</h2></div><span>{contacts?.length ?? 0} contact(s)</span></div>
        {contactsError ? <p className="auth-error">Impossible de charger les contacts.</p> : <div className="contact-list">{(contacts ?? []).map((contact) => <article className="contact-card" key={contact.id}><span className="organization-mark">{contact.display_name.slice(0, 1).toUpperCase()}</span><div><h3>{contact.display_name}</h3><p>{contact.kind === "both" ? "Client et fournisseur" : contact.kind === "customer" ? "Client" : "Fournisseur"}</p></div></article>)}</div>}
        <div className="workspace-create"><p className="eyebrow">NOUVEAU CONTACT</p><CreateContactForm organizationId={organizationId} /></div>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">GESTION COMMERCIALE</p><h2>Créer un document</h2></div><div className="workspace-header-actions"><Link className="quiet-button" href="/app">Tous les espaces</Link><Link className="quiet-button" href={`/app/${organizationId}/files`}>Coffre privé ↗</Link></div></div>
        <div className="workspace-create"><CreateSalesDocumentForm organizationId={organizationId} contacts={contacts ?? []} /></div>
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
    </main>
  );
}
