export function hasSupabaseAdminKey(env) {
  return Boolean(env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

const DEVELOPMENT_SUPABASE_PROJECT_REF = "iuwnpzmosyoeixdtlbae";

/** Validate deployment-only requirements. Local and preview builds remain usable. */
export function validateProductionEnvironment(env) {
  if (env.VERCEL_ENV !== "production") return [];

  const errors = [];
  const required = [
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "CRON_SECRET",
    "WEBHOOK_ENCRYPTION_KEY",
  ];

  for (const name of required) {
    if (!env[name]?.trim()) errors.push(`${name} is required for a production deployment.`);
  }
  if (!hasSupabaseAdminKey(env)) {
    errors.push("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required for server-side Supabase operations.");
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

  if (env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_SECRET_KEY || env.NEXT_PUBLIC_PACTOR_AI_API_KEY) {
    errors.push("Supabase service-role, Supabase secret and PACTOR-AI provider keys must never use NEXT_PUBLIC_ variables.");
  }

  const aiNames = ["PACTOR_AI_API_BASE_URL", "PACTOR_AI_API_KEY", "PACTOR_AI_MODEL"];
  const aiConfigured = aiNames.some((name) => Boolean(env[name]?.trim()));
  if (aiConfigured) {
    for (const name of aiNames) if (!env[name]?.trim()) errors.push(name + " must be configured together with the other PACTOR-AI server variables.");
    if (env.PACTOR_AI_API_BASE_URL?.trim()) {
      try {
        const aiUrl = new URL(env.PACTOR_AI_API_BASE_URL.trim());
        if (aiUrl.protocol !== "https:") errors.push("PACTOR_AI_API_BASE_URL must use HTTPS in production.");
        const endpointPath = aiUrl.pathname.replace(/\/+$/, "");
        // DeepSeek documents the API-compatible root URL; Ollama/vLLM commonly use /v1.
        if (aiUrl.username || aiUrl.password || aiUrl.search || aiUrl.hash || (endpointPath !== "" && endpointPath !== "/v1")) {
          errors.push("PACTOR_AI_API_BASE_URL must be a clean provider root URL or an OpenAI-compatible /v1 endpoint.");
        }
      } catch {
        errors.push("PACTOR_AI_API_BASE_URL must be a valid absolute HTTPS URL ending in /v1.");
      }
    }
    if (env.PACTOR_AI_API_KEY?.trim() && env.PACTOR_AI_API_KEY.trim().length < 16) errors.push("PACTOR_AI_API_KEY must contain at least 16 characters.");
    if (env.PACTOR_AI_MODEL?.trim() && env.PACTOR_AI_MODEL.trim().length > 120) errors.push("PACTOR_AI_MODEL must not exceed 120 characters.");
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
