import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function authSecret(request: Request) {
  const match = (request.headers.get("authorization") || "").match(/^Bearer (pact_live_[A-Za-z0-9_-]{32,})$/);
  return match?.[1] ?? null;
}
function pagination(request: Request) {
  const search = new URL(request.url).searchParams;
  const limit = search.has("limit") ? Number(search.get("limit")) : 50;
  const offset = search.has("offset") ? Number(search.get("offset")) : 0;
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= 100 && Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000
    ? { limit, offset } : null;
}

type Context = { params: Promise<{ documentId: string }> };
export async function GET(request: Request, { params }: Context) {
  const { documentId } = await params;
  if (!uuid.test(documentId)) return NextResponse.json({ error: { code: "not_found", message: "Document introuvable." } }, { status: 404 });
  const secret = authSecret(request);
  if (!secret) return NextResponse.json({ error: { code: "unauthorized", message: "Clé API Bearer requise." } }, { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } });
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch {
    return NextResponse.json({ error: { code: "service_unavailable", message: "Service temporairement indisponible." } }, { status: 503 });
  }
  const hash = createHash("sha256").update(secret).digest("hex");
  const { data, error } = await supabase.rpc("api_v1_get_sales_document", { p_secret_hash: hash, p_document_id: documentId });
  if (error) {
    const invalid = error.message?.includes("Invalid API key"), missing = error.code === "P0002", denied = error.code === "42501" && !invalid;
    return NextResponse.json({ error: { code: invalid ? "unauthorized" : missing ? "not_found" : denied ? "forbidden" : "api_error", message: invalid ? "Clé invalide, expirée ou révoquée." : missing ? "Document introuvable." : denied ? "Permission documents:read requise." : "Lecture du document impossible." } }, { status: invalid ? 401 : missing ? 404 : denied ? 403 : 500, headers: { "Cache-Control": "no-store" } });
  }
  if (!data?.length) return NextResponse.json({ error: { code: "not_found", message: "Document introuvable." } }, { status: 404 });
  return NextResponse.json({ data: data[0] }, { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } });
}
