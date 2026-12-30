import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyCinetPayPayment } from "@/lib/marketplace/cinetpay";
export const runtime="nodejs";

const MAX_WEBHOOK_BODY_BYTES=16_384;

function record(value:unknown):Record<string,unknown>|null{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
}
async function readBoundedBody(request:Request):Promise<string>{
 const declaredLength=request.headers.get("content-length");
 if(declaredLength){
  const parsedLength=Number(declaredLength);
  if(Number.isFinite(parsedLength)&&parsedLength>MAX_WEBHOOK_BODY_BYTES)throw new Error("PAYLOAD_TOO_LARGE");
 }
 const reader=request.body?.getReader();
 if(!reader)throw new Error("INVALID_PAYLOAD");
 const chunks:Uint8Array[]=[];
 let size=0;
 try{
  while(true){
   const part=await reader.read();
   if(part.done)break;
   size+=part.value.byteLength;
   if(size>MAX_WEBHOOK_BODY_BYTES){
    await reader.cancel().catch(()=>undefined);
    throw new Error("PAYLOAD_TOO_LARGE");
   }
   chunks.push(part.value);
  }
 }catch(error){
  if(error instanceof Error&&error.message==="PAYLOAD_TOO_LARGE")throw error;
  throw new Error("INVALID_PAYLOAD");
 }finally{
  reader.releaseLock();
 }
 const bytes=new Uint8Array(size);
 let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
 catch{throw new Error("INVALID_PAYLOAD");}
}
async function payloadOf(request:Request):Promise<{raw:string;payload:Record<string,unknown>}>{
 const raw=await readBoundedBody(request);
 try{const parsed=record(JSON.parse(raw));if(parsed)return {raw,payload:parsed};}catch{}
 const form=new URLSearchParams(raw);const payload:Record<string,unknown>={};
 form.forEach((value,key)=>{payload[key]=value;});
 return {raw,payload};
}
function numeric(value:unknown):number|null{
 const number=typeof value==="number"?value:typeof value==="string"&&value.trim()?Number(value):NaN;
 return Number.isSafeInteger(number)?number:null;
}
function tokenMatches(expected:string,received:string):boolean{
 const left=Buffer.from(expected,"utf8"),right=Buffer.from(received,"utf8");
 return left.length>0&&left.length===right.length&&timingSafeEqual(left,right);
}

export async function POST(request:Request){
 let raw:string,payload:Record<string,unknown>;
 try{({raw,payload}=await payloadOf(request));}
 catch(error){
  if(error instanceof Error&&error.message==="PAYLOAD_TOO_LARGE")return NextResponse.json({error:"Notification too large."},{status:413});
  return NextResponse.json({error:"Invalid notification."},{status:400});
 }
 const merchantId=String(payload.merchant_transaction_id??payload.merchantTransactionId??"").trim();
 const notificationTransactionId=String(payload.transaction_id??payload.transactionId??"").trim();
 const notifyToken=String(payload.notify_token??payload.notifyToken??"");
 if(!/^PT[A-F0-9]{28}$/.test(merchantId)||!notificationTransactionId||notificationTransactionId.length>255||!notifyToken||notifyToken.length>255){
  return NextResponse.json({error:"Missing or invalid transaction reference."},{status:400});
 }
 const admin=createSupabaseAdminClient();
 const {data:attempt,error}=await admin.from("marketplace_pact_payment_attempts")
  .select("id,order_id,provider_code,provider_merchant_ref,provider_transaction_ref,provider_notify_token,amount_minor,currency,status")
  .eq("provider_code","cinetpay").eq("provider_merchant_ref",merchantId).maybeSingle();
 if(error||!attempt)return NextResponse.json({error:"Unknown transaction."},{status:404});
 if(!attempt.provider_notify_token||!tokenMatches(attempt.provider_notify_token,notifyToken)){
  return NextResponse.json({error:"Invalid notification token."},{status:401});
 }
 if(attempt.provider_transaction_ref!==notificationTransactionId)return NextResponse.json({error:"Provider transaction reference mismatch."},{status:409});
 try{
  // A valid notify_token authenticates the notification; the provider API remains the source of truth.
  const canonical=await verifyCinetPayPayment(merchantId);
  const returnedMerchant=String(canonical.merchant_transaction_id??"");
  const returnedTransaction=String(canonical.transaction_id??"");
  if(returnedMerchant!==merchantId||returnedTransaction!==notificationTransactionId){
   return NextResponse.json({error:"Provider transaction reference mismatch."},{status:409});
  }
  const status=String(canonical.status??"").toUpperCase();
  // CinetPay's status response may omit amount/currency; if present, each must be valid and match.
  const hasAmount=canonical.amount!==undefined&&canonical.amount!==null;
  const amount=hasAmount?numeric(canonical.amount):null;
  const hasCurrency=canonical.currency!==undefined&&canonical.currency!==null;
  const currency=typeof canonical.currency==="string"?canonical.currency.trim().toUpperCase():"";
  if((hasAmount&&(amount===null||amount!==Number(attempt.amount_minor)))
    ||(hasCurrency&&(!currency||currency!==attempt.currency))){
   return NextResponse.json({error:"Provider amount or currency mismatch."},{status:409});
  }
  const eventId=createHash("sha256").update(`${notificationTransactionId}:${status||"UNKNOWN"}`).digest("hex");
  const payloadHash=createHash("sha256").update(raw+JSON.stringify(canonical)).digest("hex");
  if(status==="SUCCESS"||String(canonical.code??"")==="100"){
   const {error:settlementError}=await admin.rpc("confirm_marketplace_pact_payment",{
    p_attempt_id:attempt.id,p_provider_transaction_ref:notificationTransactionId,
    p_provider_event_id:eventId,p_event_type:"payment.succeeded",p_payload_sha256:payloadHash,
   });
   if(settlementError)return NextResponse.json({error:"Settlement could not be recorded; provider will be asked to retry."},{status:503});
   return NextResponse.json({received:true,settled:true},{status:200});
  }
  if(["FAILED","REFUSED","CANCELED","CANCELLED","INSUFFICIENT_BALANCE"].includes(status)||["2010","2005"].includes(String(canonical.code??""))){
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
