import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ organizationId: string }> };
const scopes = new Set(["documents:read","documents:write","contacts:read","contacts:write","forms:read","forms:write","events:read"]);

async function authorized(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role))
    return { response: NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 }) };
  return { supabase, user: auth.user };
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  const ctx = await authorized(organizationId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.rpc("list_organization_api_keys", { p_organization_id: organizationId });
  if (error) return NextResponse.json({ error: "Impossible de charger les clés API." }, { status: 500 });
  return NextResponse.json({ keys: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const ctx = await authorized(organizationId);
  if ("response" in ctx) return ctx.response;
  const parsed = await readBoundedJsonObject(request, 8_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const input = parsed.value;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const permissions = Array.isArray(input.permissions) ? input.permissions : [];
  if (!name || name.length > 100 || !permissions.length || permissions.some((scope) => typeof scope !== "string" || !scopes.has(scope)))
    return NextResponse.json({ error: "Nom ou permissions invalides." }, { status: 400 });
  const secret = `pact_live_${randomBytes(32).toString("base64url")}`;
  const secretHash = createHash("sha256").update(secret).digest("hex");
  const prefix = secret.slice(0, 18);
  const expiresAtInput = input.expiresAt;
  if (expiresAtInput !== undefined && expiresAtInput !== null && expiresAtInput !== "") {
    if (typeof expiresAtInput !== "string" || Number.isNaN(Date.parse(expiresAtInput)) || Date.parse(expiresAtInput) <= Date.now())
      return NextResponse.json({ error: "La date d’expiration doit être une date future valide." }, { status: 400 });
  }
  const expiresAt = typeof expiresAtInput === "string" && expiresAtInput ? new Date(expiresAtInput).toISOString() : null;
  const { data, error } = await ctx.supabase.rpc("create_organization_api_key", {
    p_organization_id: organizationId, p_name: name, p_key_prefix: prefix,
    p_secret_hash: secretHash, p_permissions: permissions, p_expires_at: expiresAt,
  });
  if (error || !data?.[0]) return NextResponse.json({ error: "La clé API n’a pas pu être créée." }, { status: 400 });
  return NextResponse.json({ key: data[0], secret }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const ctx = await authorized(organizationId);
  if ("response" in ctx) return ctx.response;
  const parsed = await readBoundedJsonObject(request, 8_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const id = parsed.value.id;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  const { data, error } = await ctx.supabase.rpc("revoke_organization_api_key", { p_organization_id: organizationId, p_key_id: id });
  if (error) return NextResponse.json({ error: "Révocation impossible." }, { status: 400 });
  return NextResponse.json({ revoked: data === true }, { headers: { "Cache-Control": "no-store" } });
}
