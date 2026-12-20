import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

async function authorized(organizationId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return { response: NextResponse.json({ error: "Organisation invalide." }, { status: 400 }) };
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active") return { response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  return { supabase };
}

export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const access = await authorized(organizationId);
  if ("response" in access) return access.response;
  const { data, error } = await access.supabase.rpc("list_marketplace_pact_reports", { p_limit: 100 });
  if (error) return NextResponse.json({ error: error.message.includes("permission") ? "Accès réservé aux modérateurs Pactora." : "Lecture de la file de modération impossible." }, { status: error.message.includes("permission") ? 403 : 500 });
  return NextResponse.json({ reports: data ?? [] }, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const access = await authorized(organizationId);
  if ("response" in access) return access.response;
  let payload: { reportId?: string; action?: string; note?: string };
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  const actions = ["marked_in_review", "hide_package", "restore_package", "hide_review", "restore_review", "dismiss_report", "resolve_report"];
  if (!payload.reportId || !/^[0-9a-f-]{36}$/i.test(payload.reportId) || !payload.action || !actions.includes(payload.action) || String(payload.note ?? "").length > 1600) {
    return NextResponse.json({ error: "Décision de modération invalide." }, { status: 400 });
  }
  const { data, error } = await access.supabase.rpc("moderate_marketplace_pact_report", {
    p_report_id: payload.reportId, p_action: payload.action, p_note: String(payload.note ?? ""),
  });
  if (error) return NextResponse.json({ error: error.message.includes("permission") ? "Accès réservé aux modérateurs Pactora." : "Décision de modération refusée." }, { status: error.message.includes("permission") ? 403 : 409 });
  return NextResponse.json({ success: true, report: data, message: "Décision enregistrée dans le journal de modération." }, { headers: { "Cache-Control": "no-store" } });
}
