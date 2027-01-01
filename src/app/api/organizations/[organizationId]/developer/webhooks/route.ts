import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { isIP } from "node:net";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { encryptWebhookSecret } from "@/lib/webhooks/delivery";

type Context = { params: Promise<{ organizationId: string }> };
const allowedEvents = new Set(["form.response.created","document.created","document.issued","payment.recorded","contract.updated"]);

async function authorized(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role))
    return { response: NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 }) };
  return { supabase };
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  const ctx = await authorized(organizationId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.rpc("list_organization_webhook_endpoints", { p_organization_id: organizationId });
  if (error) return NextResponse.json({ error: "Impossible de charger les webhooks." }, { status: 500 });
  return NextResponse.json({ endpoints: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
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
  const endpoint = typeof input.url === "string" ? input.url.trim() : "";
  const events = Array.isArray(input.events) ? [...new Set(input.events)] : [];
  if (!name || name.length > 100 || !events.length || events.some((event) => typeof event !== "string" || !allowedEvents.has(event)))
    return NextResponse.json({ error: "Nom ou événements invalides." }, { status: 400 });
  let parsedUrl: URL;
  try { parsedUrl = new URL(endpoint); } catch { return NextResponse.json({ error: "URL invalide." }, { status: 400 }); }
  if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password || (parsedUrl.port && parsedUrl.port !== "443")
    || !parsedUrl.hostname || parsedUrl.hostname.endsWith(".") || isIP(parsedUrl.hostname) !== 0 || endpoint.length > 2048) {
    return NextResponse.json({ error: "La destination doit être une URL HTTPS publique sans identifiants et sur le port standard." }, { status: 400 });
  }

  const secret = `pwhsec_${randomBytes(32).toString("base64url")}`;
  const secretHash = createHash("sha256").update(secret).digest("hex");
  let encrypted: string;
  try { encrypted = encryptWebhookSecret(secret); } catch {
    return NextResponse.json({ error: "Le chiffrement des secrets webhook n’est pas configuré." }, { status: 503 });
  }
  const { data, error } = await ctx.supabase.rpc("create_organization_webhook_endpoint", {
    p_organization_id: organizationId,
    p_name: name,
    p_endpoint_url: parsedUrl.toString(),
    p_secret_hash: secretHash,
    p_secret_ciphertext: encrypted,
    p_subscribed_events: events,
  });
  if (error || !data?.[0]) return NextResponse.json({ error: "Le webhook n’a pas pu être créé." }, { status: 400 });
  return NextResponse.json({ endpoint: data[0], secret }, { status: 201, headers: { "Cache-Control": "no-store" } });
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
  const { data, error } = await ctx.supabase.rpc("disable_organization_webhook_endpoint", { p_organization_id: organizationId, p_endpoint_id: id });
  if (error || data !== true) return NextResponse.json({ error: "Désactivation impossible." }, { status: 400 });
  return NextResponse.json({ disabled: true }, { headers: { "Cache-Control": "no-store" } });
}
