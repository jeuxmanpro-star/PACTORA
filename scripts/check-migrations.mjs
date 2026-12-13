import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const directory = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(directory).filter((file) => file.endsWith(".sql")).sort();
const errors = [];

for (const file of files) {
  const source = readFileSync(join(directory, file), "utf8");
  const openings = source.match(/\bas\s+\$\$/gi) ?? [];
  const closings = source.match(/^\$\$;\s*$/gm) ?? [];
  if (openings.length !== closings.length) {
    errors.push(`${file}: ${openings.length} dollar-quoted function openings but ${closings.length} closings.`);
  }
  if (/\bas\s+\$(?:\s|$)/m.test(source) || /^\$;$/m.test(source)) {
    errors.push(`${file}: malformed single-dollar function delimiter detected.`);
  }

  const functions = [...source.matchAll(/create\s+or\s+replace\s+function[\s\S]*?\$\$;/gi)].map((match) => match[0]);
  for (const definition of functions) {
    if (/security\s+definer/i.test(definition) && !/set\s+search_path\s*=/i.test(definition)) {
      const name = definition.match(/create\s+or\s+replace\s+function\s+([^\s(]+)/i)?.[1] ?? "unknown";
      errors.push(`${file}: SECURITY DEFINER function ${name} must pin search_path.`);
    }
  }
}

const collaborationFile = files.find((file) => file.startsWith("20261213000500_organization_collaboration"));
if (!collaborationFile) {
  errors.push("Missing organization collaboration migration (20261213000500).");
} else {
  const source = readFileSync(join(directory, collaborationFile), "utf8");
  const contracts = [
    [/create table public\\.organization_invitations/i, "invitation table"],
    [/token_hash text not null unique/i, "unique one-time token digest"],
    [/create unique index organization_invitations_one_pending_email/i, "one pending invitation per organization/email"],
    [/create or replace function public\\.accept_org_invitation/i, "authenticated invitation acceptance RPC"],
    [/actor_email <> invitation\\.invited_email/i, "invitation email binding"],
    [/invitation\\.expires_at <= now\\(\\)/i, "invitation expiry check"],
    [/create or replace function public\\.update_org_member/i, "membership governance RPC"],
    [/previous_role in \\('owner', 'admin'\\)/i, "protected owner/admin roles"],
    [/create or replace function public\\.can_edit_org/i, "role-aware editor helper"],
    [/m\\.role in \\('owner', 'admin', 'manager', 'member'\\)/i, "viewer read-only boundary"],
    [/create trigger sales_documents_guard_insert_role/i, "SECURITY DEFINER sales document insert guard"],
    [/create policy sales_payments_insert_managers/i, "manager-only payment insertion"],
    [/create policy "organization_invitations_select_admins"/i, "administrator-only invitation reads"],
    [/revoke all on function public\\.accept_org_invitation\\(text\\) from public/i, "public execution revoked for invitation acceptance"],
  ];
  for (const [pattern, label] of contracts) {
    if (!pattern.test(source)) errors.push(`${collaborationFile}: missing collaboration security contract: ${label}.`);
  }
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files: function delimiters and SECURITY DEFINER search_path checks passed.\n`);
}
