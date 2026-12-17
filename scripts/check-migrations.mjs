import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const directory = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(directory).filter((file) => file.endsWith(".sql")).sort();
const errors = [];
const migrationVersions = new Map();

for (const file of files) {
  const version = file.match(/^(\d{14})_/);
  if (!version) {
    errors.push(file + ": migration filename must begin with a 14-digit timestamp and underscore.");
  } else if (migrationVersions.has(version[1])) {
    errors.push("Duplicate migration version " + version[1] + ": " + migrationVersions.get(version[1]) + " and " + file + ".");
  } else {
    migrationVersions.set(version[1], file);
  }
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

const remindersFile = files.find((file) => file.startsWith("20261214001200_contract_reminders_and_notifications"));
if (!remindersFile) {
  errors.push("Missing contract reminders and notifications migration (20261214001200).");
} else {
  const source = readFileSync(join(directory, remindersFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.user_notifications", "private in-app notification ledger"],
    ["unique (user_id, dedupe_key)", "per-recipient notification idempotency"],
    ["create policy user_notifications_select_own", "recipient-only notification reads"],
    ["revoke all on public.user_notifications from anon, authenticated", "no direct authenticated notification writes"],
    ["m.status = 'active'", "active-membership notification access boundary"],
    ["create trigger user_notifications_immutable", "immutable notification content and history"],
    ["create or replace function public.mark_user_notification_read", "single-notification acknowledgement RPC"],
    ["create or replace function public.mark_all_user_notifications_read", "bulk recipient acknowledgement RPC"],
    ["create trigger contract_approval_notifications", "approval request and decision notifications"],
    ["create or replace function public.process_contract_obligation_reminders", "scheduled obligation reminder processor"],
    ["auth.jwt() ->> 'role','') <> 'service_role'", "service-role-only scheduled processor"],
    ["grant execute on function public.process_contract_obligation_reminders(date) to service_role", "service-role-only function grant"],
    ["(now() at time zone coalesce(nullif(item.timezone,''),'utc'))::date", "organization-local calendar dates"],
    ["when days_until_due between 5 and 7 then 'due_7d'", "seven-day reminder checkpoint"],
    ["when days_until_due between -8 and -7 then 'overdue_7d'", "seven-day overdue escalation"],
    ["when days_until_due between -31 and -30 then 'overdue_30d'", "thirty-day overdue escalation"],
    ["on conflict (user_id,dedupe_key) do nothing", "idempotent notification delivery"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(`${remindersFile}: missing notification security contract: ${label}.`);
  }
  if (source.includes("grant update(read_at)")) {
    errors.push(`${remindersFile}: notification read state must remain writable only through acknowledgement RPCs.`);
  }
}

const cronRoute = join(process.cwd(), "src", "app", "api", "cron", "contract-reminders", "route.ts");
const cronSource = readFileSync(cronRoute, "utf8");
for (const [contract, label] of [
  ["process.env.CRON_SECRET", "server-only cron secret"],
  ["timingSafeEqual", "constant-time cron authorization comparison"],
  ["process.env.SUPABASE_SERVICE_ROLE_KEY", "server-only Supabase service credential"],
  ['rpc("process_contract_obligation_reminders"', "scheduled database processor invocation"],
]) {
  if (!cronSource.includes(contract)) errors.push(`Contract reminder route: missing ${label}.`);
}
const vercelConfig = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
if (!vercelConfig.crons?.some((cron) => cron.path === "/api/cron/contract-reminders" && cron.schedule === "17 0 * * *")) {
  errors.push("Vercel daily contract reminder schedule is missing or has changed.");
}

const platformBillingFile = files.find((file) => file.startsWith("20261214150000_platform_billing_core"));
if (!platformBillingFile) {
  errors.push("Missing platform billing core migration (20261214150000).");
} else {
  const source = readFileSync(join(directory, platformBillingFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.platform_billing_plans", "platform plan catalog"],
    ["create table public.platform_billing_prices", "versioned platform prices"],
    ["create table public.platform_billing_accounts", "separate platform billing identity"],
    ["create table public.platform_subscriptions", "platform subscription ledger"],
    ["create table public.platform_billing_invoices", "platform invoice ledger"],
    ["create table public.platform_payment_attempts", "platform payment attempts"],
    ["create table public.platform_provider_events", "verified provider event inbox"],
    ["create table public.platform_billing_audit_events", "platform billing audit history"],
    ["create unique index platform_subscriptions_one_open_per_account", "single non-terminal subscription per billing account"],
    ["platform_subscriptions_active_period", "active subscription requires a bounded billing period"],
    ["an active subscription period requires a paid platform invoice", "subscription activation and renewal require settled billing"],
    ["create trigger platform_subscriptions_transition_guard", "database subscription transition guard"],
    ["create trigger platform_payment_attempts_transition_guard", "database payment transition guard"],
    ["create unique index platform_payment_attempts_one_pending_per_invoice", "single in-flight collection attempt per invoice"],
    ["create trigger platform_payment_attempts_insert_guard", "exact open-invoice amount required for payment attempt"],
    ["create trigger platform_billing_invoices_update_guard", "invoice status and issued-terms guard"],
    ["create trigger platform_payment_attempts_settle_invoice", "atomic invoice settlement after verified payment"],
    ["create trigger platform_subscriptions_insert_guard", "new subscriptions start incomplete"],
    ["create trigger platform_billing_invoices_insert_guard", "new invoices start as drafts"],
    ["create trigger platform_provider_events_insert_guard", "verified provider events enter the inbox as received"],
    ["create trigger platform_provider_events_evidence_guard", "immutable verified provider evidence"],
    ["create trigger platform_subscriptions_audit", "subscription lifecycle audit events"],
    ["platform_billing.subscription_period_changed", "subscription renewal audit event"],
    ["create trigger platform_billing_invoices_audit", "invoice lifecycle audit events"],
    ["create trigger platform_payment_attempts_audit", "payment lifecycle audit events"],
    ["provider event attempt counter must advance by at most one", "provider event retry counter guard"],
    ["create trigger platform_billing_prices_version_guard", "immutable published price terms"],
    ["signature_verified_at timestamptz not null", "verified signature required for accepted provider events"],
    ["unique (provider_code, provider_event_id)", "provider event idempotency"],
    ["public.is_org_admin(organization_id)", "administrator-only billing identity access"],
    ["revoke all on function public.upsert_platform_billing_account(uuid, text, text, text) from public, anon", "public execution revoked for billing identity RPC"],
    ["grant execute on function public.upsert_platform_billing_account(uuid, text, text, text) to authenticated", "authenticated administrator billing identity RPC"],
    ["revoke all on public.platform_billing_plans, public.platform_billing_prices", "explicit client privilege boundary"],
    ["revoke delete on public.platform_billing_plans", "no destructive platform billing ledger deletes"],
    ["revoke update on public.platform_billing_audit_events from service_role", "append-only platform billing audit history"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(`${platformBillingFile}: missing platform billing security contract: ${label}.`);
  }
}

const platformBillingTest = join(process.cwd(), "scripts", "db-integration", "platform-billing.sql");
const platformBillingTestSource = readFileSync(platformBillingTest, "utf8").toLowerCase();
for (const [contract, label] of [
  ["regular member unexpectedly changed billing identity", "member cannot mutate billing identity"],
  ["unrelated identity cannot enumerate", "cross-tenant billing isolation test"],
  ["invalid subscription transition unexpectedly succeeded", "subscription transition regression test"],
  ["unpaid subscription activation unexpectedly succeeded", "unpaid subscription activation rejection test"],
  ["unpaid subscription renewal period unexpectedly succeeded", "unpaid subscription period extension rejection test"],
  ["platform-billing-renewal-001", "paid subscription renewal integration test"],
  ["platform_billing.subscription_period_changed", "subscription renewal audit regression test"],
  ["invalid payment transition unexpectedly succeeded", "payment transition regression test"],
  ["second pending attempt unexpectedly succeeded", "single in-flight attempt regression test"],
  ["duplicate payment idempotency key unexpectedly inserted", "payment attempt idempotency regression test"],
  ["duplicate provider event unexpectedly inserted", "provider webhook event idempotency regression test"],
  ["mismatched payment amount unexpectedly succeeded", "exact invoice amount regression test"],
  ["bool_and(status = 'paid')", "automatic invoice settlement regression test"],
  ["provider event evidence unexpectedly changed", "provider evidence immutability test"],
  ["platform billing audit history unexpectedly updated", "platform audit update denial test"],
  ["platform billing audit history unexpectedly deleted", "platform audit delete denial test"],
  ["processed provider event unexpectedly reopened", "provider event terminal-state regression test"],
  ["platform_billing_audit_events where billing_account_id = :'billing_account_id') >= 4", "subscription/invoice/payment audit visibility test"],
  ["published price unexpectedly changed", "price version immutability test"],
]) {
  if (!platformBillingTestSource.includes(contract)) errors.push(`Platform billing integration suite: missing ${label}.`);
}
const platformEntitlementsFile = files.find((file) => file.startsWith("20261214150100_platform_entitlements_usage"));
if (!platformEntitlementsFile) {
  errors.push("Missing platform entitlements and usage migration (20261214150100).");
} else {
  const source = readFileSync(join(directory, platformEntitlementsFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.platform_entitlement_definitions", "typed entitlement definitions"],
    ["create table public.platform_plan_entitlements", "plan-level entitlement configuration"],
    ["create table public.platform_subscription_entitlements", "immutable subscription-period entitlement snapshots"],
    ["create table public.platform_entitlement_usage_counters", "atomic quota counters"],
    ["create table public.platform_entitlement_usage_events", "idempotent usage event ledger"],
    ["create trigger platform_plan_entitlements_value_guard", "typed plan entitlement value validation"],
    ["create trigger platform_subscriptions_entitlements_grant", "automatic entitlement snapshot grants"],
    ["create or replace function public.get_effective_platform_entitlements", "membership-scoped entitlement read API"],
    ["create or replace function public.consume_platform_entitlement", "server-only entitlement consumption API"],
    ["for update of s", "subscription row lock during quota consumption"],
    ["unique (billing_account_id, idempotency_key)", "usage event idempotency"],
    ["revoke update, delete on public.platform_subscription_entitlements", "immutable granted entitlement snapshots"],
    ["public.platform_entitlement_usage_events from service_role", "append-only usage event ledger"],
    ["grant execute on function public.consume_platform_entitlement", "server-only usage consumption permission"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(`${platformEntitlementsFile}: missing entitlement security contract: ${label}.`);
  }
}

const platformEntitlementsTest = join(process.cwd(), "scripts", "db-integration", "platform-entitlements.sql");
const platformEntitlementsTestSource = readFileSync(platformEntitlementsTest, "utf8").toLowerCase();
for (const [contract, label] of [
  ["retired catalog entries remain visible", "historical subscription price visibility after catalog retirement"],
  ["viewer unexpectedly read administrator-only subscription price history", "historical price isolation from viewers"],
]) {
  if (!platformEntitlementsTestSource.includes(contract)) errors.push(`Platform entitlement integration suite: missing ${label}.`);
}
for (const [contract, label] of [
  ["outsider unexpectedly read organization entitlements", "cross-organization entitlement read denial"],
  ["authenticated client unexpectedly consumed platform entitlement", "client cannot call server-only usage meter"],
  ["authenticated client unexpectedly read raw usage events", "raw usage ledger privacy"],
  ["finite entitlement quota was unexpectedly exceeded", "finite quota enforcement"],
  ["idempotency key was unexpectedly reused with a different quantity", "idempotency payload consistency"],
  ["boolean entitlement unexpectedly accepted metered usage", "boolean entitlement type enforcement"],
  ["viewer unexpectedly consumed platform entitlement", "viewer usage denial"],
  ["platform entitlement usage history unexpectedly updated", "append-only usage history"],
  ["platform entitlement usage history unexpectedly deleted", "usage history delete denial"],
  ["granted subscription entitlement snapshot unexpectedly updated", "immutable entitlement snapshot"],
  ["entitlement-documents-use-001", "usage idempotency regression"],
]) {
  if (!platformEntitlementsTestSource.includes(contract)) errors.push(`Platform entitlement integration suite: missing ${label}.`);
}
const platformEntitlementsClient = readFileSync(
  join(process.cwd(), "src", "lib", "billing", "entitlements.ts"),
  "utf8",
);
for (const [contract, label] of [
  ['import "server-only"', "server-only entitlement client boundary"],
  ["supabase.auth.getUser()", "server-verified actor identity"],
  ["createSupabaseAdminClient()", "server-side service-role client"],
  ["target_actor_user_id: user.id", "no caller-supplied actor identity"],
]) {
  if (!platformEntitlementsClient.includes(contract)) {
    errors.push(`Platform entitlement server client: missing ${label}.`);
  }
}

const platformBillingHistoryFile = files.find((file) => file.startsWith("20261214150200_platform_billing_history_access"));
if (!platformBillingHistoryFile) {
  errors.push("Missing subscription price history access migration (20261214150200).");
} else {
  const source = readFileSync(join(directory, platformBillingHistoryFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create policy platform_billing_prices_select_subscribed_history", "administrator access to subscribed historical prices"],
    ["create policy platform_billing_plans_select_subscribed_history", "administrator access to subscribed historical plans"],
    ["security definer", "RLS-safe historical access helper functions"],
    ["set search_path = pg_catalog, public", "pinned helper search paths"],
    ["m.role in ('owner', 'admin')", "historical price access bound to active organization administrators"],
    ["public.can_read_platform_billing_price_history(id)", "non-recursive subscribed price history policy"],
    ["public.can_read_platform_billing_plan_history(id)", "non-recursive subscribed plan history policy"],
  ]) {
    if (!source.includes(contract)) errors.push(`${platformBillingHistoryFile}: missing billing history access contract: ${label}.`);
  }
}

const databaseRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
if (!databaseRunner.includes("scripts/db-integration/platform-billing.sql")) {
  errors.push("Database integration runner does not execute the platform billing suite.");
}
if (!databaseRunner.includes("scripts/db-integration/platform-entitlements.sql")) {
  errors.push("Database integration runner does not execute the platform entitlements suite.");
}

const signFile = files.find((file) => file.startsWith("20261215000200_pactora_sign_foundation"));
if (!signFile) {
  errors.push("Missing Pactora Sign foundation migration (20261215000200).");
} else {
  const source = readFileSync(join(directory, signFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.signature_requests", "tenant-scoped signing requests"],
    ["create table public.signature_signers", "ordered internal and external signers"],
    ["create table public.signature_events", "append-only signature event stream"],
    ["invitation_token_hash", "hashed external invitation tokens"],
    ["document_sha256", "immutable source document digest"],
    ["create or replace function public.create_signature_request", "atomic manager-only request creation"],
    ["security definer", "privileged request creation boundary"],
    ["set search_path = pg_catalog, public", "pinned SECURITY DEFINER search path"],
    ["create trigger signature_events_immutable", "immutable signature event history"],
    ["revoke all on public.signature_requests, public.signature_signers, public.signature_events from anon, authenticated", "no direct authenticated writes"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(signFile + ": missing Pactora Sign security contract: " + label + ".");
  }
}

const signaturePlacementFile = files.find((file) => file.startsWith("20261215000600_signature_pdf_placement_persistence"));
if (!signaturePlacementFile) {
  errors.push("Missing tenant-scoped signature PDF placement persistence migration.");
} else {
  const source = readFileSync(join(directory, signaturePlacementFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.signature_placements", "tenant-scoped normalized placement records"],
    ["foreign key (signer_id, signature_request_id, organization_id)", "placement signer/request binding"],
    ["foreign key (asset_id, organization_id)", "placement asset/tenant binding"],
    ["create policy signature_placements_select_managers", "manager-only placement reads"],
    ["create or replace function public.replace_signature_placements", "atomic placement replacement RPC"],
    ["request_row.status <> 'pending'", "placement freeze after signing starts"],
    ["s.status <> 'pending'", "placement freeze after signer interaction"],
    ["a.status = 'ready'", "only ready private assets can be placed"],
    ["a.asset_type = kind_value", "signature/stamp asset type binding"],
    ["revoke all on public.signature_placements from anon, authenticated", "no direct client placement writes"],
    ["grant execute on function public.replace_signature_placements(uuid, jsonb) to authenticated", "authenticated manager RPC entry point"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(signaturePlacementFile + ": missing placement contract: " + label + ".");
  }
}

const signaturePlacementTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "signatures.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["out-of-page placement unexpectedly succeeded", "out-of-page placement rejection test"],
  ["mismatched asset kind unexpectedly succeeded", "signature/stamp asset type test"],
  ["completed request placements unexpectedly changed", "post-ceremony placement freeze test"],
  ["direct placement insert unexpectedly succeeded", "no direct placement writes test"],
]) {
  if (!signaturePlacementTests.includes(contract)) {
    errors.push("Signature placement integration suite: missing " + label + ".");
  }
}

const signaturePdfRenderer = readFileSync(
  join(process.cwd(), "src", "lib", "signature-pdf-renderer.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["PDFDocument.load", "source PDF parser"],
  ["source_checksum_mismatch", "approved source checksum enforcement"],
  ["asset_checksum_mismatch", "private asset checksum enforcement"],
  ["pdf.attach", "embedded machine-readable evidence dossier"],
  ["finalPdfSha256", "separate final PDF digest"],
]) {
  if (!signaturePdfRenderer.includes(contract)) {
    errors.push("Signature PDF renderer: missing " + label + ".");
  }
}


const signatureFinalizationFile = files.find((file) => file.startsWith("20261215000700_signature_pdf_finalization_storage"));
if (!signatureFinalizationFile) {
  errors.push("Missing private finalized PDF storage migration.");
} else {
  const source = readFileSync(join(directory, signatureFinalizationFile), "utf8").toLowerCase();
  const contracts = [
    ["create table public.signature_pdf_finalizations", "immutable final PDF attempt records"],
    ["create unique index signature_pdf_finalizations_one_ready_per_request", "one ready PDF per signing request"],
    ["create or replace function public.reserve_signature_pdf_finalization", "manager-only finalization reservation"],
    ["create or replace function public.complete_signature_pdf_finalization", "integrity-bound final PDF completion"],
    ["create or replace function public.fail_signature_pdf_finalization", "audited finalization failure lifecycle"],
    ["r.status = 'completed'", "completed signing ceremony required"],
    ["s.consent_version is not null", "consent evidence required before reservation"],
    ["bucket_id = 'pactora-finalized-signatures'", "private final PDF storage bucket"],
    ["revoke all on public.signature_pdf_finalizations from anon, authenticated", "no direct finalization record writes"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(signatureFinalizationFile + ": missing final PDF contract: " + label + ".");
  }
}

for (const [contract, label] of [
  ["finalized pdf evidence unexpectedly changed", "finalization record immutability test"],
  ["a duplicate finalized pdf was unexpectedly reserved", "one final PDF per request test"],
  ["regular member cannot enumerate finalized pdf records", "final PDF tenant role isolation test"],
]) {
  if (!signaturePlacementTests.includes(contract)) {
    errors.push("Final PDF persistence integration suite: missing " + label + ".");
  }
}

const signatureFinalizationAction = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "signature-finalization-actions.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["membership?.status !== \"active\"", "active manager authorization"],
  ["renderFinalSignedPdf(", "server-side PDF rendering"],
  ["reserve_signature_pdf_finalization", "atomic finalization reservation"],
  ["complete_signature_pdf_finalization", "persisted finalization completion"],
  ["pactora-finalized-signatures", "private final PDF upload"],
]) {
  if (!signatureFinalizationAction.includes(contract)) {
    errors.push("Signature finalization action: missing " + label + ".");
  }
}

const signatureFinalizedDownload = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "[documentId]", "signatures", "[requestId]", "finalized", "route.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["createHash", "download checksum verification"],
  ["final_pdf_sha256", "registered output digest comparison"],
  ["Cache-Control", "private no-store download response"],
]) {
  if (!signatureFinalizedDownload.includes(contract)) {
    errors.push("Final PDF download route: missing " + label + ".");
  }
}


const placementEditor = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "signature-placement-editor.tsx"),
  "utf8",
);
if (
  !placementEditor.includes('import("pdfjs-dist/build/pdf.mjs")')
  && !placementEditor.includes('import("pdfjs-dist")')
) {
  errors.push("Visual placement editor: missing supported PDF.js browser module import.");
}
for (const [contract, label] of [
  ["GlobalWorkerOptions", "PDF.js worker configuration"],
  ["getDocument", "PDF.js page renderer"],
  ["setPointerCapture", "pointer-based placement movement"],
  ["mode: \"move\" | \"resize\"", "placement move and resize modes"],
  ["saveSignaturePlacementsAction", "atomic placement save action"],
  ["readyToSave", "required signer placement gate"],
]) {
  if (!placementEditor.includes(contract)) errors.push("Visual placement editor: missing " + label + ".");
}

const placementAction = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "signature-placement-actions.ts"),
  "utf8",
);
if (!placementAction.includes('rpc("replace_signature_placements"')) {
  errors.push("Visual placement editor does not persist through the manager-only replacement RPC.");
}

const pdfPreviewRoute = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "[documentId]", "versions", "[versionId]", "preview", "route.ts"),
  "utf8",
);
if (!pdfPreviewRoute.includes("checksum_sha256") || !pdfPreviewRoute.includes("createHash")) {
  errors.push("Visual placement preview route does not verify the immutable PDF source digest.");
}

