import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { AddStatementLineForm, AttachReconciliationDocumentForm, CloseReconciliationForm, ImportStatementCsvForm, OpenReconciliationDiscrepancyForm, OpenReconciliationForm, ResolveReconciliationDiscrepancyForm } from "../../cash-reconciliation-forms";
import { AllocateStatementLineForm, RecordBankFeeForm } from "../../cash-reconciliation-allocation-forms";
import { CashReconciliationRulesPanel, type ReconciliationRule, type ReconciliationRuleMatch, type CashReconciliationRulePreset } from "../../cash-reconciliation-rule-forms";

export const dynamic = "force-dynamic";

type Account={id:string;name:string;currency:string;status:string};
type Session={id:string;account_id:string;period_start:string;period_end:string;statement_opening_balance_minor:number|string;statement_closing_balance_minor:number|string;currency:string;status:"open"|"closed";matched_count:number;unmatched_count:number;ledger_closing_balance_minor:number|string|null;difference_minor:number|string|null;created_at:string;closed_at:string|null};
type Line={id:string;reconciliation_id:string;transaction_date:string;description:string;external_reference:string|null;direction:"in"|"out";amount_minor:number|string;currency:string;matched_source_type:string|null;matched_movement_id:string|null};
type Suggestion={reconciliation_id:string;line_id:string;movement_id:string;source_type:string;movement_date:string;direction:"in"|"out";amount_minor:number|string;remaining_amount_minor:number|string;currency:string;description:string;confidence_score:number;matchable:boolean;reasons:string[]};
type Allocation={id:string;line_id:string;source_type:string;movement_id:string;amount_minor:number|string;created_at:string};
type BankFee={id:string;line_id:string;expense_id:string;payment_id:string;amount_minor:number|string;currency:string;created_at:string};
type DocumentOption={id:string;original_filename:string;title:string};
type Evidence={id:string;reconciliation_id:string;line_id:string|null;document_version_id:string;label:string;created_at:string;document_versions:{original_filename:string;mime_type:string}|null};
type Discrepancy={id:string;reconciliation_id:string;line_id:string|null;category:string;title:string;details:string;status:"open"|"resolved"|"dismissed";resolution_note:string|null;created_at:string};

type PageResult<T>={data:T[]|null;error:{message:string}|null};
async function fetchAllPages<T>(loadPage:(from:number,to:number)=>Promise<PageResult<T>>):Promise<PageResult<T>> {
 const pageSize=1000, maximumRows=10000, rows:T[]=[];
 for(let from=0;from<=maximumRows;from+=pageSize) {
  const {data,error}=await loadPage(from,from+pageSize-1);
  if(error)return {data:null,error};
  const page=data??[];
  if(from===maximumRows&&page.length)return {data:null,error:{message:"Collection exceeds the 10,000-row reconciliation view limit."}};
  rows.push(...page);
  if(page.length<pageSize)return {data:rows,error:null};
 }
 return {data:rows,error:null};
}


function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
 const groups = new Map<string, T[]>();
 for (const item of items) {
  const key = keyOf(item);
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
 }
 return groups;
}


