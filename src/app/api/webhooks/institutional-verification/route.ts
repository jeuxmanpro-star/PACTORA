import { NextResponse } from "next/server";
import { normalizeAndVerifyProviderEvent } from "@/lib/institutional-verification/provider-adapter";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.PACTORA_VERIFICATION_PROVIDER_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    return NextResponse.json({ error: "Verification gateway is not configured." }, { status: 503 });
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > 32_000) {
    return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  }
  const event = normalizeAndVerifyProviderEvent(rawBody, request.headers, secret);
  if (!event) return NextResponse.json({ error: "Invalid provider signature or event." }, { status: 401 });

  let admin;
  try { admin = createSupabaseAdminClient(); }
  catch { return NextResponse.json({ error: "Verification persistence is unavailable." }, { status: 503 }); }

  const { data, error } = await admin.rpc("apply_organization_verification_provider_event", {
    target_organization_id: event.organizationId,
    target_provider_key: event.providerKey,
    target_provider_event_id: event.eventId,
    target_provider_subject: event.providerSubject,
    target_profile_submitted_at: event.profileSubmittedAt,
    target_decision: event.decision,
    target_assurance_level: event.assuranceLevel,
    target_reason_code: event.reasonCode,
    target_checked_at: event.checkedAt,
    target_evidence_sha256: event.evidenceSha256,
    target_payload_sha256: event.payloadSha256,
  });
  if (error) {
    if (error.code === "P0002") return NextResponse.json({ error: "No matching submitted profile version." }, { status: 409 });
    if (error.code === "22000") return NextResponse.json({ error: "Provider event identifier conflict." }, { status: 409 });
    console.error("Institutional verification event persistence failed:", error.code);
    return NextResponse.json({ error: "Provider event could not be persisted." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, status: data }, { status: 200 });
}
