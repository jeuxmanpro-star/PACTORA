import { hasSupabaseAdminKey } from "./production-env-contract.mjs";

const required = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];
const forbidden = [
  "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_SUPABASE_SECRET_KEY",
];

const errors = [];
const warnings = [];

for (const name of forbidden) {
  if (process.env[name]) errors.push(`${name} must never be exposed to the browser.`);
}

for (const name of required) {
  if (!process.env[name]?.trim()) errors.push(`${name} is missing.`);
}

const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
if (rawUrl) {
  try {
    const url = new URL(rawUrl);
    const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    if (!["http:", "https:"].includes(url.protocol)) {
      errors.push("NEXT_PUBLIC_SUPABASE_URL must use HTTP or HTTPS.");
    }
    if (url.protocol !== "https:" && !local) {
      errors.push("A non-local Supabase URL must use HTTPS.");
    }
    if (url.username || url.password || url.search || url.hash) {
      errors.push("NEXT_PUBLIC_SUPABASE_URL must not contain credentials, query parameters or a fragment.");
    }
    if (url.pathname !== "/") {
      errors.push("NEXT_PUBLIC_SUPABASE_URL must be the project origin, without a path.");
    }
  } catch {
    errors.push("NEXT_PUBLIC_SUPABASE_URL is not a valid absolute URL.");
  }
}

const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
if (appUrl) {
  try {
    const url = new URL(appUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      errors.push("NEXT_PUBLIC_APP_URL must use HTTP or HTTPS.");
    }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "::1"].includes(url.hostname)) {
      errors.push("A non-local NEXT_PUBLIC_APP_URL must use HTTPS.");
    }
  } catch {
    errors.push("NEXT_PUBLIC_APP_URL is not a valid absolute URL.");
  }
} else {
  warnings.push("NEXT_PUBLIC_APP_URL is unset; local development defaults may not match the target environment.");
}

if (hasSupabaseAdminKey(process.env)) {
  warnings.push("A server-only Supabase admin key is present. Keep it out of client code and never use it to bypass user-scoped RLS checks.");
} else {
  warnings.push("SUPABASE_SECRET_KEY and SUPABASE_SERVICE_ROLE_KEY are unset; server-side admin and scheduled maintenance jobs will not run.");
}

if (!process.env.CRON_SECRET?.trim()) {
  warnings.push("CRON_SECRET is unset; Vercel Cron endpoints will reject scheduled requests.");
} else if (process.env.CRON_SECRET.trim().length < 32) {
  errors.push("CRON_SECRET must contain at least 32 characters.");
}

const webhookEncryptionKey = process.env.WEBHOOK_ENCRYPTION_KEY?.trim();
if (!webhookEncryptionKey) {
  warnings.push("WEBHOOK_ENCRYPTION_KEY is unset; encrypted webhook secrets cannot be delivered.");
} else {
  const decodedKey = Buffer.from(webhookEncryptionKey, "base64");
  const canonicalKey = decodedKey.toString("base64").replace(/=+$/, "");
  if (decodedKey.length !== 32 || canonicalKey !== webhookEncryptionKey.replace(/=+$/, "")) {
    errors.push("WEBHOOK_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key (openssl rand -base64 32).");
  }
}

const pispiEncryptionKey = process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY?.trim();
if (!pispiEncryptionKey) {
  warnings.push("PI_SPI_CREDENTIALS_ENCRYPTION_KEY is unset; organization PI-SPI credentials cannot be encrypted or decrypted.");
} else {
  const decodedKey = Buffer.from(pispiEncryptionKey, "base64");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(pispiEncryptionKey)
    || decodedKey.length !== 32
    || decodedKey.toString("base64") !== pispiEncryptionKey) {
    errors.push("PI_SPI_CREDENTIALS_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key (openssl rand -base64 32).");
  }
}

const pispiServerProof = process.env.PI_SPI_RPC_SERVER_PROOF?.trim();
if (!pispiServerProof) {
  warnings.push("PI_SPI_RPC_SERVER_PROOF is unset; PI-SPI credential-vault RPC access will be blocked by RLS.");
} else if (!/^[A-Za-z0-9_-]{43}$/.test(pispiServerProof)) {
  errors.push("PI_SPI_RPC_SERVER_PROOF must be a 32-byte unpadded Base64URL token (43 characters).");
}

if (errors.length) {
  console.error("Supabase environment preflight: FAIL");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log("Supabase environment preflight: PASS");
console.log("Public URL and anonymous-key presence/format checks passed.");
for (const warning of warnings) console.warn(`WARNING: ${warning}`);
console.log("No secret values were printed.");
