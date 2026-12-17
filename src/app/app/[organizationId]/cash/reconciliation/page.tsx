import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { AddStatementLineForm, CloseReconciliationForm, ImportStatementCsvForm, MatchStatementLineForm, OpenReconciliationForm } from "../../cash-reconciliation-forms";

export const dynamic = "force-dynamic";

type Account={id:string;name:string;currency:string;status:string};
type Session={id:string;account_id:string;period_start:string;period_end:string;statement_opening_balance_minor:number|string;statement_closing_balance_minor:number|string;currency:string;status:"open"|"closed";matched_count:number;unmatched_count:number;ledger_closing_balance_minor:number|string|null;difference_minor:number|string|null;created_at:string;closed_at:string|null};
type Line={id:string;reconciliation_id:string;transaction_date:string;description:string;external_reference:string|null;direction:"in"|"out";amount_minor:number|string;currency:string;matched_source_type:string|null;matched_movement_id:string|null};
type Movement={movement_id:string;account_id:string;movement_date:string;direction:"in"|"out";amount_minor:number|string;currency:string;description:string;source_type:string};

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
 const [{data:accounts,error:accountError},{data:sessions,error:sessionError},{data:lines,error:lineError},{data:movements,error:movementError}]=await Promise.all([
  supabase.from("cash_accounts").select("id,name,currency,status").eq("organization_id",organizationId).order("name") as unknown as Promise<{data:Account[]|null;error:{message:string}|null}>,
  supabase.from("cash_reconciliations").select("id,account_id,period_start,period_end,statement_opening_balance_minor,statement_closing_balance_minor,currency,status,matched_count,unmatched_count,ledger_closing_balance_minor,difference_minor,created_at,closed_at").eq("organization_id",organizationId).order("period_end",{ascending:false}).limit(50) as unknown as Promise<{data:Session[]|null;error:{message:string}|null}>,
  supabase.from("cash_reconciliation_lines").select("id,reconciliation_id,transaction_date,description,external_reference,direction,amount_minor,currency,matched_source_type,matched_movement_id").eq("organization_id",organizationId).order("transaction_date",{ascending:false}).limit(500) as unknown as Promise<{data:Line[]|null;error:{message:string}|null}>,
  supabase.from("cash_account_movements").select("movement_id,account_id,movement_date,direction,amount_minor,currency,description,source_type").eq("organization_id",organizationId).order("movement_date",{ascending:false}).limit(500) as unknown as Promise<{data:Movement[]|null;error:{message:string}|null}>,
 ]);
 const error=accountError||sessionError||lineError||movementError;
 const accountNames=new Map((accounts??[]).map(a=>[a.id,a.name]));
 const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone??"UTC",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=`${todayParts.find(p=>p.type==="year")?.value}-${todayParts.find(p=>p.type==="month")?.value}-${todayParts.find(p=>p.type==="day")?.value}`;
 const sessionsList=sessions??[], linesList=lines??[], movementsList=movements??[];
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
    <section className="workspace-section">
     <div className="workspace-section-heading"><div><p className="eyebrow">CONTRÔLE DES COMPTES</p><h2>Sessions de rapprochement</h2></div><span>{sessionsList.filter(s=>s.status==="open").length} ouverte(s)</span></div>
     {!sessionsList.length?<div className="workspace-empty"><p>Aucun relevé enregistré. Ouvrez une période pour commencer.</p></div>:sessionsList.map(session=>{
      const sessionLines=linesList.filter(line=>line.reconciliation_id===session.id);
      const accountMovements=movementsList.filter(m=>m.account_id===session.account_id&&m.movement_date>=session.period_start&&m.movement_date<=session.period_end);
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
        {!sessionLines.length?<p className="workspace-empty">Aucune ligne saisie.</p>:sessionLines.map(line=><article className="cash-unattributed-row" key={line.id}>
         <div className="cash-unattributed-main"><div className="cash-unattributed-heading"><strong>{line.description}</strong><span className={line.matched_source_type?"cash-state cash-state-active":"cash-state"}>{line.matched_source_type?"Rapprochée":"À rapprocher"}</span></div>
          <p>{line.transaction_date}{line.external_reference?" · "+line.external_reference:""}</p>
          <b className={line.direction==="in"?"cash-movement-in":"cash-movement-out"}>{line.direction==="in"?"+":"−"}{formatMinorAmount(BigInt(String(line.amount_minor)),line.currency)}</b>
         </div>
         {session.status==="open"&&!line.matched_source_type&&<MatchStatementLineForm organizationId={organizationId} lineId={line.id} movements={accountMovements.filter(m=>m.currency===line.currency&&m.movement_date===line.transaction_date&&m.direction===line.direction&&String(m.amount_minor)===String(line.amount_minor))}/>}
        </article>)}
       </div>
       {session.status==="open"&&<div className="workspace-create"><p className="cash-form-note">La clôture exige que toutes les lignes du relevé soient rapprochées, que les soldes du relevé se recalculent correctement et que le solde final corresponde au grand livre.</p><CloseReconciliationForm organizationId={organizationId} reconciliationId={session.id}/></div>}
       {session.status==="closed"&&<p className="cash-form-note">Clôturé le {session.created_at.slice(0,10)}. Cette session est conservée dans l’historique. {session.closed_at?new Date(session.closed_at).toLocaleString("fr-FR",{timeZone:organization.timezone??"UTC"}):""}</p>}
      </article>;
     })}
    </section>
   </>}
  </main>
 </WorkspaceShell>;
}