const packageManifest = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
if (!packageManifest.dependencies?.["pdfjs-dist"] || packageManifest.scripts?.postinstall !== "node scripts/copy-pdf-worker.mjs") {
  errors.push("PDF.js dependency or deterministic worker installation step is missing.");
}

const placementReadinessMigration = files.find((file) => file.startsWith("20261215001100_enforce_signature_placement_readiness"));
if (!placementReadinessMigration) {
  errors.push("Missing database-enforced signature placement readiness migration.");
} else {
  const source = readFileSync(join(directory, placementReadinessMigration), "utf8").toLowerCase();
  const markFunctionStart = source.indexOf("create or replace function public.mark_signature_invitation_document_viewed");
  const placementGuardStart = source.indexOf("create or replace function public.guard_signature_signer_placement_readiness");
  const markFunctionBody = markFunctionStart >= 0 && placementGuardStart > markFunctionStart
    ? source.slice(markFunctionStart, placementGuardStart)
    : "";
  if (
    (source.match(/create or replace function public\\.mark_signature_invitation_document_viewed/g) ?? []).length !== 1
    || (source.match(/create or replace function public\\.guard_signature_signer_placement_readiness/g) ?? []).length !== 1
    || !markFunctionBody.includes("raw_invitation_token !~ '^[a-za-z0-9_-]+
    ["create trigger signature_signers_placement_readiness_guard", "direct RPC signing/viewing guard"],
    ["create or replace function public.mark_signature_invitation_document_viewed", "server-only verified document view transition"],
    ["current_setting('pactora.signature_document_verified', true) is distinct from 'true'", "verified-delivery-only viewed state"],
    ["'placements_ready', placements_ready", "public invitation readiness state"],
    ["required signature placements are not configured yet", "private PDF access rejection before placement"],
  ]) {
    if (!source.includes(contract)) errors.push(placementReadinessMigration + ": missing " + label + ".");
  }
}

