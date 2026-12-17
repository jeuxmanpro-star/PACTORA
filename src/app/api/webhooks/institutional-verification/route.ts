import {randomUUID} from "node:crypto";
import { NextResponse } from "next/server";
import { normalizeAndVerifyProviderEvent } from "@/lib/institutional-verification/provider-adapter";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function recordSecurityEvent(admin:ReturnType<typeof createSupabaseAdminClient>,eventCode:string,failureCode:string){
 try{await admin.rpc("record_platform_security_event",{target_event_id:randomUUID(),target_event_code:eventCode,target_actor_user_id:null,target_organization_id:null,target_document_id:null,target_metadata:{failure_code:failureCode,provider_key:"generic_hmac_v1"}});}catch{/* Preserve the webhook response if telemetry is unavailable. */}
}
async function readBoundedBody(request:Request,limit:number):Promise<string|null>{
 const reader=request.body?.getReader();if(!reader)return "";
 const chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;
   if(total>limit){await reader.cancel();return null;}chunks.push(value);
  }
 }finally{reader.releaseLock();}
 return Buffer.concat(chunks.map(chunk=>Buffer.from(chunk))).toString("utf8");
}
export async function POST(request: Request) {
 const secret = process.env.PACTORA_VERIFICATION_PROVIDER_SECRET;
 if (!secret || Buffer.byteLength(secret, "utf8") < 32) return NextResponse.json({ error: "Verification gateway is not configured." }, { status: 503 });
 let admin;
 try { admin = createSupabaseAdminClient(); }
 catch { return NextResponse.json({ error: "Verification persistence is unavailable." }, { status: 503 }); }
 const rawBody = await readBoundedBody(request,32_000);
 if (rawBody===null) {
  await recordSecurityEvent(admin,"trust.provider.payload_rejected","payload_too_large");
  return NextResponse.json({ error: "Payload too large." }, { status: 413 });
 }
 const event = normalizeAndVerifyProviderEvent(rawBody, request.headers, secret);
 if (!event) {
  await recordSecurityEvent(admin,"trust.provider.signature_rejected","signature_or_schema_invalid");
  return NextResponse.json({ error: "Invalid provider signature or event." }, { status: 401 });
 }
 const { data, error } = await admin.rpc("apply_organization_verification_provider_event", {
  target_organization_id: event.organizationId,target_provider_key: event.providerKey,
  target_provider_event_id: event.eventId,target_provider_subject: event.providerSubject,
  target_profile_submitted_at: event.profileSubmittedAt,target_decision: event.decision,
  target_assurance_level: event.assuranceLevel,target_reason_code: event.reasonCode,
  target_checked_at: event.checkedAt,target_evidence_sha256: event.evidenceSha256,
  target_payload_sha256: event.payloadSha256,
 });
 if (error) {
  if (error.code === "P0002") {
   await recordSecurityEvent(admin,"trust.provider.profile_mismatch","submitted_profile_mismatch");
   return NextResponse.json({ error: "No matching submitted profile version." }, { status: 409 });
  }
  if (error.code === "22000") {
   await recordSecurityEvent(admin,"trust.provider.event_conflict","provider_event_id_content_conflict");
   return NextResponse.json({ error: "Provider event identifier conflict." }, { status: 409 });
  }
  await recordSecurityEvent(admin,"trust.provider.persistence_failed","provider_event_persistence_error");
  console.error("Institutional verification event persistence failed:", error.code);
  return NextResponse.json({ error: "Provider event could not be persisted." }, { status: 500 });
 }
 if(data==="duplicate") await recordSecurityEvent(admin,"trust.provider.event_replayed","idempotent_provider_event_replay");
 return NextResponse.json({ ok: true, status: data }, { status: 200 });
}
