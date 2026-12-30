import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { ExpenseApprovalForm, ExpensePaymentForm } from "../../expense-forms";
import { SupplierCreditAllocation } from "../../supplier-credit-allocation";
import { ExpenseEvidenceUpload } from "./expense-evidence";

export const dynamic = "force-dynamic";

const categoryLabels: Record<string,string> = {
  rent:"Loyer",utilities:"Eau et électricité",payroll:"Personnel",transport:"Transport",
  supplies:"Fournitures",equipment:"Équipements",marketing:"Marketing",telecom:"Télécommunications",
  taxes:"Impôts et taxes",insurance:"Assurances",maintenance:"Maintenance",
  professional_services:"Services professionnels",other:"Autres",
};
const statusLabels: Record<string,string> = {
  draft:"Brouillon",approved:"Approuvée",partially_paid:"Partiellement payée",paid:"Payée",void:"Annulée",
};
const methodLabels: Record<string,string> = {
  cash:"Espèces",bank_transfer:"Virement bancaire",mobile_money:"Mobile money",
  card:"Carte",cheque:"Chèque",other:"Autre",
};

export default async function ExpenseDetailPage({params}:{params:Promise<{organizationId:string;expenseId:string}>}) {
  const {organizationId,expenseId}=await params;
  let supabase;
  try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
  const {data:auth}=await supabase.auth.getUser();
  if(!auth.user)redirect("/auth/sign-in");

  const {data:membership}=await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active")notFound();

  const [{data:expense,error},{data:organization},{data:lines},{data:payments},{data:attachments,error:attachmentsError}]=await Promise.all([
    supabase.from("expenses").select("id,organization_id,expense_number,supplier_contact_id,category,description,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,notes,created_at,approved_at").eq("id",expenseId).eq("organization_id",organizationId).is("archived_at",null).maybeSingle(),
    supabase.from("organizations").select("id,name,timezone").eq("id",organizationId).maybeSingle(),
    supabase.from("expense_lines").select("id,position,description,quantity,unit_price_minor,tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor").eq("expense_id",expenseId).eq("organization_id",organizationId).order("position"),
    supabase.from("expense_payments").select("id,amount_minor,currency,payment_date,method,reference,notes,created_at").eq("expense_id",expenseId).eq("organization_id",organizationId).order("payment_date",{ascending:false}).order("created_at",{ascending:false}),
    supabase.from("expense_attachments").select("id,storage_path,original_filename,mime_type,byte_size,checksum_sha256,created_at").eq("expense_id",expenseId).eq("organization_id",organizationId).order("created_at",{ascending:false}),
  ]);
  if(error||!expense||!organization)notFound();
  const {data:cashAccounts,error:cashAccountsError}=await supabase.from("cash_accounts").select("id,name").eq("organization_id",organizationId).eq("currency",expense.currency).eq("status","active").order("name");
  const {data:supplier}=expense.supplier_contact_id
    ? await supabase.from("business_contacts").select("display_name,email,phone").eq("id",expense.supplier_contact_id).eq("organization_id",organizationId).maybeSingle()
    : {data:null};
  const {data:creditNotes,error:creditNotesError}=expense.supplier_contact_id
    ? await supabase.from("supplier_credit_notes").select("id,credit_note_reference,received_on,amount_minor").eq("organization_id",organizationId).eq("supplier_contact_id",expense.supplier_contact_id).eq("currency",expense.currency).order("received_on",{ascending:false}).limit(100)
    : {data:[],error:null};
  const creditNoteIds=(creditNotes??[]).map(note=>note.id);
  const {data:creditAllocations,error:creditAllocationsError}=creditNoteIds.length
    ? await supabase.from("supplier_credit_note_allocations").select("id,credit_note_id,expense_id,amount_minor,allocated_at").eq("organization_id",organizationId).in("credit_note_id",creditNoteIds).order("allocated_at",{ascending:false})
    : {data:[],error:null};
  const {data:expenseCreditAllocations,error:expenseCreditAllocationsError}=await supabase.from("supplier_credit_note_allocations").select("id,credit_note_id,amount_minor,allocated_at").eq("organization_id",organizationId).eq("expense_id",expenseId).order("allocated_at",{ascending:false});
  const expenseCreditNoteIds=(expenseCreditAllocations??[]).map(a=>a.credit_note_id);
  const {data:expenseCreditNotes,error:expenseCreditNotesError}=expenseCreditNoteIds.length
    ? await supabase.from("supplier_credit_notes").select("id,credit_note_reference").eq("organization_id",organizationId).in("id",expenseCreditNoteIds)
    : {data:[],error:null};
  const paid=(payments??[]).reduce((sum,p)=>sum+BigInt(String(p.amount_minor)),0n);
  const appliedCredit=(expenseCreditAllocations??[]).reduce((sum,a)=>sum+BigInt(String(a.amount_minor)),0n);
  const total=BigInt(String(expense.total_minor));
  const balance=total>paid+appliedCredit?total-paid-appliedCredit:0n;
  const creditsAvailable=(creditNotes??[]).map(note=>{
    const used=(creditAllocations??[]).filter(a=>a.credit_note_id===note.id).reduce((sum,a)=>sum+BigInt(String(a.amount_minor)),0n);
    return {...note,available_minor:(BigInt(String(note.amount_minor))-used).toString()};
  }).filter(note=>BigInt(note.available_minor)>0n);
  const appliedCreditEntries=(expenseCreditAllocations??[]).map(a=>({...a,reference:expenseCreditNotes?.find(note=>note.id===a.credit_note_id)?.credit_note_reference??"Avoir fournisseur"}));
  const canManage=["owner","admin","manager"].includes(membership.role);
  const canEdit=membership.role!=="viewer";
  const attachmentLinks=await Promise.all((attachments??[]).map(async attachment=>{
    const {data}=await supabase.storage.from("pactora-expense-evidence").createSignedUrl(attachment.storage_path,300);
    return {...attachment,url:data?.signedUrl??null};
  }));
  const paymentAccounts=(cashAccounts??[]).map(account=>({id:account.id,name:account.name}));
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=(todayParts.find(p=>p.type==="year")?.value??"")+"-"+(todayParts.find(p=>p.type==="month")?.value??"")+"-"+(todayParts.find(p=>p.type==="day")?.value??"");

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="expenses" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)}>
    <main className="workspace-content expense-page expense-detail-page">
      <div className="expense-detail-back"><Link href={"/app/"+organizationId+"/expenses"}>← Retour au registre des dépenses</Link></div>
      <section className="workspace-intro"><p className="eyebrow">DÉCAISSEMENTS / {expense.expense_number}</p><h1>{expense.description}</h1><p>{categoryLabels[expense.category]??expense.category} · Émise le {expense.issue_date}{expense.due_date?" · Échéance "+expense.due_date:""}</p></section>
      <section className="expense-detail-overview">
        <div><small>STATUT</small><strong className={"expense-status expense-status-"+expense.status}>{statusLabels[expense.status]??expense.status}</strong></div>
        <div><small>MONTANT TOTAL</small><strong>{formatMinorAmount(total,expense.currency)}</strong></div>
        <div><small>DÉCAISSÉ</small><strong>{formatMinorAmount(paid,expense.currency)}</strong></div>
         <div><small>AVOIRS AFFECTÉS</small><strong>{formatMinorAmount(appliedCredit,expense.currency)}</strong></div>
        <div><small>RESTE À RÉGLER</small><strong>{formatMinorAmount(balance,expense.currency)}</strong></div>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">INFORMATIONS</p><h2>Fiche de dépense</h2></div><span>{expense.currency}</span></div>
        <div className="expense-detail-grid">
          <div><small>FOURNISSEUR</small><strong>{supplier?.display_name??"Non renseigné"}</strong>{supplier?.email&&<span>{supplier.email}</span>}{supplier?.phone&&<span>{supplier.phone}</span>}</div>
          <div><small>DATE D&apos;ENREGISTREMENT</small><strong>{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short"}).format(new Date(expense.created_at))}</strong></div>
          <div><small>APPROBATION</small><strong>{expense.approved_at?new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short"}).format(new Date(expense.approved_at)):"En attente"}</strong></div>
          <div><small>RÉFÉRENCE INTERNE</small><strong>{expense.expense_number}</strong></div>
        </div>
        {expense.notes&&<div className="expense-detail-notes"><small>NOTES</small><p>{expense.notes}</p></div>}
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">DÉCOMPOSITION</p><h2>Lignes de dépense</h2></div><span>{lines?.length??0} ligne(s)</span></div>
        {lines?.length?<div className="expense-table-wrap"><table className="expense-table"><thead><tr><th>Désignation</th><th>Quantité</th><th>Prix unitaire</th><th>Taxe</th><th>Sous-total</th><th>Total</th></tr></thead><tbody>{lines.map(line=><tr key={line.id}><td>{line.description}</td><td>{line.quantity}</td><td>{formatMinorAmount(line.unit_price_minor,expense.currency)}</td><td>{line.tax_rate}%</td><td>{formatMinorAmount(line.line_subtotal_minor,expense.currency)}</td><td>{formatMinorAmount(line.line_total_minor,expense.currency)}</td></tr>)}</tbody><tfoot><tr><th colSpan={4}>Total</th><th>{formatMinorAmount(expense.subtotal_minor,expense.currency)}</th><th>{formatMinorAmount(total,expense.currency)}</th></tr></tfoot></table></div>:<p className="expense-muted">Aucune ligne détaillée n&apos;est disponible.</p>}
        <div className="expense-tax-summary"><span>Sous-total <strong>{formatMinorAmount(expense.subtotal_minor,expense.currency)}</strong></span><span>Taxes <strong>{formatMinorAmount(expense.tax_minor,expense.currency)}</strong></span><span>Total TTC <strong>{formatMinorAmount(total,expense.currency)}</strong></span></div>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL APPEND-ONLY</p><h2>Décaissements</h2></div><span>{payments?.length??0} opération(s)</span></div>
        {payments?.length?<div className="expense-list">{payments.map(payment=><article className="expense-payment-entry" key={payment.id}><div><strong>{formatMinorAmount(payment.amount_minor,payment.currency)}</strong><span>{payment.payment_date} · {methodLabels[payment.method]??payment.method}</span>{payment.reference&&<small>Référence : {payment.reference}</small>}{payment.notes&&<small>{payment.notes}</small>}</div><span className="expense-status expense-status-paid">Enregistré</span></article>)}</div>:<div className="workspace-empty"><h3>Aucun paiement enregistré.</h3><p>Les décaissements seront consignés ici après approbation.</p></div>}
      </section>
             {creditNotesError||creditAllocationsError||expenseCreditAllocationsError||expenseCreditNotesError?<section className="workspace-section"><p className="auth-error">Impossible de charger les avoirs fournisseurs. Le solde présenté ne peut pas être considéré comme complet.</p></section>:<>
         {appliedCreditEntries.length>0&&<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL D&apos;IMPUTATION</p><h2>Avoirs fournisseurs affectés</h2></div><span>{appliedCreditEntries.length} affectation(s)</span></div><div className="expense-list">{appliedCreditEntries.map(item=><article className="expense-payment-entry" key={item.id}><div><strong>{formatMinorAmount(item.amount_minor,expense.currency)}</strong><span>{item.reference} · {new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short"}).format(new Date(item.allocated_at))}</span></div><span className="expense-status expense-status-paid">Affecté</span></article>)}</div></section>}
         {canManage&&["approved","partially_paid"].includes(expense.status)&&creditsAvailable.length>0&&<SupplierCreditAllocation organizationId={organizationId} expenseId={expenseId} currency={expense.currency} credits={creditsAvailable} canManage={canManage}/>}
       </>}
<section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">PIÈCES JUSTIFICATIVES / ORIGINAUX</p><h2>Reçus et factures fournisseurs</h2></div><span>{attachments?.length??0} fichier(s)</span></div>
        {attachmentsError?<p className="auth-error">Le registre des justificatifs est indisponible. Vérifiez que la migration des pièces justificatives est appliquée.</p>:attachmentLinks.length?<div className="expense-list">{attachmentLinks.map(attachment=><article className="expense-payment-entry" key={attachment.id}><div><strong>{attachment.original_filename}</strong><span>{attachment.mime_type} · {(attachment.byte_size/1024/1024).toFixed(2)} Mo · {new Date(attachment.created_at).toLocaleString("fr-FR")}</span><small>SHA-256 : {attachment.checksum_sha256}</small></div>{attachment.url?<a className="expense-open-detail" href={attachment.url} target="_blank" rel="noreferrer">Ouvrir le fichier ↗</a>:<span className="expense-muted">Lien temporairement indisponible</span>}</article>)}</div>:<div className="workspace-empty"><h3>Aucun justificatif original conservé.</h3><p>Ajoutez la photo ou le PDF du reçu fournisseur pour conserver la preuve source avec cette dépense.</p></div>}
        {canEdit&&expense.status!=="void"&&<ExpenseEvidenceUpload organizationId={organizationId} expenseId={expenseId}/>}
        <p className="expense-footnote">Les fichiers sont privés. Les liens de consultation expirent après 5 minutes. Les métadonnées et empreintes des justificatifs enregistrés sont append-only.</p>
      </section>
      {canManage&&expense.status==="draft"&&<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">CONTRÔLE</p><h2>Approbation</h2></div></div><p className="expense-muted">L&apos;approbation verrouille les conditions financières de cette dépense.</p><ExpenseApprovalForm organizationId={organizationId} expenseId={expenseId}/></section>}
      {canManage&&["approved","partially_paid"].includes(expense.status)&&balance>0n&&<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">SORTIE DE TRÉSORERIE</p><h2>Enregistrer un paiement</h2></div><span>Solde : {formatMinorAmount(balance,expense.currency)}</span></div>{cashAccountsError?<p className="auth-error">Impossible de charger les comptes de trésorerie. Aucun décaissement n’est proposé.</p>:<ExpensePaymentForm organizationId={organizationId} expenseId={expenseId} currency={expense.currency} today={today} accounts={paymentAccounts}/>}</section>}
      <p className="expense-footnote">Les conditions approuvées et les écritures de paiement sont protégées par les règles de la base de données. Une correction d&apos;un paiement existant ne se fait pas par modification ou suppression de cette écriture.</p>
    </main>
  </WorkspaceShell>;
}