const publicInvitationPage = readFileSync(
  join(process.cwd(), "src", "app", "sign", "[token]", "page.tsx"),
  "utf8",
);
if (
  !publicInvitationPage.includes("placements_ready")
  || !publicInvitationPage.includes("PRÉPARATION DU DOCUMENT")
  || !publicInvitationPage.includes("index: false")
) {
  errors.push("Public signature invitation page must explain placement preparation and stay out of search indexes.");
}

const signatureRequestForm = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "signatures", "create-request-form.tsx"),
  "utf8",
);
if (
  !signatureRequestForm.includes("Configurer les champs du PDF")
  || !signatureRequestForm.includes("Le serveur bloque la consultation et la signature")
) {
  errors.push("Signature request form must direct managers to complete required PDF placements before sharing links.");
}

const invitationDocumentRoute = readFileSync(
  join(process.cwd(), "src", "app", "api", "signature-invitations", "[token]", "document", "route.ts"),
  "utf8",
);
if (
  !invitationDocumentRoute.includes('"X-Robots-Tag": "noindex, nofollow, noarchive"')
  || !invitationDocumentRoute.includes('rpc("mark_signature_invitation_document_viewed"')
  || !invitationDocumentRoute.includes('"X-Document-Verified": "true"')
) {
  errors.push("Private invitation PDF response must be verified, marked viewed server-side and excluded from search indexing.");
}

const placementReadinessTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "signatures.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["a signer signed before required fields were configured", "signing rejection before placements"],
  ["the source pdf was exposed before required fields were configured", "private PDF access rejection before placements"],
  ["invitation->>'placements_ready' = 'false'", "not-ready invitation state assertion"],
  ["invitation->>'placements_ready' = 'true'", "ready invitation state assertion"],
  ["a later signer was marked viewed before earlier signers completed", "later signer view-order rejection"],
  ["a later signer received document access before earlier signers completed", "server-side later signer document-access rejection"],
  ["a direct public view rpc bypassed private pdf verification", "server-only view transition"],
  ["a signer signed without first opening the document", "document-view-before-sign rejection"],
  ["second_signer_turn", "second signer can open only after the prior signer completes"],
]) {
  if (!placementReadinessTests.includes(contract)) {
    errors.push("Signature placement readiness integration suite: missing " + label + ".");
  }
}

const institutionalReviewMigration = files.find((file) => file.startsWith("20261215002100_institutional_verification_review_lifecycle"));
if (!institutionalReviewMigration) {
  errors.push("Missing trusted institutional verification review lifecycle migration (20261215002100).");
} else {
  const source = readFileSync(join(directory, institutionalReviewMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.review_organization_verification_profile", "trusted review RPC"],
    ["auth.jwt() ->> 'role','') <> 'service_role'", "service-role-only review authorization"],
    ["create trigger organization_verification_profile_mutation_guard", "direct profile mutation guard"],
    ["institutional profiles must begin as unreviewed drafts", "unreviewed profile insertion invariant"],
    ["only the trusted review rpc can decide an institutional profile", "no direct status elevation"],
    ["provider attestation predates the submitted profile", "provider evidence chronology"],
    ["terminal institutional decisions cannot be reopened through profile saving", "terminal decision immutability"],
    ["new.review_reference is not distinct from old.review_reference", "correction resubmission preserves prior review reference"],
    ["provider_evidence_sha256", "provider evidence digest binding"],
    ["create unique index organization_verification_review_reference_uidx", "review reference uniqueness"],
    ["grant execute on function public.review_organization_verification_profile", "explicit trusted review RPC grant"],
    ["to service_role", "service-role-only execution grant"],
  ]) {
    if (!source.includes(contract)) errors.push(institutionalReviewMigration + ": missing " + label + ".");
  }
}

const institutionalReviewTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "institutional-verification.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["an organization member unexpectedly invoked the trusted review rpc", "client cannot review its own identity"],
  ["verified status without provider attestation unexpectedly succeeded", "verified status requires provider evidence"],
  ["a terminal verified profile was reviewed twice", "review decision replay rejection"],
  ["a rejected institutional profile was unexpectedly editable", "rejected profile cannot be edited"],
  ["direct service-role status mutation unexpectedly succeeded", "direct service-role status mutation rejection"],
  ["institutional review history was unexpectedly mutable", "append-only review history"],
  ["bf-oua-2026-", "declared registration data fixture"],
  ["opaque-provider-subject-001", "opaque provider subject fixture"],
]) {
  if (!institutionalReviewTests.includes(contract)) errors.push("Institutional verification integration suite: missing " + label + ".");
}

const databaseTestRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
if (!databaseTestRunner.includes("scripts/db-integration/institutional-verification.sql")) {
  errors.push("Database integration runner does not execute institutional verification review tests.");
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and database security contracts.\n`);
}
 then")
    || markFunctionBody.includes("create or replace function public.guard_signature_signer_placement_readiness")
  ) {
    errors.push(placementReadinessMigration + ": invitation document-view function is incomplete or split by another function definition.");
  }
  for (const [contract, label] of [
    ["create or replace function public.signature_request_has_required_placements", "all-signer required placement predicate"],
    ["create trigger signature_signers_placement_readiness_guard", "direct RPC signing/viewing guard"],
    ["create or replace function public.mark_signature_invitation_document_viewed", "server-only verified document view transition"],
    ["current_setting('pactora.signature_document_verified', true) is distinct from 'true'", "verified-delivery-only viewed state"],
    ["'placements_ready', placements_ready", "public invitation readiness state"],
    ["required signature placements are not configured yet", "private PDF access rejection before placement"],
  ]) {
    if (!source.includes(contract)) errors.push(placementReadinessMigration + ": missing " + label + ".");
  }
}

const publicInvitationPage = readFileSync(
  join(process.cwd(), "src", "app", "sign", "[token]", "page.tsx"),
  "utf8",
);
if (
  !publicInvitationPage.includes("placements_ready")
  || !publicInvitationPage.includes("PRÉPARATION DU DOCUMENT")
  || !publicInvitationPage.includes("index: false")
) {
  errors.push("Public signature invitation page must explain placement preparation and stay out of search indexes.");
}

const signatureRequestForm = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "signatures", "create-request-form.tsx"),
  "utf8",
);
if (
  !signatureRequestForm.includes("Configurer les champs du PDF")
  || !signatureRequestForm.includes("Le serveur bloque la consultation et la signature")
) {
  errors.push("Signature request form must direct managers to complete required PDF placements before sharing links.");
}

const invitationDocumentRoute = readFileSync(
  join(process.cwd(), "src", "app", "api", "signature-invitations", "[token]", "document", "route.ts"),
  "utf8",
);
if (
  !invitationDocumentRoute.includes('"X-Robots-Tag": "noindex, nofollow, noarchive"')
  || !invitationDocumentRoute.includes('rpc("mark_signature_invitation_document_viewed"')
  || !invitationDocumentRoute.includes('"X-Document-Verified": "true"')
) {
  errors.push("Private invitation PDF response must be verified, marked viewed server-side and excluded from search indexing.");
}

const placementReadinessTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "signatures.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["a signer signed before required fields were configured", "signing rejection before placements"],
  ["the source pdf was exposed before required fields were configured", "private PDF access rejection before placements"],
  ["invitation->>'placements_ready' = 'false'", "not-ready invitation state assertion"],
  ["invitation->>'placements_ready' = 'true'", "ready invitation state assertion"],
  ["a later signer was marked viewed before earlier signers completed", "later signer view-order rejection"],
  ["a later signer received document access before earlier signers completed", "server-side later signer document-access rejection"],
  ["a direct public view rpc bypassed private pdf verification", "server-only view transition"],
  ["a signer signed without first opening the document", "document-view-before-sign rejection"],
  ["second_signer_turn", "second signer can open only after the prior signer completes"],
]) {
  if (!placementReadinessTests.includes(contract)) {
    errors.push("Signature placement readiness integration suite: missing " + label + ".");
  }
}

const institutionalReviewMigration = files.find((file) => file.startsWith("20261215002100_institutional_verification_review_lifecycle"));
if (!institutionalReviewMigration) {
  errors.push("Missing trusted institutional verification review lifecycle migration (20261215002100).");
} else {
  const source = readFileSync(join(directory, institutionalReviewMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.review_organization_verification_profile", "trusted review RPC"],
    ["auth.jwt() ->> 'role','') <> 'service_role'", "service-role-only review authorization"],
    ["create trigger organization_verification_profile_mutation_guard", "direct profile mutation guard"],
    ["institutional profiles must begin as unreviewed drafts", "unreviewed profile insertion invariant"],
    ["only the trusted review rpc can decide an institutional profile", "no direct status elevation"],
    ["provider attestation predates the submitted profile", "provider evidence chronology"],
    ["terminal institutional decisions cannot be reopened through profile saving", "terminal decision immutability"],
    ["new.review_reference is not distinct from old.review_reference", "correction resubmission preserves prior review reference"],
    ["provider_evidence_sha256", "provider evidence digest binding"],
    ["create unique index organization_verification_review_reference_uidx", "review reference uniqueness"],
    ["grant execute on function public.review_organization_verification_profile", "explicit trusted review RPC grant"],
    ["to service_role", "service-role-only execution grant"],
  ]) {
    if (!source.includes(contract)) errors.push(institutionalReviewMigration + ": missing " + label + ".");
  }
}

const institutionalReviewTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "institutional-verification.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["an organization member unexpectedly invoked the trusted review rpc", "client cannot review its own identity"],
  ["verified status without provider attestation unexpectedly succeeded", "verified status requires provider evidence"],
  ["a terminal verified profile was reviewed twice", "review decision replay rejection"],
  ["a rejected institutional profile was unexpectedly editable", "rejected profile cannot be edited"],
  ["direct service-role status mutation unexpectedly succeeded", "direct service-role status mutation rejection"],
  ["institutional review history was unexpectedly mutable", "append-only review history"],
  ["bf-oua-2026-", "declared registration data fixture"],
  ["opaque-provider-subject-001", "opaque provider subject fixture"],
]) {
  if (!institutionalReviewTests.includes(contract)) errors.push("Institutional verification integration suite: missing " + label + ".");
}

const databaseTestRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
if (!databaseTestRunner.includes("scripts/db-integration/institutional-verification.sql")) {
  errors.push("Database integration runner does not execute institutional verification review tests.");
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and database security contracts.\n`);
}
