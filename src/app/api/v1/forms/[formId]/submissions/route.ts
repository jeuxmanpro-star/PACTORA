import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";
import { validateOrganizationFormAnswers, validateOrganizationFormSchema } from "@/lib/organization-forms";

type Context = { params: Promise<{ formId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, {
    status, headers: { "Cache-Control": "no-store", "X-API-Version": "1" },
  });
}

async function readLimitedBody(request: Request, maxBytes: number): Promise<{ text: string; tooLarge: boolean }> {
  if (!request.body) return { text: "", tooLarge: false };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { text: "", tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), tooLarge: false };
}

export async function GET(request: Request, { params }: Context) {
  const { formId } = await params;
  if (!uuid.test(formId)) return errorResponse(404, "not_found", "Formulaire introuvable.");

  const search = new URL(request.url).searchParams;
  const limit = search.has("limit") ? Number(search.get("limit")) : 50;
  const offset = search.has("offset") ? Number(search.get("offset")) : 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
    return errorResponse(400, "invalid_pagination", "Paramètres de pagination invalides.");
  }

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase.rpc("api_v1_list_form_submissions", {
    p_secret_hash: auth.secretHash, p_form_id: formId, p_limit: limit, p_offset: offset,
  });
  if (error) {
    const missing = error.code === "P0002", denied = error.code === "42501";
    return errorResponse(missing ? 404 : denied ? 403 : 500,
      missing ? "not_found" : denied ? "forbidden" : "api_error",
      missing ? "Formulaire introuvable." : denied ? "La clé ne possède pas la permission forms:read." : "Lecture des réponses impossible.");
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  let total = rows.length ? Number(rows[0].total_count) : 0;
  if (rows.length === 0 && offset > 0) {
    const { data: firstPage, error: countError } = await auth.supabase.rpc("api_v1_list_form_submissions", {
      p_secret_hash: auth.secretHash, p_form_id: formId, p_limit: 1, p_offset: 0,
    });
    if (countError) return errorResponse(500, "api_error", "Pagination des réponses impossible.");
    const firstRow = Array.isArray(firstPage) ? firstPage[0] : null;
    total = Number(firstRow?.total_count) || 0;
  }
  return NextResponse.json(
    { data: rows.map(({ total_count: _total, ...submission }) => submission), pagination: { limit, offset, total, has_more: offset + rows.length < total } },
    { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}

export async function POST(request: Request, { params }: Context) {
  const { formId } = await params;
  if (!uuid.test(formId)) return errorResponse(404, "not_found", "Formulaire introuvable.");

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;
  if (!auth.permissions.includes("forms:write")) return errorResponse(403, "forbidden", "La clé ne possède pas la permission forms:write.");

  const rawKey = request.headers.get("idempotency-key");
  const idempotencyKey = rawKey?.match(/^"?([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12})"?$/i)?.[1];
  if (!idempotencyKey) return errorResponse(400, "idempotency_key_required", "Fournissez un Idempotency-Key au format UUID.");

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (declaredLength > 65536) return errorResponse(413, "payload_too_large", "Le corps dépasse 64 Ko.");

  let body: unknown;
  try {
    const bounded = await readLimitedBody(request, 65536);
    if (bounded.tooLarge) return errorResponse(413, "payload_too_large", "Le corps dépasse 64 Ko.");
    body = JSON.parse(bounded.text);
  } catch {
    return errorResponse(400, "invalid_json", "Le corps doit être un JSON valide.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return errorResponse(400, "invalid_body", "Un objet JSON est requis.");
  const answersInput = (body as Record<string, unknown>).answers;
  if (!answersInput || typeof answersInput !== "object" || Array.isArray(answersInput)) return errorResponse(400, "invalid_answers", "answers doit être un objet JSON.");

  const { data: formRows, error: formError } = await auth.supabase.rpc("api_v1_get_organization_form", {
    p_secret_hash: auth.secretHash, p_form_id: formId,
  });
  if (formError) {
    const denied = formError.code === "42501", missing = formError.code === "P0002";
    return errorResponse(denied ? 403 : missing ? 404 : 500,
      denied ? "forbidden" : missing ? "not_found" : "api_error",
      denied ? "Accès au formulaire refusé." : missing ? "Formulaire introuvable." : "Lecture du schéma impossible.");
  }
  const form = Array.isArray(formRows) ? formRows[0] : null;
  if (!form || form.status !== "published") return errorResponse(404, "not_found", "Formulaire publié introuvable.");
  const schema = validateOrganizationFormSchema(form.form_schema);
  if (!schema) return errorResponse(410, "form_schema_unavailable", "Le schéma du formulaire est invalide.");
  const answers = validateOrganizationFormAnswers(schema, answersInput);
  if (!answers) return errorResponse(400, "invalid_answers", "Les réponses ne respectent pas le schéma du formulaire.");

  const { data, error } = await auth.supabase.rpc("api_v1_submit_organization_form", {
    p_secret_hash: auth.secretHash,
    p_form_id: formId,
    p_idempotency_key_hash: digest(idempotencyKey),
    p_request_hash: digest(JSON.stringify(answers)),
    p_answers: answers,
  });
  if (error) {
    const denied = error.code === "42501", missing = error.code === "P0002", invalid = error.code === "22023";
    return errorResponse(denied ? 403 : missing ? 404 : invalid ? 400 : 500,
      denied ? "forbidden" : missing ? "not_found" : invalid ? "invalid_answers" : "api_error",
      denied ? "Permission forms:write ou accès organisation requis." : missing ? "Formulaire publié introuvable." : invalid ? "Les réponses ne correspondent pas au schéma du formulaire." : "Enregistrement des réponses impossible.");
  }

  const result = Array.isArray(data) ? data[0] : data;
  if (result?.state === "conflict") return errorResponse(422, "idempotency_key_reused", "Cette clé Idempotency-Key a déjà été utilisée avec un contenu différent.");
  if (result?.state === "processing") {
    return NextResponse.json(
      { error: { code: "idempotency_in_progress", message: "Une soumission identique est déjà en cours. Réessayez avec la même clé." } },
      { status: 409, headers: { "Cache-Control": "no-store", "X-API-Version": "1", "Retry-After": "2" } },
    );
  }
  if (!result?.response_body || Number(result.response_status) !== 201) return errorResponse(500, "api_error", "Réponse de soumission invalide.");

  return NextResponse.json(result.response_body, {
    status: Number(result.response_status),
    headers: {
      "Cache-Control": "no-store",
      "X-API-Version": "1",
      ...(result.state === "replay" ? { "Idempotency-Replayed": "true" } : {}),
    },
  });
}
