import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";

type Context = { params: Promise<{ formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: Context) {
  const { formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: { code: "not_found", message: "Formulaire introuvable." } }, { status: 404 });

  const search = new URL(request.url).searchParams;
  const limit = search.has("limit") ? Number(search.get("limit")) : 50;
  const offset = search.has("offset") ? Number(search.get("offset")) : 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
    return NextResponse.json({ error: { code: "invalid_pagination", message: "Paramètres de pagination invalides." } }, { status: 400 });
  }

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase.rpc("api_v1_list_form_submissions", {
    p_secret_hash: auth.secretHash, p_form_id: formId, p_limit: limit, p_offset: offset,
  });
  if (error) {
    const missing = error.code === "P0002", denied = error.code === "42501";
    return NextResponse.json(
      { error: { code: missing ? "not_found" : denied ? "forbidden" : "api_error", message: missing ? "Formulaire introuvable." : denied ? "La clé ne possède pas la permission forms:read." : "Lecture des réponses impossible." } },
      { status: missing ? 404 : denied ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return NextResponse.json(
    { data: rows.map(({ total_count: _total, ...submission }) => submission), pagination: { limit, offset, total, has_more: offset + rows.length < total } },
    { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}
