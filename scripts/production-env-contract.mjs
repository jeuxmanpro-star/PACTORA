const DEVELOPMENT_SUPABASE_PROJECT_REF = "iuwnpzmosyoeixdtlbae";

/** Validate deployment-only requirements. Local and preview builds remain usable. */
export function validateProductionEnvironment(env) {
  if (env.VERCEL_ENV !== "production") return [];

  const errors = [];
  const required = [
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "CRON_SECRET",
    "WEBHOOK_ENCRYPTION_KEY",
  ];

  for (const name of required) {
    if (!env[name]?.trim()) errors.push(`${name} is required for a production deployment.`);
  }

  if (env.NEXT_PUBLIC_APP_URL?.trim()) {
    try {
      const appUrl = new URL(env.NEXT_PUBLIC_APP_URL.trim());
      if (appUrl.protocol !== "https:") errors.push("NEXT_PUBLIC_APP_URL must use HTTPS in production.");
      if (appUrl.username || appUrl.password || appUrl.search || appUrl.hash || appUrl.pathname !== "/") {
        errors.push("NEXT_PUBLIC_APP_URL must be a clean origin without credentials, path, query or fragment.");
      }
      if (appUrl.hostname === "vercel.app" || appUrl.hostname.endsWith(".vercel.app")) {
        errors.push("NEXT_PUBLIC_APP_URL must use the verified custom production domain, not a Vercel preview hostname.");
      }
    } catch {
      errors.push("NEXT_PUBLIC_APP_URL must be a valid absolute HTTPS URL.");
    }
  }

  if (env.NEXT_PUBLIC_SUPABASE_URL?.trim()) {
    try {
      const supabaseUrl = new URL(env.NEXT_PUBLIC_SUPABASE_URL.trim());
      if (supabaseUrl.protocol !== "https:") errors.push("NEXT_PUBLIC_SUPABASE_URL must use HTTPS in production.");
      if (supabaseUrl.username || supabaseUrl.password || supabaseUrl.search || supabaseUrl.hash || supabaseUrl.pathname !== "/") {
        errors.push("NEXT_PUBLIC_SUPABASE_URL must be a clean project origin.");
      }
      if (supabaseUrl.hostname.includes(DEVELOPMENT_SUPABASE_PROJECT_REF)) {
        errors.push("Production cannot use the pactora-dev Supabase project; provision and configure a separate production project.");
      }
    } catch {
      errors.push("NEXT_PUBLIC_SUPABASE_URL must be a valid absolute HTTPS URL.");
    }
  }

  if (env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_SECRET_KEY) {
    errors.push("Supabase service-role and secret keys must never use NEXT_PUBLIC_ variables.");
  }

  if (env.CRON_SECRET?.trim() && env.CRON_SECRET.trim().length < 32) {
    errors.push("CRON_SECRET must contain at least 32 characters.");
  }

  if (env.WEBHOOK_ENCRYPTION_KEY?.trim()) {
    const key = env.WEBHOOK_ENCRYPTION_KEY.trim();
    const decoded = Buffer.from(key, "base64");
    const canonical = decoded.toString("base64").replace(/=+$/, "");
    if (decoded.length !== 32 || canonical !== key.replace(/=+$/, "")) {
      errors.push("WEBHOOK_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key.");
    }
  }

  return errors;
}
