import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: Context) {
  const { formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: { code: "not_found", message: "Formulaire introuvable." } }, { status: 404 });
  const match = (request.headers.get("authorization") || "").match(/^Bearer (pact_live_[A-Za-z0-9_-]{32,})$/);
  if (!match) return NextResponse.json(
    { error: { code: "unauthorized", message: "Fournissez une clé PACTORA avec Authorization: Bearer." } },
    { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } },
  );
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: { code: "service_unavailable", message: "Service API temporairement indisponible." } }, { status: 503 }); }
  const secretHash = createHash("sha256").update(match[1]).digest("hex");
  const { data, error } = await supabase.rpc("api_v1_get_organization_form", { p_secret_hash: secretHash, p_form_id: formId });
  if (error) {
    const invalidKey = error.message?.includes("Invalid API key");
    const notFound = error.code === "P0002";
    return NextResponse.json(
      { error: { code: invalidKey ? "unauthorized" : notFound ? "not_found" : "forbidden", message: invalidKey ? "Clé API invalide, expirée ou révoquée." : notFound ? "Formulaire introuvable." : "La clé ne possède pas la permission forms:read." } },
      { status: invalidKey ? 401 : notFound ? 404 : error.code === "42501" ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!data?.length) return NextResponse.json({ error: { code: "not_found", message: "Formulaire introuvable." } }, { status: 404 });
  return NextResponse.json({ data: data[0] }, { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } });
}
