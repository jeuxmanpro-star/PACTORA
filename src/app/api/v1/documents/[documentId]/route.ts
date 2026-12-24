import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";

type Context = { params: Promise<{ documentId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: Context) {
  const { documentId } = await params;
  if (!uuid.test(documentId)) return NextResponse.json({ error: { code: "not_found", message: "Document introuvable." } }, { status: 404 });

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase.rpc("api_v1_get_sales_document", {
    p_secret_hash: auth.secretHash, p_document_id: documentId,
  });
  if (error) {
    const missing = error.code === "P0002";
    const denied = error.code === "42501";
    return NextResponse.json(
      { error: { code: missing ? "not_found" : denied ? "forbidden" : "api_error", message: missing ? "Document introuvable." : denied ? "Permission documents:read requise." : "Lecture du document impossible." } },
      { status: missing ? 404 : denied ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!data?.length) return NextResponse.json({ error: { code: "not_found", message: "Document introuvable." } }, { status: 404 });
  return NextResponse.json({ data: data[0] }, { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } });
}
