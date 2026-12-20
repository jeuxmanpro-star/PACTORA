import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyCinetPayPayment } from "@/lib/marketplace/cinetpay";
export const runtime="nodejs";

function record(value:unknown):Record<string,unknown>|null{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
}
async function payloadOf(request:Request):Promise<{raw:string;payload:Record<string,unknown>}>{
 const raw=await request.text();
 try{const parsed=record(JSON.parse(raw));if(parsed)return {raw,payload:parsed};}catch{}
 const form=new URLSearchParams(raw);const payload:Record<string,unknown>={};
 form.forEach((value,key)=>{payload[key]=value;});
 return {raw,payload};
}
function numeric(value:unknown):number|null{
 const number=typeof value==="number"?value:typeof value==="string"&&value.trim()?Number(value):NaN;
 return Number.isSafeInteger(number)?number:null;
}

export async function POST(request:Request){
 let raw:string,payload:Record<string,unknown>;
 try{({raw,payload}=await payloadOf(request));}catch{return NextResponse.json({error:"Invalid notification."},{status:400});}
 const merchantId=String(payload.merchant_transaction_id??payload.merchantTransactionId??"").trim();
 if(!/^[A-Za-z0-9._:-]{8,128}$/.test(merchantId))return NextResponse.json({error:"Missing transaction reference."},{status:400});
 const admin=createSupabaseAdminClient();
 const {data:attempt,error}=await admin.from("marketplace_pact_payment_attempts")
  .select("id,order_id,provider_code,merchant_transaction_id,amount_minor,currency,status")
  .eq("provider_code","cinetpay").eq("merchant_transaction_id",merchantId).maybeSingle();
 if(error||!attempt)return NextResponse.json({error:"Unknown transaction."},{status:404});
 try{
  // The webhook is only a wake-up signal. Never trust its status or amount.
  const canonical=await verifyCinetPayPayment(merchantId);
  const details=record(canonical.data)??canonical;
  const returnedMerchant=String(details.merchant_transaction_id??details.merchantTransactionId??merchantId);
  if(returnedMerchant!==merchantId)return NextResponse.json({error:"Provider transaction reference mismatch."},{status:409});
  const status=String(details.status??canonical.status??"").toUpperCase();
  const amount=numeric(details.amount??canonical.amount);
  const currency=String(details.currency??canonical.currency??"").toUpperCase();
  // CinetPay status responses may expose only status and transaction references.
  // Compare amount/currency whenever supplied; the immutable server-side order
  // and payment-attempt snapshots remain the expected values otherwise.
  if(amount!==null&&amount!==Number(attempt.amount_minor))return NextResponse.json({error:"Provider amount mismatch."},{status:409});
  if(currency&&currency!==attempt.currency)return NextResponse.json({error:"Provider currency mismatch."},{status:409});
  if(Number(attempt.amount_minor)<100||Number(attempt.amount_minor)>2_500_000||attempt.currency!=="XOF")return NextResponse.json({error:"Stored order is outside CinetPay Burkina payment limits."},{status:409});
  const transactionId=String(details.transaction_id??details.transactionId??canonical.transaction_id??"").trim();
  const notifiedTransactionId=String(payload.transaction_id??payload.transactionId??"").trim();
  if(notifiedTransactionId&&transactionId&&notifiedTransactionId!==transactionId)return NextResponse.json({error:"Webhook transaction identifier mismatch."},{status:409});
  const eventId=createHash("sha256").update(`${transactionId||merchantId}:${status||"UNKNOWN"}`).digest("hex");
  const payloadHash=createHash("sha256").update(raw||JSON.stringify(canonical)).digest("hex");
  if(status==="SUCCESS"||String(details.code??canonical.code??"")==="100"){
   if(!transactionId)return NextResponse.json({error:"Provider confirmation is missing its transaction identifier."},{status:409});
   const {error:settlementError}=await admin.rpc("confirm_marketplace_pact_payment",{
    p_attempt_id:attempt.id,p_provider_transaction_ref:transactionId,
    p_provider_event_id:eventId,p_event_type:"payment.succeeded",p_payload_sha256:payloadHash,
   });
   if(settlementError)return NextResponse.json({error:"Settlement could not be recorded; provider will be asked to retry."},{status:503});
   return NextResponse.json({received:true,settled:true},{status:200});
  }
  if(["FAILED","REFUSED","EXPIRED","CANCELED","CANCELLED"].includes(status)){
   const {error:failureError}=await admin.rpc("mark_marketplace_pact_payment_failed",{
    p_attempt_id:attempt.id,p_provider_event_id:eventId,p_event_type:"payment.failed",p_payload_sha256:payloadHash,
   });
   if(failureError)return NextResponse.json({error:"Failure event could not be recorded."},{status:503});
   return NextResponse.json({received:true,settled:false},{status:200});
  }
  return NextResponse.json({received:true,pending:true},{status:200});
 }catch{
  return NextResponse.json({error:"Provider status verification is temporarily unavailable."},{status:503});
 }
}
