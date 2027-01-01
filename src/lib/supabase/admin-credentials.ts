export type SupabaseAdminEnvironment = {
  [name: string]: string | undefined;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

/** Prefer the modern Supabase secret key and reject empty/whitespace-only values. */
export function getSupabaseAdminKey(env: SupabaseAdminEnvironment): string | undefined {
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  if (secretKey) return secretKey;

  const legacyServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return legacyServiceRoleKey || undefined;
}
