import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer (pact_live_[A-Za-z0-9_-]{32,})$/);
  if (!match) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Fournissez une clé API PACTORA dans l’en-tête Authorization: Bearer." } },
      { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const limitValue = url.searchParams.get("limit");
  const offsetValue = url.searchParams.get("offset");
  const limit = limitValue === null ? 50 : Number(limitValue);
  const offset = offsetValue === null ? 0 : Number(offsetValue);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100000) {
    return NextResponse.json(
      { error: { code: "invalid_pagination", message: "limit doit être compris entre 1 et 100 et offset entre 0 et 100000." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: { code: "service_unavailable", message: "Service API temporairement indisponible." } }, { status: 503 });
  }

  const secretHash = createHash("sha256").update(match[1]).digest("hex");
  const { data, error } = await supabase.rpc("api_v1_list_organization_forms", {
    p_secret_hash: secretHash,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) {
    const invalidKey = error.message?.includes("Invalid API key");
    const denied = error.code === "42501" && !invalidKey;
    return NextResponse.json(
      { error: { code: invalidKey ? "unauthorized" : denied ? "forbidden" : "api_error", message: invalidKey ? "Clé API invalide, expirée ou révoquée." : denied ? "La clé ne possède pas la permission forms:read." : "Impossible de récupérer les formulaires." } },
      { status: invalidKey ? 401 : denied ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const forms = data ?? [];
  const total = forms.length ? Number(forms[0].total_count) : 0;
  return NextResponse.json(
    { data: forms.map(({ total_count: _total, ...form }) => form), pagination: { limit, offset, total, has_more: offset + forms.length < total } },
    { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}
