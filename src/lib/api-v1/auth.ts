import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const bearerPattern = /^Bearer (pact_live_[A-Za-z0-9_-]{32,})$/;

export function extractApiV1Secret(request: Request): string | null {
  return (request.headers.get("authorization") || "").match(bearerPattern)?.[1] ?? null;
}

export type ApiV1Auth = {
  ok: true;
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  secretHash: string;
  keyId: string;
  organizationId: string;
  permissions: string[];
};

export type ApiV1AuthResult = ApiV1Auth | { ok: false; response: NextResponse };

function authError(status: 401 | 503, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
      },
    },
  );
}

/** Validate credentials independently from resource scopes. */
export async function authenticateApiV1(request: Request): Promise<ApiV1AuthResult> {
  const secret = extractApiV1Secret(request);
  if (!secret) {
    return {
      ok: false,
      response: authError(401, "unauthorized", "Fournissez une clé PACTORA avec Authorization: Bearer."),
    };
  }

  let supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return {
      ok: false,
      response: authError(503, "service_unavailable", "Service API temporairement indisponible."),
    };
  }

  const secretHash = createHash("sha256").update(secret).digest("hex");
  try {
    const { data, error } = await supabase.rpc("authenticate_organization_api_key", {
      p_secret_hash: secretHash,
    });

    if (error) {
      return {
        ok: false,
        response: authError(503, "service_unavailable", "Vérification de la clé temporairement indisponible."),
      };
    }

    const key = Array.isArray(data) ? data[0] : data;
    if (!key?.id || !key?.organization_id || !Array.isArray(key.permissions)) {
      return {
        ok: false,
        response: authError(401, "unauthorized", "Clé API invalide, expirée ou révoquée."),
      };
    }

    // Quota parameters are policy, not client input: only the server role may mutate them.
    const admin = createSupabaseAdminClient();
    const { data: quota, error: quotaError } = await admin.rpc("consume_organization_api_rate_limit", {
      p_secret_hash: secretHash,
      p_limit: 120,
      p_window_seconds: 60,
    });
    if (quotaError) {
      return {
        ok: false,
        response: authError(503, "rate_limit_unavailable", "Le contrôle de quota est temporairement indisponible."),
      };
    }
    const quotaRow = Array.isArray(quota) ? quota[0] : quota;
    if (!quotaRow || quotaRow.allowed !== true) {
      const retryAfter = Math.max(1, Number(quotaRow?.retry_after_seconds) || 60);
      return {
        ok: false,
        response: NextResponse.json(
          { error: { code: "rate_limit_exceeded", message: "Limite de 120 requêtes par minute atteinte." } },
          { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter), "X-API-Version": "1" } },
        ),
      };
    }

    return {
      ok: true,
      supabase,
      secretHash,
      keyId: key.id,
      organizationId: key.organization_id,
      permissions: key.permissions,
    };
  } catch {
    return {
      ok: false,
      response: authError(503, "service_unavailable", "Vérification de la clé temporairement indisponible."),
    };
  }
}
