import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { authenticateApiV1 } from "@/lib/api-v1/auth";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > max) return undefined;
  return value.trim() || null;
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

  const rows = data ?? [];
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return NextResponse.json(
    { data: rows.map(({ total_count: _total, ...item }) => item), pagination: { limit, offset, total, has_more: offset + rows.length < total } },
    { headers: { "Cache-Control": "no-store", "X-API-Version": "1" } },
  );
}

export async function POST(request: Request) {
  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const rawIdempotencyKey = request.headers.get("idempotency-key");
  const idempotencyValue = rawIdempotencyKey?.match(/^"?([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})"?$/i)?.[1];
  if (!idempotencyValue) {
    return errorResponse(400, "idempotency_key_required", "Fournissez un Idempotency-Key au format UUID.");
  }

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (declaredLength > 16_384) return errorResponse(413, "payload_too_large", "Le corps dépasse 16 Ko.");

  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 16_384) return errorResponse(413, "payload_too_large", "Le corps dépasse 16 Ko.");
    body = JSON.parse(raw);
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
  const requestHash = digest(JSON.stringify(normalized));
  const idempotencyHash = digest(idempotencyValue);
  const operation = "contacts.create";

  const { data: reservation, error: reserveError } = await auth.supabase.rpc("api_v1_begin_idempotent_request", {
    p_secret_hash: auth.secretHash,
    p_required_scope: "contacts:write",
    p_operation: operation,
    p_idempotency_key_hash: idempotencyHash,
    p_request_hash: requestHash,
  });
  if (reserveError) {
    const denied = reserveError.code === "42501";
    return errorResponse(denied ? 403 : 500, denied ? "forbidden" : "idempotency_unavailable", denied ? "Permission contacts:write requise." : "Impossible de réserver cette opération.");
  }

  const reservationRow = Array.isArray(reservation) ? reservation[0] : reservation;
  if (reservationRow?.state === "conflict") return errorResponse(422, "idempotency_key_reused", "Cette clé Idempotency-Key a déjà été utilisée avec un contenu différent.");
  if (reservationRow?.state === "processing") {
    return NextResponse.json(
      { error: { code: "request_in_progress", message: "Une requête avec cette clé est déjà en cours." } },
      { status: 409, headers: { "Cache-Control": "no-store", "Retry-After": "2", "X-API-Version": "1" } },
    );
  }
  if (reservationRow?.state === "replay" && reservationRow.response_body) {
    return NextResponse.json(reservationRow.response_body, {
      status: Number(reservationRow.response_status) || 201,
      headers: { "Cache-Control": "no-store", "X-API-Version": "1", "Idempotency-Replayed": "true" },
    });
  }
  if (reservationRow?.state !== "claimed") return errorResponse(500, "idempotency_unavailable", "État d'idempotence inattendu.");

  const { data, error } = await auth.supabase.rpc("api_v1_create_business_contact", {
    p_secret_hash: auth.secretHash,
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
    return errorResponse(denied ? 403 : invalid ? 400 : 500, denied ? "forbidden" : invalid ? "invalid_contact" : "api_error",
      denied ? "Permission contacts:write ou accès organisation requis." : invalid ? "Les données du contact ne sont pas valides." : "Création du contact impossible.");
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id) return errorResponse(500, "api_error", "Le contact a été créé sans réponse exploitable.");
  const responseBody = { data: row };
  const { error: completeError } = await auth.supabase.rpc("api_v1_complete_idempotent_request", {
    p_secret_hash: auth.secretHash,
    p_operation: operation,
    p_idempotency_key_hash: idempotencyHash,
    p_request_hash: requestHash,
    p_response_status: 201,
    p_response_body: responseBody,
  });
  if (completeError) {
    // The resource exists; the same idempotency key can reclaim after its short lease.
    return NextResponse.json(responseBody, {
      status: 201,
      headers: { "Cache-Control": "no-store", "X-API-Version": "1", "Idempotency-Store": "pending" },
    });
  }

  return NextResponse.json(responseBody, {
    status: 201,
    headers: { "Cache-Control": "no-store", "X-API-Version": "1" },
  });
}