export default async function CashReconciliationPage({params}:{params:Promise<{organizationId:string}>}) {
 const {organizationId}=await params;
 let supabase;
 try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser();
 if(!auth.user) redirect("/auth/sign-in");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status")
  .eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role)) notFound();
 const {data:organization}=await supabase.from("organizations").select("id,name,timezone")
  .eq("id",organizationId).maybeSingle();
 if(!organization) notFound();
 const [{data:accounts,error:accountError},{data:sessions,error:sessionError},{data:lines,error:lineError},{data:suggestions,error:suggestionError},{data:documents,error:documentError},{data:evidence,error:evidenceError},{data:discrepancies,error:discrepancyError},{data:allocations,error:allocationError},{data:bankFees,error:bankFeeError},{data:rules,error:rulesError},{data:ruleMatches,error:ruleMatchesError},{data:presets,error:presetsError}]=await Promise.all([
  supabase.from("cash_accounts").select("id,name,currency,status").eq("organization_id",organizationId).order("name") as unknown as Promise<{data:Account[]|null;error:{message:string}|null}>,
  supabase.from("cash_reconciliations").select("id,account_id,period_start,period_end,statement_opening_balance_minor,statement_closing_balance_minor,currency,status,matched_count,unmatched_count,ledger_closing_balance_minor,difference_minor,created_at,closed_at").eq("organization_id",organizationId).order("period_end",{ascending:false}).limit(50) as unknown as Promise<{data:Session[]|null;error:{message:string}|null}>,
  fetchAllPages<Line>((from,to)=>supabase.from("cash_reconciliation_lines").select("id,reconciliation_id,transaction_date,description,external_reference,direction,amount_minor,currency,matched_source_type,matched_movement_id").eq("organization_id",organizationId).order("transaction_date",{ascending:false}).order("id",{ascending:false}).range(from,to) as unknown as Promise<PageResult<Line>>) ,
  fetchAllPages<Suggestion>((from,to)=>supabase.rpc("suggest_cash_reconciliation_matches",{target_organization_id:organizationId}).order("line_id").order("movement_id").range(from,to) as unknown as Promise<PageResult<Suggestion>>) ,
  supabase.from("document_versions").select("id,original_filename,documents!inner(title,status)").eq("organization_id",organizationId).eq("documents.status","active").order("created_at",{ascending:false}).limit(100) as unknown as Promise<{data:{id:string;original_filename:string;documents:{title:string;status:string}}[]|null;error:{message:string}|null}>,
  fetchAllPages<Evidence>((from,to)=>supabase.from("cash_reconciliation_evidence").select("id,reconciliation_id,line_id,document_version_id,label,created_at,document_versions(original_filename,mime_type)").eq("organization_id",organizationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to) as unknown as Promise<PageResult<Evidence>>) ,
  fetchAllPages<Discrepancy>((from,to)=>supabase.from("cash_reconciliation_discrepancies").select("id,reconciliation_id,line_id,category,title,details,status,resolution_note,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).range(from,to) as unknown as Promise<PageResult<Discrepancy>>) ,
  fetchAllPages<Allocation>((from,to)=>supabase.from("cash_reconciliation_line_allocations").select("id,line_id,source_type,movement_id,amount_minor,created_at").eq("organization_id",organizationId).order("created_at",{ascending:true}).order("id",{ascending:true}).range(from,to) as unknown as Promise<PageResult<Allocation>>) ,
  fetchAllPages<BankFee>((from,to)=>supabase.from("cash_reconciliation_bank_fees").select("id,line_id,expense_id,payment_id,amount_minor,currency,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).range(from,to) as unknown as Promise<PageResult<BankFee>>) ,
  supabase.from("cash_reconciliation_rules").select("id,account_id,name,description,direction,match_field,match_operator,match_value,min_amount_minor,max_amount_minor,currency,suggested_category,priority,enabled").eq("organization_id",organizationId).order("priority",{ascending:true}).order("name") as unknown as Promise<{data:ReconciliationRule[]|null;error:{message:string}|null}>,
  fetchAllPages<ReconciliationRuleMatch>((from,to)=>supabase.rpc("suggest_cash_reconciliation_rules",{target_organization_id:organizationId}).order("line_id").order("rule_id").range(from,to) as unknown as Promise<PageResult<ReconciliationRuleMatch>>) ,
  supabase.from("cash_reconciliation_rule_presets").select("preset_key,provider_code,provider_name,region,display_name,description,match_field,match_operator,match_value,direction,suggested_category,currency,priority,sort_order").order("sort_order",{ascending:true}) as unknown as Promise<{data:CashReconciliationRulePreset[]|null;error:{message:string}|null}>,
 ]);
 const error=accountError||sessionError||lineError||suggestionError||documentError||evidenceError||discrepancyError||allocationError||bankFeeError||rulesError||ruleMatchesError||presetsError;
 const accountNames=new Map((accounts??[]).map(a=>[a.id,a.name]));
 const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone??"UTC",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=`${todayParts.find(p=>p.type==="year")?.value}-${todayParts.find(p=>p.type==="month")?.value}-${todayParts.find(p=>p.type==="day")?.value}`;
 const sessionsList=sessions??[], linesList=lines??[], suggestionsList=suggestions??[];
 const documentOptions=(documents??[]).map(item=>({id:item.id,original_filename:item.original_filename,title:item.documents.title}));
 const evidenceList=evidence??[], discrepancyList=discrepancies??[], allocationList=allocations??[], bankFeeList=bankFees??[];
 const linesBySession=groupBy(linesList,line=>line.reconciliation_id);
 const allocationsByLine=groupBy(allocationList,item=>item.line_id);
 const suggestionsByLine=groupBy(suggestionsList,item=>item.line_id);
 const evidenceByLine=groupBy(evidenceList,item=>item.line_id??"");
 const evidenceBySession=groupBy(evidenceList,item=>item.reconciliation_id);
 const discrepanciesByLine=groupBy(discrepancyList,item=>item.line_id??"");
 const discrepanciesBySession=groupBy(discrepancyList,item=>item.reconciliation_id);
 const bankFeesByLine=groupBy(bankFeeList,item=>item.line_id);
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="cash" canManageFinance>
  <main className="workspace-content cash-page">
   <section className="workspace-intro">
    <p className="eyebrow">TRÉSORERIE / CONTRÔLE BANCAIRE</p>
    <h1>Rapprochement des relevés</h1>
    <p>Comparez les lignes de vos relevés aux mouvements réellement enregistrés dans Pactora. Aucun mouvement financier n’est créé par l’import ou la saisie du relevé.</p>
    <p><Link href={`/app/${organizationId}/cash`}>← Retour à la trésorerie</Link></p>
   </section>
   {error?<section className="workspace-section"><p className="auth-error">Le rapprochement n’est pas encore disponible : vérifiez que la migration bancaire est appliquée et que les droits sont actifs.</p></section>:<>
    <section className="workspace-section">
     <div className="workspace-section-heading"><div><p className="eyebrow">NOUVEAU RELEVÉ</p><h2>Ouvrir une période</h2></div><span>{sessionsList.length} session(s)</span></div>
     <div className="workspace-create"><OpenReconciliationForm organizationId={organizationId} accounts={accounts??[]} today={today}/></div>
    </section>
    <CashReconciliationRulesPanel organizationId={organizationId} accounts={accounts??[]} rules={rules??[]} matches={ruleMatches??[]} presets={presets??[]}/>
    <section className="workspace-section">
     <div className="workspace-section-heading"><div><p className="eyebrow">CONTRÔLE DES COMPTES</p><h2>Sessions de rapprochement</h2></div><span>{sessionsList.filter(s=>s.status==="open").length} ouverte(s)</span></div>
     {!sessionsList.length?<div className="workspace-empty"><p>Aucun relevé enregistré. Ouvrez une période pour commencer.</p></div>:sessionsList.map(session=>{
      const sessionLines=linesBySession.get(session.id)??[];
      return <article className="workspace-section cash-reconciliation-session" key={session.id}>
       <div className="workspace-section-heading"><div><p className="eyebrow">{accountNames.get(session.account_id)??"Compte" } · {session.currency}</p><h3>{session.period_start} → {session.period_end}</h3></div><span className={session.status==="closed"?"cash-state cash-state-active":"cash-state"}>{session.status==="closed"?"Clôturé":"En cours"}</span></div>
       <div className="cash-total-strip">
        <article><small>SOLDE INITIAL RELEVÉ</small><strong>{formatMinorAmount(BigInt(String(session.statement_opening_balance_minor)),session.currency)}</strong></article>
        <article><small>SOLDE FINAL RELEVÉ</small><strong>{formatMinorAmount(BigInt(String(session.statement_closing_balance_minor)),session.currency)}</strong></article>
        <article><small>LIGNES RAPPROCHÉES</small><strong>{session.matched_count}</strong><span>{session.unmatched_count} restante(s)</span></article>
        {session.status==="closed"&&<article><small>ÉCART FINAL</small><strong>{formatMinorAmount(BigInt(String(session.difference_minor??0)),session.currency)}</strong></article>}
       </div>
       {session.status==="open"&&<div className="workspace-create"><h4>Ajouter une ligne de relevé</h4><AddStatementLineForm organizationId={organizationId} reconciliationId={session.id} currency={session.currency} today={today}/><details className="cash-reconciliation-import"><summary>Importer un fichier CSV</summary><ImportStatementCsvForm organizationId={organizationId} reconciliationId={session.id} currency={session.currency}/></details></div>}
       <div className="cash-reconciliation-lines">
        <h4>Lignes du relevé ({sessionLines.length})</h4>
        {!sessionLines.length?<p className="workspace-empty">Aucune ligne saisie.</p>:sessionLines.map(line=>{const lineAllocations=allocationsByLine.get(line.id)??[];const allocatedMinor=lineAllocations.reduce((sum,item)=>sum+BigInt(String(item.amount_minor)),0n);const remainingMinor=BigInt(String(line.amount_minor))-allocatedMinor;const fullyAllocated=remainingMinor===0n;return <article className="cash-unattributed-row" key={line.id}>
         <div className="cash-unattributed-main"><div className="cash-unattributed-heading"><strong>{line.description}</strong><span className={fullyAllocated?"cash-state cash-state-active":"cash-state"}>{fullyAllocated?"Affectée":allocatedMinor>0n?"Partielle":"À rapprocher"}</span></div>
          <p>{line.transaction_date}{line.external_reference?" · "+line.external_reference:""}</p>
          <b className={line.direction==="in"?"cash-movement-in":"cash-movement-out"}>{line.direction==="in"?"+":"−"}{formatMinorAmount(BigInt(String(line.amount_minor)),line.currency)}</b><p className="cash-form-note">Affecté : {formatMinorAmount(allocatedMinor,line.currency)} · Reste : {formatMinorAmount(remainingMinor,line.currency)}</p>
         </div>
         {session.status==="open"&&remainingMinor>0n&&<AllocateStatementLineForm organizationId={organizationId} lineId={line.id} transactionDate={line.transaction_date} direction={line.direction} currency={line.currency} remainingMinor={remainingMinor.toString()} allocations={lineAllocations} suggestions={suggestionsByLine.get(line.id)??[]}/>}
         {bankFeesByLine.get(line.id)?.[0]?<p className="cash-bank-fee-recorded">Frais bancaires comptabilisés · {formatMinorAmount(BigInt(String(bankFeesByLine.get(line.id)?.[0]!.amount_minor)),line.currency)} · <Link href={`/app/${organizationId}/expenses/${bankFeesByLine.get(line.id)?.[0]!.expense_id}`}>Voir la dépense</Link></p>:session.status==="open"&&line.direction==="out"&&remainingMinor>0n&&<RecordBankFeeForm organizationId={organizationId} lineId={line.id} statementDescription={line.description}/>}

         <div className="cash-reconciliation-line-evidence">
          {(evidenceByLine.get(line.id) ?? []).map(item=><p key={item.id} className="cash-form-note">📎 {item.label} · {item.document_versions?.original_filename??"Document privé"}</p>)}
          {session.status==="open"&&<AttachReconciliationDocumentForm organizationId={organizationId} reconciliationId={session.id} lineId={line.id} documents={documentOptions}/>}
          {(discrepanciesByLine.get(line.id) ?? []).map(item=><article className="cash-unattributed-row" key={item.id}>
           <div className="cash-unattributed-main"><strong>{item.title}</strong><p>{item.details}</p></div>
           {session.status==="open"&&<ResolveReconciliationDiscrepancyForm organizationId={organizationId} discrepancy={item}/>}
          </article>)}
          {session.status==="open"&&<OpenReconciliationDiscrepancyForm organizationId={organizationId} reconciliationId={session.id} lineId={line.id}/>}
         </div>
        </article>;})}
       </div>
       <section className="workspace-create cash-reconciliation-evidence">
        <h4>Justificatifs et pièces de preuve</h4>
        {(evidenceBySession.get(session.id) ?? []).map(item=><p key={item.id} className="cash-form-note">📎 {item.label} · {item.document_versions?.original_filename??"Document privé"} · {item.document_versions?.mime_type??"fichier"}</p>)}
        {(evidenceBySession.get(session.id)?.length ?? 0) === 0 &&<p className="cash-form-note">Aucun justificatif associé à cette session.</p>}
        {session.status==="open"&&<AttachReconciliationDocumentForm organizationId={organizationId} reconciliationId={session.id} documents={documentOptions}/>}
       </section>
       <section className="workspace-create cash-reconciliation-discrepancies">
        <h4>Dossiers d’écarts et d’investigation ({(discrepanciesBySession.get(session.id)?.length??0)})</h4>
        {(discrepanciesBySession.get(session.id)??[]).map(item=><article className="cash-unattributed-row" key={item.id}>
          <div className="cash-unattributed-main"><div className="cash-unattributed-heading"><strong>{item.title}</strong><span className={item.status==="resolved"?"cash-state cash-state-active":"cash-state"}>{item.status==="open"?"Ouvert":item.status==="resolved"?"Résolu":"Classé"}</span></div><p>{item.category} · {item.details}</p></div>
          {session.status==="open"&&<ResolveReconciliationDiscrepancyForm organizationId={organizationId} discrepancy={item}/>}
        </article>)}
        {session.status==="open"&&<OpenReconciliationDiscrepancyForm organizationId={organizationId} reconciliationId={session.id}/>}
       </section>
       {session.status==="open"&&<div className="workspace-create"><p className="cash-form-note">La clôture exige que toutes les lignes du relevé soient rapprochées, que les soldes du relevé se recalculent correctement et que le solde final corresponde au grand livre. Résoudre un dossier d’écart ne crée ni ne modifie une écriture financière.</p><CloseReconciliationForm organizationId={organizationId} reconciliationId={session.id}/></div>}
       {session.status==="closed"&&<p className="cash-form-note">Clôturé le {session.created_at.slice(0,10)}. Cette session est conservée dans l’historique. {session.closed_at?new Date(session.closed_at).toLocaleString("fr-FR",{timeZone:organization.timezone??"UTC"}):""}</p>}
      </article>;
     })}
    </section>
   </>}
  </main>
 </WorkspaceShell>;
}
