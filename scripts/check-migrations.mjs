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
    ["create table public.organization_invitations", "invitation table"],
    ["token_hash text not null unique", "unique one-time token digest"],
    ["create unique index organization_invitations_one_pending_email", "one pending invitation per organization/email"],
    ["create or replace function public.accept_org_invitation", "authenticated invitation acceptance RPC"],
    ["actor_email <> invitation.invited_email", "invitation email binding"],
    ["invitation.expires_at <= now()", "invitation expiry check"],
    ["create or replace function public.update_org_member", "membership governance RPC"],
    ["previous_role in ('owner', 'admin')", "protected owner/admin roles"],
    ["create or replace function public.can_edit_org", "role-aware editor helper"],
    ["m.role in ('owner', 'admin', 'manager', 'member')", "viewer read-only boundary"],
    ["create trigger sales_documents_guard_insert_role", "SECURITY DEFINER sales document insert guard"],
    ["create policy sales_payments_insert_managers", "manager-only payment insertion"],
    ['create policy "organization_invitations_select_admins"', "administrator-only invitation reads"],
    ["revoke all on function public.accept_org_invitation(text) from public", "public execution revoked for invitation acceptance"],
  ];
  const normalizedSource = source.toLowerCase();
  for (const [contract, label] of contracts) {
    if (!normalizedSource.includes(contract.toLowerCase())) errors.push(`${collaborationFile}: missing collaboration security contract: ${label}.`);
  }
}


const settingsFile = files.find((file) => file.startsWith("20261213000600_organization_settings"));
if (!settingsFile) {
  errors.push("Missing organization settings migration (20261213000600).");
} else {
  const source = readFileSync(join(directory, settingsFile), "utf8").toLowerCase();
  const contracts = [
    ["add column legal_name text", "organization legal identity field"],
    ["add column currency_code text not null default 'xof'", "organization currency default"],
    ["add column timezone text not null default 'africa/ouagadougou'", "organization time zone default"],
    ["create or replace function public.update_organization_settings", "organization settings RPC"],
    ["not public.is_org_admin(target_organization_id)", "administrator-only settings mutation"],
    ["pg_catalog.pg_timezone_names", "database-validated IANA time zone"],
    ["jsonb_typeof(item.value) <> 'string'", "settings RPC string-type validation"],
    ["organization.settings_updated", "settings audit event"],
    ["changed_fields", "audit metadata limited to changed field names"],
    ["revoke all on function public.update_organization_settings(uuid, jsonb) from public", "public execution revoked for settings RPC"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(`${settingsFile}: missing settings security contract: ${label}.`);
  }
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files: function delimiters and SECURITY DEFINER search_path checks passed.\n`);
}


const treasuryFile = files.find((file) => file.startsWith("20261214000600_treasury_accounts_and_transfers"));
if (!treasuryFile) {
  errors.push("Missing treasury accounts and transfers migration (20261214000600).");
} else {
  const source = readFileSync(join(directory, treasuryFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.cash_accounts", "organization-scoped cash accounts"],
    ["opening_balance_minor", "explicit opening balances"],
    ["add column account_id uuid", "source-ledger account attribution"],
    ["create table public.cash_transfers", "immutable internal transfer ledger"],
    ["create or replace function public.create_cash_account", "manager-only account creation RPC"],
    ["create or replace function public.create_cash_transfer", "atomic internal transfer RPC"],
    ["order by a.id", "deterministic account lock ordering"],
    ["create or replace function public.record_expense_payment_with_account", "account-attributed supplier payment RPC"],
    ["create or replace view public.cash_account_balances", "derived account balance view"],
    ["create or replace view public.cash_account_movements", "unified read-only cash movement feed"],
    ["'account_id', new.account_id", "cash account attribution in immutable audit events"],
    ["public.can_manage_org(a.organization_id)", "manager-only balance visibility"],
    ["cash transfers are immutable financial records", "immutable transfer enforcement"],
    ["cash movement date cannot precede the account opening balance date", "opening-date movement validation"],
    ["revoke all on function public.create_cash_transfer", "public execution revoked for transfer RPC"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(`${treasuryFile}: missing treasury security contract: ${label}.`);
  }
}
