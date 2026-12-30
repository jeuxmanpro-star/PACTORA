import { NextResponse } from "next/server";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { getPactorAIConfig } from "@/lib/pactor-ai";
import { PACTOR_AI_CONSENT_VERSION } from "@/lib/pactor-ai-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ organizationId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function reply(body: unknown, status = 200) { return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }); }

async function readSmallJson(request: Request): Promise<unknown | null> {
  const mediaType = (request.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") return null;
  const length = request.headers.get("content-length");
  if (length && Number.isFinite(Number(length)) && Number(length) > 2_048) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 2_048) { await reader.cancel(); return null; }
      chunks.push(part.value);
    }
  } catch { return null; }
  finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }
  catch { return null; }
}

export async function POST(request: Request, { params }: RouteContext) {
  const { organizationId } = await params;
  if (!uuid.test(organizationId)) return reply({ error: "Espace introuvable." }, 404);
  const context = await getOrganizationContext(organizationId).catch(() => null);
  if (!context || context.authError || !context.user) return reply({ error: "Authentification requise." }, 401);
  if (context.membershipError || context.membership?.status !== "active" || !context.organization) return reply({ error: "Accès refusé à cet espace." }, 403);
  if (!["owner", "admin"].includes(context.membership.role)) return reply({ error: "Seul un propriétaire ou administrateur peut modifier le consentement PACTOR-AI." }, 403);
  const body = await readSmallJson(request);
  if (!body || typeof body !== "object" || typeof (body as Record<string, unknown>).enabled !== "boolean") return reply({ error: "Requête de consentement invalide ou trop volumineuse." }, 400);
  const input = body as Record<string, unknown>;
  const enabled = input.enabled as boolean;
  const version = typeof input.consentVersion === "string" ? input.consentVersion : null;
  if (enabled && version !== PACTOR_AI_CONSENT_VERSION) return reply({ error: "Le texte de consentement doit être relu. Rechargez la page." }, 428);
  if (enabled && !getPactorAIConfig(process.env)) return reply({ error: "Le fournisseur IA n'est pas configuré côté serveur. Aucune donnée ne sera transmise." }, 503);
  const { error } = await context.supabase.rpc("set_organization_ai_consent", { p_organization_id: organizationId, p_enabled: enabled, p_consent_version: version });
  if (error) return reply({ error: error.code === "42501" ? "Vous n'avez pas l'autorisation de modifier ce réglage." : "Impossible d'enregistrer le consentement PACTOR-AI." }, error.code === "42501" ? 403 : 503);
  return reply({ enabled });
}
