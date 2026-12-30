import { validateProductionEnvironment } from "./production-env-contract.mjs";

if (process.env.VERCEL_ENV !== "production") {
  console.log("Production environment gate: skipped outside Vercel production.");
  process.exit(0);
}

const errors = validateProductionEnvironment(process.env);
if (errors.length) {
  console.error("Production environment gate: BLOCKED");
  for (const error of errors) console.error(`- ${error}`);
  console.error("No secret values were printed. Configure a dedicated production Supabase project and verified HTTPS domain before deploying.");
  process.exit(1);
}

console.log("Production environment gate: PASS");
