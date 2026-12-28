import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, {
    status, headers: { "Cache-Control": "no-store", "X-API-Version": "1" },
  });
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > max) return undefined;
  return value.trim() || null;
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

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const limit = search.has("limit") ? Number(search.get("limit")) : 50;
  const offset = search.has("offset") ? Number(search.get("offset")) : 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
    return errorResponse(400, "invalid_pagination", "Paramètres de pagination invalides.");
  }

  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase.rpc("api_v1_list_business_contacts", {
    p_secret_hash: auth.secretHash, p_limit: limit, p_offset: offset,
  });
  if (error) {
    const denied = error.code === "42501";
    return errorResponse(denied ? 403 : 500, denied ? "forbidden" : "api_error", denied ? "Permission contacts:read requise." : "Lecture des contacts impossible.");
  }

  const rows = (data ?? []) as Array<Record<string, unknown> & { total_count: number | string }>; 
  let total = rows.length ? Number(rows[0].total_count) : 0;
  // The SQL list RPC returns no rows when offset is beyond the last page.
  // Read the first row only in that case to preserve the real total count.
  if (rows.length === 0 && offset > 0) {
    const { data: firstPage, error: countError } = await auth.supabase.rpc("api_v1_list_business_contacts", {
      p_secret_hash: auth.secretHash, p_limit: 1, p_offset: 0,
    });
    if (countError) return errorResponse(500, "api_error", "Pagination des contacts impossible.");
    const firstRow = Array.isArray(firstPage) ? firstPage[0] : null;
    total = Number(firstRow?.total_count) || 0;
  }
  return NextResponse.json(
    { data: rows.map((row) => { const item: Record<string, unknown> = { ...row }; Reflect.deleteProperty(item, "total_count"); return item; }), pagination: { limit, offset, total, has_more: offset + rows.length < total } },
    { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}

export async function POST(request: Request) {
  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const rawKey = request.headers.get("idempotency-key");
  const idempotencyKey = rawKey?.match(/^"?([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})"?$/i)?.[1];
  if (!idempotencyKey) return errorResponse(400, "idempotency_key_required", "Fournissez un Idempotency-Key au format UUID.");

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (declaredLength > 16_384) return errorResponse(413, "payload_too_large", "Le corps dépasse 16 Ko.");

  let body: unknown;
  try {
    const bounded = await readLimitedBody(request, 16_384);
    if (bounded.tooLarge) return errorResponse(413, "payload_too_large", "Le corps dépasse 16 Ko.");
    body = JSON.parse(bounded.text);
  } catch {
    return errorResponse(400, "invalid_json", "Le corps doit être un JSON valide.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return errorResponse(400, "invalid_body", "Un objet JSON est requis.");

  const input = body as Record<string, unknown>;
  const kind = input.kind;
  const displayName = typeof input.display_name === "string" ? input.display_name.trim() : "";
  const email = optionalText(input.email, 254);
  const phone = optionalText(input.phone, 40);
  const taxIdentifier = optionalText(input.tax_identifier, 80);
  const address = optionalText(input.address, 2000);
  if (!["customer", "supplier", "both"].includes(String(kind)) || displayName.length < 2 || displayName.length > 180
    || email === undefined || phone === undefined || taxIdentifier === undefined || address === undefined) {
    return errorResponse(400, "invalid_contact", "Vérifiez kind, display_name, email, phone, tax_identifier et address.");
  }

  const normalized = {
    kind, display_name: displayName,
    email: email ?? null, phone: phone ?? null,
    tax_identifier: taxIdentifier ?? null, address: address ?? null,
  };
  const { data, error } = await auth.supabase.rpc("api_v1_create_business_contact_idempotent", {
    p_secret_hash: auth.secretHash,
    p_idempotency_key_hash: digest(idempotencyKey),
    p_request_hash: digest(JSON.stringify(normalized)),
    p_kind: normalized.kind,
    p_display_name: normalized.display_name,
    p_email: normalized.email,
    p_phone: normalized.phone,
    p_tax_identifier: normalized.tax_identifier,
    p_address: normalized.address,
  });

  if (error) {
    const denied = error.code === "42501";
    const invalid = error.code === "22023" || error.code === "23514";
    return errorResponse(denied ? 403 : invalid ? 400 : 500,
      denied ? "forbidden" : invalid ? "invalid_contact" : "api_error",
      denied ? "Permission contacts:write ou accès organisation requis." : invalid ? "Les données du contact ne sont pas valides." : "Création du contact impossible.");
  }

  const result = Array.isArray(data) ? data[0] : data;
  if (result?.state === "conflict") return errorResponse(422, "idempotency_key_reused", "Cette clé Idempotency-Key a déjà été utilisée avec un contenu différent.");
  if (result?.state === "processing") {
    return NextResponse.json(
      { error: { code: "idempotency_in_progress", message: "Une requête identique est déjà en cours. Réessayez avec la même clé." } },
      { status: 409, headers: { "Cache-Control": "no-store", "X-API-Version": "1", "Retry-After": "2" } },
    );
  }
  if (!result?.response_body || ![201].includes(Number(result.response_status))) return errorResponse(500, "api_error", "Réponse de création invalide.");

  return NextResponse.json(result.response_body, {
    status: Number(result.response_status),
    headers: {
      "Cache-Control": "no-store",
      "X-API-Version": "1",
      ...(result.state === "replay" ? { "Idempotency-Replayed": "true" } : {}),
    },
  });
}
