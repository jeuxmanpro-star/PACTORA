import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdminKey } from "./admin-credentials";

export function isSupabaseAdminConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && getSupabaseAdminKey(process.env));
}

export function createSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  // Supabase recommends the newer secret key format; retain legacy service_role support during migration.
  const serviceRoleKey = getSupabaseAdminKey(process.env);
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase service role is not configured.");
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
