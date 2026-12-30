import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";

type Context = { params: Promise<{ formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: Context) {
  const { formId } = await params;
  if (!uuid.test(formId)) return NextResponse.json({ error: { code: "not_found", message: "Formulaire introuvable." } }, { status: 404 });

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase.rpc("api_v1_get_organization_form", {
    p_secret_hash: auth.secretHash, p_form_id: formId,
  });
  if (error) {
    const missing = error.code === "P0002", denied = error.code === "42501";
    return NextResponse.json(
      { error: { code: missing ? "not_found" : denied ? "forbidden" : "api_error", message: missing ? "Formulaire introuvable." : denied ? "La clé ne possède pas la permission forms:read." : "Lecture du formulaire impossible." } },
      { status: missing ? 404 : denied ? 403 : 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!data?.length) return NextResponse.json({ error: { code: "not_found", message: "Formulaire introuvable." } }, { status: 404 });
  return NextResponse.json({ data: data[0] }, { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } });
}
