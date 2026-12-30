import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const limit = search.has("limit") ? Number(search.get("limit")) : 50;
  const offset = search.has("offset") ? Number(search.get("offset")) : 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
    return NextResponse.json({ error: { code: "invalid_pagination", message: "Paramètres de pagination invalides." } }, { status: 400 });
  }

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase.rpc("api_v1_list_sales_documents", {
    p_secret_hash: auth.secretHash, p_limit: limit, p_offset: offset,
  });
  if (error) {
    const denied = error.code === "42501";
    return NextResponse.json(
      { error: { code: denied ? "forbidden" : "api_error", message: denied ? "Permission documents:read requise." : "Lecture des documents impossible." } },
      { status: denied ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return NextResponse.json(
    { data: rows.map((row) => { const item: Record<string, unknown> = { ...row }; Reflect.deleteProperty(item, "total_count"); return item; }), pagination: { limit, offset, total, has_more: offset + rows.length < total } },
    { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}
