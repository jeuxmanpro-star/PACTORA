import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";
import { readBoundedJsonObject } from "@/lib/http/request-body";

type Context = { params: Promise<{ organizationId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function authorize(organizationId: string) {
  if (!uuid.test(organizationId)) return { response: NextResponse.json({ error: "Organisation introuvable." }, { status: 404 }) };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    return { response: NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 }) };
  }
  return { supabase };
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  const parsed = await readBoundedJsonObject(request, 4_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Demande trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const aliasKey = parsed.value.aliasKey;
  if (typeof aliasKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(aliasKey)) {
    return NextResponse.json({ error: "Alias SHID invalide." }, { status: 422 });
  }
  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }
  try {
    const identity = await client.lookupAlias(aliasKey);
    return NextResponse.json({ identity }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PispiError ? error.message : "Recherche de l'alias impossible." }, { status: error instanceof PispiError && error.status ? 502 : 422 });
  } finally { await client.close(); }
}
