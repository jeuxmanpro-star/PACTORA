import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { assertCinetPayConfigured, initializeCinetPayPayment } from "@/lib/marketplace/cinetpay";
export const runtime="nodejs";

function appOrigin():string{
 const raw=process.env.APP_URL??process.env.NEXT_PUBLIC_APP_URL;
 if(!raw)throw new Error("APP_URL_NOT_CONFIGURED");
 const url=new URL(raw);
 if(url.protocol!=="https:"&&url.hostname!=="localhost")throw new Error("APP_URL_MUST_USE_HTTPS");
 return url.origin;
}
function safeIdempotencyKey(value:string|null):string{
 if(value&&value.length>=8&&value.length<=128&&/^[A-Za-z0-9._:-]+$/.test(value))return value;
 return randomUUID().replaceAll("-","");
}

export async function POST(request:Request,{params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(organizationId))return NextResponse.json({error:"Organisation invalide."},{status:400});
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const {data:membership}=await supabase.from("organization_memberships").select("status,role")
  .eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager","member"].includes(membership.role))return NextResponse.json({error:"Accès à cette organisation refusé."},{status:403});
 let body:{packageId?:string};try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 if(!body.packageId||!/^[0-9a-f-]{36}$/i.test(body.packageId))return NextResponse.json({error:"Ressource .pact invalide."},{status:400});
 try{assertCinetPayConfigured();appOrigin();}catch(error){
  const message=error instanceof Error&&error.message==="CINETPAY_CREDENTIALS_MISSING"?"Les identifiants CinetPay du serveur ne sont pas configurés.":"La configuration publique ou CinetPay est incomplète.";
  return NextResponse.json({error:message},{status:503});
 }
 const key=safeIdempotencyKey(request.headers.get("Idempotency-Key"));
 const merchantReference="PT"+createHash("sha256").update(`${organizationId}:${body.packageId}:${key}`).digest("hex").slice(0,28).toUpperCase();
 type MarketplaceOrder={id:string;currency:string;gross_amount_minor:number;};
 type MarketplacePaymentAttempt={attempt_id:string;checkout_url:string|null;};
 const {data:orderData,error:orderError}=await supabase.rpc("create_marketplace_pact_order",{
  p_package_id:body.packageId,p_buyer_organization_id:organizationId,p_idempotency_key:key,
 }).single();
 const order=orderData as MarketplaceOrder|null;
 if(orderError||!order)return NextResponse.json({error:orderError?.message.includes("commission policy")?"Le barème de commission du marketplace n’est pas encore configuré.":"Impossible de créer la commande. Vérifiez que la ressource est payante et disponible."},{status:orderError?.message.includes("commission policy")?503:409});
 if(order.currency!=="XOF")return NextResponse.json({error:"Le connecteur CinetPay configuré pour le Burkina Faso accepte actuellement les paiements en FCFA XOF."},{status:422});
 const {data:attemptData,error:attemptError}=await supabase.rpc("register_marketplace_pact_payment_attempt",{
  p_order_id:order.id,p_provider_code:"cinetpay",p_idempotency_key:merchantReference,
 }).single();
 const attempt=attemptData as MarketplacePaymentAttempt|null;
 if(attemptError||!attempt)return NextResponse.json({error:"Impossible de préparer la tentative de paiement."},{status:409});
 if(attempt.checkout_url)return NextResponse.json({success:true,orderId:order.id,paymentUrl:attempt.checkout_url,amountMinor:order.gross_amount_minor,currency:order.currency},{headers:{"Cache-Control":"no-store"}});
 try{
  const origin=appOrigin();
  const name=typeof user.user_metadata?.full_name==="string"?user.user_metadata.full_name.trim().split(/\s+/):[];
  const payment=await initializeCinetPayPayment({
   merchantTransactionId:merchantReference,
   amountMinor:Number(order.gross_amount_minor),
   currency:order.currency,
   designation:`Pactora Marketplace · commande ${String(order.id).slice(0,8)}`,
   email:user.email??undefined,
   firstName:name[0],
   lastName:name.slice(1).join(" ")||undefined,
   successUrl:`${origin}/app/${organizationId}/marketplace?payment=return&order=${order.id}`,
   failedUrl:`${origin}/app/${organizationId}/marketplace?payment=failed&order=${order.id}`,
   notifyUrl:`${origin}/api/webhooks/cinetpay/marketplace`,
  });
  const admin=createSupabaseAdminClient();
  const {error:saveError}=await admin.rpc("attach_marketplace_cinetpay_checkout",{
   p_attempt_id:attempt.attempt_id,
   p_merchant_ref:merchantReference,
   p_transaction_ref:payment.transactionId,
   p_payment_token:payment.paymentToken,
   p_notify_token:payment.notifyToken,
   p_checkout_url:payment.paymentUrl,
  });
  if(saveError)return NextResponse.json({error:"Le prestataire a créé le paiement, mais Pactora n’a pas pu enregistrer ses preuves de vérification. Aucun accès payant n’est accordé ; contactez le support avant de réessayer."},{status:503});
  return NextResponse.json({success:true,orderId:order.id,paymentUrl:payment.paymentUrl,amountMinor:order.gross_amount_minor,currency:order.currency},{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 }catch(error){
  const message=error instanceof Error?error.message:"CINETPAY_INITIALIZATION_FAILED";
  const safeMessage=message==="CINETPAY_CREDENTIALS_MISSING"?"Les identifiants CinetPay du serveur ne sont pas configurés.":message==="APP_URL_NOT_CONFIGURED"?"L’adresse publique de Pactora n’est pas configurée.":"Le prestataire n’a pas pu initialiser le paiement. La commande reste en attente ; aucun accès payant n’a été accordé.";
  return NextResponse.json({error:safeMessage},{status:503,headers:{"Cache-Control":"no-store"}});
 }
}
