"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type State={error?:string;success?:string;purchaseOrderId?:string;claimId?:string;token?:string};
const lineSchema=z.object({description:z.string().trim().min(1).max(500),quantity:z.number().positive().max(1_000_000).refine(v=>Number.isInteger(v*1000)),unit_price_minor:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),tax_rate:z.number().min(0).max(100)});
const createSchema=z.object({organizationId:z.string().uuid(),supplierContactId:z.string().uuid(),description:z.string().trim().min(2).max(240),currency:z.string().regex(/^[A-Z]{3}$/),issueDate:z.iso.date(),expectedDate:z.iso.date().nullable(),notes:z.string().max(5000).nullable(),lines:z.array(lineSchema).min(1).max(100)}).superRefine((v,c)=>{if(v.expectedDate&&v.expectedDate<v.issueDate)c.addIssue({code:"custom",path:["expectedDate"],message:"La date de réception prévue précède la commande."});});
async function client(){const supabase=await createSupabaseServerClient();const {data}=await supabase.auth.getUser();return data.user?supabase:null;}
export async function createPurchaseOrderAction(_p:State,fd:FormData):Promise<State>{
 let lines:unknown;try{lines=JSON.parse(String(fd.get("lines")??"[]"));}catch{return{error:"Les lignes du bon de commande sont invalides."};}
 const p=createSchema.safeParse({organizationId:fd.get("organizationId"),supplierContactId:fd.get("supplierContactId"),description:fd.get("description"),currency:fd.get("currency"),issueDate:fd.get("issueDate"),expectedDate:fd.get("expectedDate")||null,notes:fd.get("notes")||null,lines});
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les informations."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("create_purchase_order",{target_organization_id:p.data.organizationId,target_supplier_contact_id:p.data.supplierContactId,target_description:p.data.description,target_currency:p.data.currency,target_issue_date:p.data.issueDate,target_expected_date:p.data.expectedDate,target_notes:p.data.notes,target_lines:p.data.lines});
 if(error)return{error:error.code==="42501"?"Votre rôle ne permet pas de créer un bon de commande.":error.code==="23514"?"Vérifiez le fournisseur et les lignes de commande.":"Le bon de commande n'a pas pu être créé."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Bon de commande créé en brouillon.",purchaseOrderId:String(data)};
}
const idSchema=z.object({organizationId:z.string().uuid(),purchaseOrderId:z.string().uuid()});
async function runTransition(fd:FormData,rpc:string,success:string):Promise<State>{
 const p=idSchema.safeParse({organizationId:fd.get("organizationId"),purchaseOrderId:fd.get("purchaseOrderId")});if(!p.success)return{error:"Référence de commande invalide."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc(rpc,{target_organization_id:p.data.organizationId,target_purchase_order_id:p.data.purchaseOrderId});
 if(error)return{error:error.code==="42501"?"Votre rôle ne permet pas cette opération.":error.code==="23514"?"Cette transition est impossible : vérifiez le statut et les règles de validation.":"L'opération n'a pas abouti."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success};
}
export async function submitPurchaseOrderAction(_p:State,fd:FormData){return runTransition(fd,"submit_purchase_order","Commande soumise pour approbation indépendante.");}
export async function approvePurchaseOrderAction(_p:State,fd:FormData){return runTransition(fd,"approve_purchase_order","Commande approuvée par un responsable distinct du créateur.");}
export async function issuePurchaseOrderAction(_p:State,fd:FormData){return runTransition(fd,"issue_purchase_order","Bon de commande émis.");}
export async function recordGoodsReceiptAction(_p:State,fd:FormData):Promise<State>{
 let lines:unknown;try{lines=JSON.parse(String(fd.get("lines")??"[]"));}catch{return{error:"Les quantités réceptionnées sont invalides."};}
 const p=z.object({organizationId:z.string().uuid(),purchaseOrderId:z.string().uuid(),receivedOn:z.iso.date(),notes:z.string().max(2000).nullable(),lines:z.array(z.object({line_id:z.string().uuid(),quantity:z.number().positive().max(1_000_000)})).min(1).max(100)}).safeParse({organizationId:fd.get("organizationId"),purchaseOrderId:fd.get("purchaseOrderId"),receivedOn:fd.get("receivedOn"),notes:fd.get("notes")||null,lines});
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les quantités reçues."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc("record_goods_receipt",{target_organization_id:p.data.organizationId,target_purchase_order_id:p.data.purchaseOrderId,target_received_on:p.data.receivedOn,target_notes:p.data.notes,target_lines:p.data.lines});
 if(error)return{error:error.code==="42501"?"Seul un responsable peut enregistrer une réception.":error.code==="23514"?"Réception refusée : la commande est invalide ou les quantités dépassent le solde à recevoir.":"La réception n'a pas été enregistrée."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Réception enregistrée dans le journal append-only."};
}
export async function linkPurchaseOrderExpenseAction(_p:State,fd:FormData):Promise<State>{
 let matches:unknown;try{matches=JSON.parse(String(fd.get("matches")??"[]"));}catch{return{error:"Le détail du rapprochement est invalide."};}
 const p=z.object({
  organizationId:z.string().uuid(),
  purchaseOrderId:z.string().uuid(),
  expenseId:z.string().uuid(),
  matches:z.array(z.object({expense_line_id:z.string().uuid(),purchase_order_line_id:z.string().uuid(),quantity:z.number().positive().max(1_000_000).refine(v=>Number.isInteger(v*1000))})).min(1).max(100),
 }).safeParse({organizationId:fd.get("organizationId"),purchaseOrderId:fd.get("purchaseOrderId"),expenseId:fd.get("expenseId"),matches});
 if(!p.success)return{error:"Chaque ligne de facture doit être associée à une ligne de commande et à une quantité valide."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc("reconcile_purchase_order_expense",{target_organization_id:p.data.organizationId,target_purchase_order_id:p.data.purchaseOrderId,target_expense_id:p.data.expenseId,target_matches:p.data.matches});
 if(error)return{error:error.code==="42501"?"Seul un responsable peut rapprocher une facture.":error.code==="23514"?"Rapprochement refusé : les lignes, prix, taxes ou quantités acceptées ne correspondent pas à la commande.":error.code==="22023"?"Le détail des lignes de facture est invalide.":"La facture n'a pas pu être rapprochée."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");revalidatePath("/app/"+p.data.organizationId+"/expenses");return{success:"Facture rapprochée ligne par ligne des marchandises acceptées et des conditions approuvées."};
}

export async function rejectPurchaseOrderAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({organizationId:z.string().uuid(),purchaseOrderId:z.string().uuid(),reason:z.string().trim().min(5).max(1000)}).safeParse({organizationId:fd.get("organizationId"),purchaseOrderId:fd.get("purchaseOrderId"),reason:fd.get("reason")});
 if(!p.success)return{error:"Le motif du rejet doit contenir entre 5 et 1 000 caractères."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc("reject_purchase_order",{target_organization_id:p.data.organizationId,target_purchase_order_id:p.data.purchaseOrderId,target_reason:p.data.reason});
 if(error)return{error:error.code==="42501"?"Seul un responsable peut rejeter une commande.":error.code==="23514"?"Seul un responsable distinct du créateur peut rejeter une commande en attente.":error.code==="22023"?"Le motif du rejet est invalide.":"Le rejet n'a pas été enregistré."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Commande rejetée. Le motif est conservé dans son historique."};
}

export async function recordGoodsReceiptInspectionAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({
  organizationId:z.string().uuid(),
  receiptId:z.string().uuid(),
  receiptLineId:z.string().uuid(),
  disposition:z.enum(["accepted","rejected"]),
  quantity:z.coerce.number().positive().max(1_000_000).refine(v=>Number.isInteger(v*1000)),
  reason:z.string().trim().max(1000).nullable(),
 }).safeParse({
  organizationId:fd.get("organizationId"),
  receiptId:fd.get("receiptId"),
  receiptLineId:fd.get("receiptLineId"),
  disposition:fd.get("disposition"),
  quantity:fd.get("quantity"),
  reason:fd.get("reason")||null,
 });
 if(!p.success)return{error:"Vérifiez le statut, la quantité et le motif du contrôle qualité."};
 if(p.data.disposition==="rejected"&&(p.data.reason??"").length<5)return{error:"Un motif d'au moins 5 caractères est obligatoire pour une quantité rejetée."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc("record_goods_receipt_inspection",{
  target_organization_id:p.data.organizationId,
  target_receipt_id:p.data.receiptId,
  target_receipt_line_id:p.data.receiptLineId,
  target_disposition:p.data.disposition,
  target_quantity:p.data.quantity,
  target_reason:p.data.reason,
 });
 if(error)return{error:error.code==="42501"?"Seul un responsable peut valider le contrôle qualité.":error.code==="23514"?"La quantité contrôlée dépasse le solde livré non encore inspecté.":error.code==="22023"?"Le motif ou la quantité du contrôle est invalide.":"Le contrôle qualité n'a pas été enregistré."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 return{success:p.data.disposition==="accepted"?"Quantité acceptée et enregistrée.":"Quantité rejetée ; le motif est conservé dans l'historique."};
}

export async function openSupplierClaimAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({
  organizationId:z.string().uuid(),purchaseOrderId:z.string().uuid(),
  category:z.enum(["short_delivery","damaged_goods","quality_rejection","pricing","documentation","other"]),
  severity:z.enum(["low","normal","high","critical"]),
  requestedResolution:z.enum(["replacement_goods","supplier_credit_note","refund","price_correction","written_explanation"]),
  subject:z.string().trim().min(5).max(180),description:z.string().trim().min(10).max(5000),
  purchaseOrderLineId:z.string().uuid().nullable(),goodsReceiptLineId:z.string().uuid().nullable(),
  inspectionId:z.string().uuid().nullable(),affectedQuantity:z.preprocess(v=>v===null||v===""?null:Number(v),z.number().positive().max(1_000_000).nullable()),
  requestedAmountMinor:z.preprocess(v=>v===null||v===""?null:Number(v),z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable()),
  responseDueAt:z.union([z.iso.date(),z.literal("")]).nullable(),
 }).safeParse({
  organizationId:fd.get("organizationId"),purchaseOrderId:fd.get("purchaseOrderId"),
  category:fd.get("category"),severity:fd.get("severity"),requestedResolution:fd.get("requestedResolution"),
  subject:fd.get("subject"),description:fd.get("description"),
  purchaseOrderLineId:fd.get("purchaseOrderLineId")||null,goodsReceiptLineId:fd.get("goodsReceiptLineId")||null,
  inspectionId:fd.get("inspectionId")||null,affectedQuantity:fd.get("affectedQuantity")||null,
  requestedAmountMinor:fd.get("requestedAmountMinor")||null,responseDueAt:fd.get("responseDueAt")||null,
 });
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les informations de la réclamation."};
 if(p.data.category==="quality_rejection"&&!p.data.inspectionId)return{error:"Une réclamation qualité doit référencer un contrôle rejeté."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("open_purchase_order_supplier_claim",{
  target_organization_id:p.data.organizationId,target_purchase_order_id:p.data.purchaseOrderId,
  target_category:p.data.category,target_severity:p.data.severity,target_requested_resolution:p.data.requestedResolution,
  target_subject:p.data.subject,target_description:p.data.description,
  target_purchase_order_line_id:p.data.purchaseOrderLineId,target_goods_receipt_line_id:p.data.goodsReceiptLineId,
  target_inspection_id:p.data.inspectionId,target_affected_quantity:p.data.affectedQuantity,
  target_requested_amount_minor:p.data.requestedAmountMinor,
  target_response_due_at:p.data.responseDueAt?new Date(p.data.responseDueAt+"T23:59:59.000Z").toISOString():null,
 });
 if(error)return{error:error.code==="42501"?"Seul un responsable peut ouvrir une réclamation.":error.code==="23514"?"La commande ou les pièces justificatives ne correspondent pas.":error.code==="22023"?"Les informations de la réclamation sont invalides.":"La réclamation n'a pas pu être créée."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 return{success:"Réclamation créée et inscrite dans l'historique.",claimId:String(data)};
}

export async function createSupplierClaimPortalLinkAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({organizationId:z.string().uuid(),claimId:z.string().uuid(),validDays:z.coerce.number().int().min(1).max(30)}).safeParse({
  organizationId:fd.get("organizationId"),claimId:fd.get("claimId"),validDays:fd.get("validDays")??14,
 });
 if(!p.success)return{error:"Référence de réclamation ou durée invalide."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("create_purchase_order_supplier_claim_link",{
  target_organization_id:p.data.organizationId,target_claim_id:p.data.claimId,target_valid_days:p.data.validDays,
 });
 if(error)return{error:error.code==="42501"?"Seul un responsable peut partager cette réclamation.":error.code==="23514"?"Cette réclamation n'est plus ouverte aux réponses.":"Le lien sécurisé n'a pas pu être créé."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 return{success:"Lien fournisseur sécurisé créé. Les anciens liens ont été révoqués.",token:String(data)};
}

export async function reviewSupplierClaimAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({
  organizationId:z.string().uuid(),claimId:z.string().uuid(),
  action:z.enum(["start_review","request_follow_up","resolve","close"]),
  note:z.string().trim().max(3000).nullable(),
  resolutionCode:z.enum(["replacement_received","supplier_credit_note_received","refund_received","price_correction_confirmed","explanation_accepted","claim_rejected","no_action"]).nullable(),
  creditNoteReference:z.string().trim().max(160).nullable(),
  creditAmountMinor:z.preprocess(v=>v===null||v===""?null:Number(v),z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable()),
 }).safeParse({
  organizationId:fd.get("organizationId"),claimId:fd.get("claimId"),action:fd.get("action"),
  note:fd.get("note")||null,resolutionCode:fd.get("resolutionCode")||null,
  creditNoteReference:fd.get("creditNoteReference")||null,creditAmountMinor:fd.get("creditAmountMinor")||null,
 });
 if(!p.success)return{error:"Vérifiez la décision et les justificatifs de résolution."};
 if(["resolve","request_follow_up"].includes(p.data.action)&&(p.data.note??"").length<5)return{error:"Une note d'au moins 5 caractères est obligatoire."};
 if(p.data.action==="resolve"&&p.data.resolutionCode==="supplier_credit_note_received"&&(!p.data.creditNoteReference||!p.data.creditAmountMinor))return{error:"La référence et le montant de l'avoir fournisseur reçu sont obligatoires."};
 if(p.data.action==="resolve"&&p.data.resolutionCode!=="supplier_credit_note_received"&&(p.data.creditNoteReference||p.data.creditAmountMinor))return{error:"La référence et le montant d'un avoir ne s'appliquent qu'à une résolution par avoir fournisseur."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc("review_purchase_order_supplier_claim",{
  target_organization_id:p.data.organizationId,target_claim_id:p.data.claimId,target_action:p.data.action,
  target_note:p.data.note,target_resolution_code:p.data.resolutionCode,
  target_credit_note_reference:p.data.creditNoteReference,target_credit_amount_minor:p.data.creditAmountMinor,
 });
 if(error)return{error:error.code==="42501"?"Seul un responsable peut traiter cette réclamation.":error.code==="23514"?"Transition de dossier non autorisée.":error.code==="22023"?"Les justificatifs de résolution sont incomplets ou invalides.":"La décision n'a pas été enregistrée."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 return{success:p.data.action==="resolve"?"Résolution enregistrée dans le dossier. Les écritures comptables restent inchangées.":p.data.action==="request_follow_up"?"Une réponse complémentaire est demandée au fournisseur.":p.data.action==="close"?"Dossier clôturé.":"Dossier placé en cours d'examen."};
}

const supplierRefundSchema=z.object({
 organizationId:z.string().uuid(),
 claimId:z.string().uuid(),
 accountId:z.string().uuid(),
 amountMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
 receivedOn:z.iso.date(),
 method:z.enum(["cash","bank_transfer","mobile_money","card","cheque","other"]),
 reference:z.string().trim().min(1).max(160),
 note:z.string().trim().max(2000).nullable(),
});
export async function recordSupplierRefundAction(_previous:State,fd:FormData):Promise<State>{
 const p=supplierRefundSchema.safeParse({
  organizationId:fd.get("organizationId"),claimId:fd.get("claimId"),accountId:fd.get("accountId"),
  amountMinor:Number(fd.get("amountMinor")),receivedOn:fd.get("receivedOn"),method:fd.get("method"),
  reference:fd.get("reference"),note:fd.get("note")||null,
 });
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les informations du remboursement."};
 let db;try{db=await client();}catch{return{error:"Service indisponible."};}
 if(!db)return{error:"Session expirée."};
 const {error}=await db.rpc("record_supplier_refund",{
  target_organization_id:p.data.organizationId,target_claim_id:p.data.claimId,
  target_account_id:p.data.accountId,target_amount_minor:p.data.amountMinor,
  target_received_on:p.data.receivedOn,target_method:p.data.method,
  target_reference:p.data.reference,target_note:p.data.note,
 });
 if(error){
  if(error.code==="42501")return{error:"Seuls les responsables peuvent enregistrer un remboursement fournisseur."};
  if(error.code==="23514")return{error:"Remboursement refusé : vérifiez le dossier, le montant restant, le compte et la devise."};
  if(error.code==="23505")return{error:"Cette référence de remboursement existe déjà pour ce fournisseur."};
  return{error:"Le remboursement fournisseur n'a pas pu être enregistré."};
 }
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 revalidatePath("/app/"+p.data.organizationId+"/cash");
 return{success:"Remboursement fournisseur enregistré comme entrée de trésorerie."};
}
