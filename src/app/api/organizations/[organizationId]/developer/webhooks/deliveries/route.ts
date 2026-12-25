import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ organizationId: string }> };

export async function GET(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role))
    return NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 });

  const url = new URL(request.url);
  const endpointId = url.searchParams.get("endpointId");
  if (endpointId && !/^[0-9a-f-]{36}$/i.test(endpointId))
    return NextResponse.json({ error: "Identifiant de destination invalide." }, { status: 400 });
  const rawLimit = Number(url.searchParams.get("limit") || "50");
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100)
    return NextResponse.json({ error: "limit doit être compris entre 1 et 100." }, { status: 400 });

  const { data, error } = await supabase.rpc("list_organization_webhook_deliveries", {
    p_organization_id: organizationId,
    p_endpoint_id: endpointId,
    p_limit: rawLimit,
  });
  if (error) return NextResponse.json({ error: "Impossible de charger l’historique des livraisons." }, { status: 500 });
  return NextResponse.json({ deliveries: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}


export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role))
    return NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 });

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  }
  const id = body && typeof body === "object" ? (body as Record<string, unknown>).id : null;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    return NextResponse.json({ error: "Identifiant de livraison invalide." }, { status: 400 });

  const { data, error } = await supabase.rpc("replay_organization_webhook_delivery", {
    p_organization_id: organizationId,
    p_delivery_id: id,
  });
  if (error || data !== true)
    return NextResponse.json({ error: "Cette livraison ne peut pas être relancée. Vérifiez qu’elle est en échec et que sa destination est active." }, { status: 409 });
  return NextResponse.json({ replayed: true }, { headers: { "Cache-Control": "no-store" } });
}
