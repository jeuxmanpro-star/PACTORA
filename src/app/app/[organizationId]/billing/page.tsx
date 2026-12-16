import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { CreateSalesDocumentForm } from "../create-document-form";
import { SalesDocumentWorkspace } from "./sales-document-workspace";

export const dynamic = "force-dynamic";

export default async function BillingPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name,currency_code,timezone").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();

  const canEditOperations = membership.role !== "viewer";
  const canManageFinance = ["owner", "admin", "manager"].includes(membership.role);
  const [{ data: documents, error: documentsError }, { count: documentCount }, { count: invoiceCount }, { count: quoteCount }, { data: contacts, error: contactsError }] = await Promise.all([
    supabase.from("sales_documents")
      .select("id,document_number,document_type,status,issue_date,due_date,total_minor,currency,contact_id")
      .eq("organization_id", organizationId)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("sales_documents").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).is("archived_at", null),
    supabase.from("sales_documents").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("document_type", "invoice").is("archived_at", null),
    supabase.from("sales_documents").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("document_type", "quote").is("archived_at", null),
    supabase.from("business_contacts").select("id,display_name,kind").eq("organization_id", organizationId).is("archived_at", null).order("display_name"),
  ]);
  const contactIds = [...new Set((documents ?? []).map((document) => document.contact_id).filter((id): id is string => Boolean(id)))];
  const contactNames = new Map((contacts ?? []).map((contact) => [contact.id, contact.display_name]));
  const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${todayParts.find((part) => part.type === "year")?.value}-${todayParts.find((part) => part.type === "month")?.value}-${todayParts.find((part) => part.type === "day")?.value}`;
  const rows = (documents ?? []).map((document) => ({
    ...document,
    contact_name: document.contact_id ? contactNames.get(document.contact_id) ?? "Contact indisponible" : "Sans contact associé",
  }));

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="billing" canManageTeam={["owner", "admin"].includes(membership.role)} canViewAudit={["owner", "admin"].includes(membership.role)} canManageFinance={canManageFinance}>
      <main className="workspace-content billing-page">
        <section className="billing-hero" data-glass-host="">
          <GlassLayer material="tinted" tint={0.25} swell={true} pull={false} optics={{ refraction: 1.35, rimShine: 0.55 }} />
          <div className="billing-hero-copy">
            <p className="eyebrow">ESPACE COMMERCIAL / FACTURATION</p>
            <h1>Vos documents.<br/><span>Votre maîtrise.</span></h1>
            <p>Devis, factures et opérations commerciales réunis dans un espace clair, sécurisé et vivant.</p>
            <a className="billing-hero-link" href="#billing-create">Créer un document <span aria-hidden="true">↗</span></a>
          </div>
          <div className="billing-hero-orb" aria-hidden="true"><span>P</span><i/><b/></div>
          <span className="billing-hero-index">PACTORA / COMMERCIAL — 01</span>
        </section>

        <section className="billing-metrics" aria-label="Indicateurs commerciaux">
          <article className="billing-metric billing-metric-primary" data-glass-host=""><GlassLayer material="tinted" tint={0.2} swell={true} pull={false} optics={{ refraction: 1.2, rimShine: 0.4 }}/><span>DOCUMENTS ACTIFS</span><strong>{documentsError ? "—" : (documentCount ?? 0).toLocaleString("fr-FR")}</strong><small>Documents non archivés</small></article>
          <article className="billing-metric" data-glass-host=""><GlassLayer material="tinted" tint={0.16} swell={true} pull={false} optics={{ refraction: 1.15, rimShine: 0.35 }}/><span>FACTURES</span><strong>{documentsError ? "—" : (invoiceCount ?? 0).toLocaleString("fr-FR")}</strong><small>Factures enregistrées</small></article>
          <article className="billing-metric" data-glass-host=""><GlassLayer material="tinted" tint={0.16} swell={true} pull={false} optics={{ refraction: 1.15, rimShine: 0.35 }}/><span>DEVIS</span><strong>{documentsError ? "—" : (quoteCount ?? 0).toLocaleString("fr-FR")}</strong><small>Devis enregistrés</small></article>
          <article className="billing-metric"><span>DEVISE PRINCIPALE</span><strong>{organization.currency_code}</strong><small>Devise de l’organisation</small></article>
        </section>

        <section className="billing-list-section">
          <div className="billing-section-heading"><div><p className="eyebrow">VOTRE REGISTRE</p><h2>Documents commerciaux</h2><p>Les 100 documents les plus récents de cette organisation.</p></div><Link href={`/app/${organizationId}/files`} className="billing-secondary-link">Ouvrir le coffre ↗</Link></div>
          {documentsError ? <div className="workspace-empty"><h3>Registre indisponible</h3><p>Les documents n’ont pas pu être chargés. Vérifiez les migrations et les autorisations de votre organisation.</p></div> : <SalesDocumentWorkspace organizationId={organizationId} documents={rows} />}
        </section>

        <section className="billing-create-section" id="billing-create">
          <div className="billing-section-heading"><div><p className="eyebrow">NOUVELLE OPÉRATION</p><h2>Créer un document</h2><p>Préparez une facture, un devis ou un autre document commercial.</p></div><span className="billing-create-mark">02 / 02</span></div>
          {canEditOperations ? contactsError ? <p className="auth-error">Les contacts ne sont pas disponibles. Vous pouvez créer un document sans contact associé.</p> : <div className="billing-create-panel"><CreateSalesDocumentForm organizationId={organizationId} contacts={contacts ?? []} currencyCode={organization.currency_code} today={today}/></div> : <p className="team-governance-note">Votre rôle autorise la consultation, mais pas la création de documents.</p>}
        </section>
        <p className="billing-footnote">Les indicateurs et les documents affichés proviennent des enregistrements de votre organisation. Les montants sont conservés dans leur devise d’origine.</p>
      </main>
    </WorkspaceShell>
  );
}
