import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: Context) {
  const { formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: { code: "not_found", message: "Formulaire introuvable." } }, { status: 404 });
  const search = new URL(request.url).searchParams;
  const limit = search.has("limit") ? Number(search.get("limit")) : 50;
  const offset = search.has("offset") ? Number(search.get("offset")) : 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
    return NextResponse.json({ error: { code: "invalid_pagination", message: "limit doit être compris entre 1 et 100 et offset entre 0 et 100000." } }, { status: 400 });

  const match = (request.headers.get("authorization") || "").match(/^Bearer (pact_live_[A-Za-z0-9_-]{32,})$/);
  if (!match) return NextResponse.json(
    { error: { code: "unauthorized", message: "Fournissez une clé PACTORA avec Authorization: Bearer." } },
    { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } },
  );
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: { code: "service_unavailable", message: "Service API temporairement indisponible." } }, { status: 503 }); }
  const secretHash = createHash("sha256").update(match[1]).digest("hex");
  const { data, error } = await supabase.rpc("api_v1_list_form_submissions", {
    p_secret_hash: secretHash, p_form_id: formId, p_limit: limit, p_offset: offset,
  });
  if (error) {
    const invalidKey = error.message?.includes("Invalid API key");
    const notFound = error.code === "P0002";
    return NextResponse.json(
      { error: { code: invalidKey ? "unauthorized" : notFound ? "not_found" : "forbidden", message: invalidKey ? "Clé API invalide, expirée ou révoquée." : notFound ? "Formulaire introuvable." : "La clé ne possède pas la permission forms:read." } },
      { status: invalidKey ? 401 : notFound ? 404 : error.code === "42501" ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  const rows = data ?? [];
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return NextResponse.json({
    data: rows.map(({ total_count: _total, ...submission }) => submission),
    pagination: { limit, offset, total, has_more: offset + rows.length < total },
  }, { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } });
}
