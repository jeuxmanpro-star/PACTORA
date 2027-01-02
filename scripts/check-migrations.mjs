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
  const dollarQuoteDelimiters = source.match(/\$\$/g) ?? [];
  if (dollarQuoteDelimiters.length % 2 !== 0) {
    errors.push(`${file}: unbalanced dollar-quote delimiters (${dollarQuoteDelimiters.length} occurrences).`);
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

const linkPreviewRetentionFile = files.find((file) => file.startsWith("20261214001900_link_preview_retention"));
if (!linkPreviewRetentionFile) {
  errors.push("Missing bounded link-preview retention migration (20261214001900).");
} else {
  const source = readFileSync(join(directory, linkPreviewRetentionFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.cleanup_link_preview_data", "bounded link-preview retention RPC"],
    ["auth.jwt() ->> 'role', '') <> 'service_role'", "service-role-only retention execution"],
    ["for update skip locked", "concurrent-safe bounded cleanup"],
    ["revoke all on function public.cleanup_link_preview_data", "public execution revoked for retention RPC"],
    ["grant execute on function public.cleanup_link_preview_data(integer, integer, integer) to service_role", "service-role-only retention grant"],
  ]) {
    if (!source.includes(contract)) errors.push(`${linkPreviewRetentionFile}: missing retention security contract: ${label}.`);
  }
}

const linkPreviewLockMigration = files.find((file) => file.startsWith("20261214002000_link_preview_fetch_lock"));
if (!linkPreviewLockMigration) {
  errors.push("Missing single-flight link-preview fetch lock migration (20261214002000).");
} else {
  const source = readFileSync(join(directory, linkPreviewLockMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.link_preview_fetch_locks", "tenant-scoped fetch lock table"],
    ["create or replace function public.acquire_link_preview_fetch_lock", "atomic fetch lock acquisition"],
    ["create or replace function public.release_link_preview_fetch_lock", "owner-only fetch lock release"],
    ["grant execute on function public.acquire_link_preview_fetch_lock(uuid, text, uuid, integer) to service_role", "service-role-only fetch lock acquisition"],
    ["grant execute on function public.release_link_preview_fetch_lock(uuid, text, uuid) to service_role", "service-role-only fetch lock release"],
  ]) {
    if (!source.includes(contract)) errors.push(`${linkPreviewLockMigration}: missing single-flight contract: ${label}.`);
  }
}
const linkPreviewRouteFile = join(process.cwd(), "src", "app", "api", "link-preview", "route.ts");
const linkPreviewRouteText = readFileSync(linkPreviewRouteFile, "utf8");
for (const [contract, label] of [
  ['{ onConflict: "organization_id,url_hash" }', "composite tenant-and-URL cache upsert target"],
  ['rpc("acquire_link_preview_fetch_lock"', "atomic fetch lock acquisition before quota"],
  ['rpc("release_link_preview_fetch_lock"', "owner-scoped lock release"],
  ['sharedFetch: true', "shared cached result for concurrent callers"],
]) {
  if (!linkPreviewRouteText.includes(contract)) errors.push(`Link preview route: missing ${label}.`);
}


const linkPreviewCardFile = join(process.cwd(), "src", "app", "app", "[organizationId]", "contracts", "link-preview-card.tsx");
const linkPreviewCardSource = readFileSync(linkPreviewCardFile, "utf8");
for (const [contract, label] of [
  ["aria-busy=\"true\"", "announced loading state"],
  ["Aperçu indisponible", "explicit unavailable state"],
  ["Réessayer", "manual retry action"],
  ["response.status === 409", "single-flight conflict handling"],
  ["[url, organizationId, retryKey]", "organization-safe request lifecycle and retry"],
  ["noopener noreferrer", "safe external navigation"],
]) {
  if (!linkPreviewCardSource.includes(contract)) errors.push(`Link preview UI: missing ${label}.`);
}
const globalCss = readFileSync(join(process.cwd(), "src", "app", "globals.css"), "utf8");
for (const [contract, label] of [
  ["@media (prefers-reduced-motion:reduce)", "reduced-motion support"],
  ["@media (prefers-reduced-transparency:reduce)", "reduced-transparency support"],
  [".link-preview-loading-ring", "branded orbital loading indicator"],
  [".link-preview-result-media", "wide image-led ready state"],
]) {
  if (!globalCss.includes(contract)) errors.push(`Link preview styling: missing ${label}.`);
}

const linkPreviewCleanupRoute = join(process.cwd(), "src", "app", "api", "cron", "link-preview-cleanup", "route.ts");
const linkPreviewCleanupSource = readFileSync(linkPreviewCleanupRoute, "utf8");
for (const [contract, label] of [
  ["process.env.CRON_SECRET", "server-only cron secret"],
  ["timingSafeEqual", "constant-time cron authorization comparison"],
  ["createSupabaseAdminClient()", "server-only service-role client"],
  ['rpc("cleanup_link_preview_data"', "scheduled retention RPC invocation"],
]) {
  if (!linkPreviewCleanupSource.includes(contract)) errors.push(`Link preview cleanup route: missing ${label}.`);
}

const vercelConfig = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
if (vercelConfig.schedules?.["contract-reminders"]?.path !== "/api/cron/contract-reminders"
  || vercelConfig.schedules["contract-reminders"]?.schedule !== "17 0 * * *"
  || vercelConfig.schedules["contract-reminders"]?.requestMethod !== "GET") {
  errors.push("Vercel daily contract reminder schedule is missing or has changed.");
}
if (vercelConfig.schedules?.["link-preview-cleanup"]?.path !== "/api/cron/link-preview-cleanup"
  || vercelConfig.schedules["link-preview-cleanup"]?.schedule !== "31 2 * * *"
  || vercelConfig.schedules["link-preview-cleanup"]?.requestMethod !== "GET") {
  errors.push("Vercel daily link preview cleanup schedule is missing or has changed.");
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


const documentTemplateSerializationMigration = files.find((file) => file.startsWith("20261227000300_serialize_document_template_history"));
if (!documentTemplateSerializationMigration) {
  errors.push("Missing concurrent-safe document template history serialization migration (20261227000300).");
} else {
  const source = readFileSync(join(directory, documentTemplateSerializationMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["pg_advisory_xact_lock", "serialized version allocation and restoration"],
    ["hashtextextended(old.organization_id::text || ':' || old.category, 0)", "organization/category scoped snapshot lock"],
    ["hashtextextended(p_organization_id::text || ':' || p_category, 0)", "organization/category scoped restore lock"],
    ["set search_path = ''", "empty SECURITY DEFINER search path"],
  ]) if (!source.includes(contract)) errors.push(documentTemplateSerializationMigration + ": missing " + label + ".");
  if (source.split("set search_path = ''").length - 1 !== 2) {
    errors.push(documentTemplateSerializationMigration + ": both SECURITY DEFINER functions must use an empty search_path.");
  }
}

const databaseRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
if (!databaseRunner.includes("scripts/db-integration/platform-billing.sql")) {
  errors.push("Database integration runner does not execute the platform billing suite.");
}
if (!databaseRunner.includes("scripts/db-integration/platform-entitlements.sql")) {
  errors.push("Database integration runner does not execute the platform entitlements suite.");
}

const procurementFile = files.find((file) => file.startsWith("20261220000102_procurement_purchase_orders"));
if (!procurementFile) {
  errors.push("Missing purchase order and goods receipt migration (20261216000500).");
} else {
  const source = readFileSync(join(directory, procurementFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.purchase_orders", "organization-scoped purchase order register"],
    ["create table public.purchase_order_lines", "bounded purchase order lines"],
    ["create table public.goods_receipts", "goods receipt ledger"],
    ["create table public.goods_receipt_lines", "goods receipt line ledger"],
    ["create or replace function public.create_purchase_order", "database-calculated purchase order creation"],
    ["create or replace function public.submit_purchase_order", "creator submission transition"],
    ["create or replace function public.approve_purchase_order", "independent manager approval"],
    ["item.created_by=auth.uid()", "creator cannot approve their own order"],
    ["create or replace function public.issue_purchase_order", "controlled order issuance"],
    ["create or replace function public.record_goods_receipt", "transactional goods receipt"],
    ["line_row.received_quantity+qty>line_row.quantity", "over-receipt prevention"],
    ["create or replace function public.link_purchase_order_expense", "supplier bill matching"],
    ["already_linked+exp.total_minor>po.total_minor", "purchase order amount cap"],
    ["create trigger goods_receipts_immutable", "append-only receipt ledger"],
    ["alter table public.purchase_orders enable row level security", "purchase order RLS"],
    ["revoke all on public.purchase_order_sequences,public.purchase_orders,public.purchase_order_lines,public.goods_receipts,public.goods_receipt_lines from anon,authenticated", "direct client DML revoked"],
    ["set search_path=pg_catalog,public", "pinned SECURITY DEFINER search path"],
  ]) {
    if (!source.includes(contract)) errors.push(`${procurementFile}: missing procurement contract: ${label}.`);
  }
}
const procurementActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");
for (const [contract, label] of [
  ["auth.getUser()", "server-side authenticated identity check"],
  ['rpc("create_purchase_order"', "purchase order creation RPC"],
  ['rpc("record_goods_receipt"', "goods receipt RPC"],
  ['rpc("reconcile_purchase_order_expense"', "three-way supplier bill matching RPC"],
]) {
  if (!procurementActions.includes(contract)) errors.push(`Procurement actions: missing ${label}.`);
}
const procurementPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
for (const [contract, label] of [
  ["from(\"purchase_orders\")", "organization-scoped purchase order register"],
  ["from(\"purchase_order_lines\")", "purchase order line display"],
  ["from(\"goods_receipts\")", "receipt history"],
  ["PurchaseOrderWorkflow", "workflow transition interface"],
]) {
  if (!procurementPage.includes(contract)) errors.push(`Procurement page: missing ${label}.`);
}

const procurementRejectionFile = files.find((file) => file.startsWith("20261220000200_procurement_rejection"));
if (!procurementRejectionFile) {
  errors.push("Missing explicit purchase order rejection migration (20261216000600).");
} else {
  const source = readFileSync(join(directory, procurementRejectionFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["add column rejection_reason text", "stored rejection reason"],
    ["create or replace function public.reject_purchase_order", "explicit rejection RPC"],
    ["item.created_by=auth.uid()", "creator cannot reject their own order"],
    ["procurement.order_rejected", "rejection audit event"],
    ["revoke all on function public.reject_purchase_order(uuid,uuid,text) from public", "public execution revoked"],
  ]) {
    if (!source.includes(contract)) errors.push(`${procurementRejectionFile}: missing rejection contract: ${label}.`);
  }
}
if (!procurementActions.includes("reject_purchase_order")) errors.push("Procurement actions: explicit rejection RPC is missing.");
if (!procurementActions.includes("target_reason")) errors.push("Procurement actions: rejection reason is not passed to the database.");
if (!procurementPage.includes('rejected:"Rejeté"')) errors.push("Procurement page: rejected status label is missing.");


const receiptSharingFile = files.find((file) => file.startsWith("20261217000200_secure_payment_receipt_sharing"));
if (!receiptSharingFile) {
  errors.push("Missing secure payment receipt sharing migration (20261217000200).");
} else {
  const source = readFileSync(join(directory, receiptSharingFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.payment_receipt_share_links", "revocable receipt share-link ledger"],
    ["token_hash text not null unique", "unique SHA-256 token digest storage"],
    ["token_hash ~", "strict token digest format"],
    ["expires_at <= created_at + interval '30 days'", "maximum share-link lifetime"],
    ["create table public.payment_receipt_share_events", "share access event ledger"],
    ["create trigger payment_receipt_share_events_immutable", "append-only share event enforcement"],
    ["create or replace function public.create_payment_receipt_share_link", "manager-scoped link creation RPC"],
    ["create or replace function public.revoke_payment_receipt_share_link", "immediate link revocation RPC"],
    ["create or replace function public.resolve_payment_receipt_share(", "limited public metadata resolver"],
    ["create or replace function public.resolve_payment_receipt_share_pdf(", "separate public PDF resolver"],
    ["set search_path = pg_catalog, public", "pinned SECURITY DEFINER search path"],
    ["grant execute on function public.resolve_payment_receipt_share(text) to anon", "anonymous metadata resolver grant"],
    ["grant execute on function public.resolve_payment_receipt_share_pdf(text) to anon", "anonymous PDF resolver grant"],
    ["revoke all on public.payment_receipt_share_links from public, anon, authenticated", "no direct client share-link writes"],
  ]) {
    if (!source.includes(contract)) errors.push(`${receiptSharingFile}: missing receipt sharing security contract: ${label}.`);
  }
}

const receiptShareRoute = join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "receipts", "[receiptId]", "share", "route.ts");
const receiptShareRouteSource = readFileSync(receiptShareRoute, "utf8");
for (const [contract, label] of [
  ["createReceiptShareToken()", "cryptographically random bearer token generation"],
  ["hashReceiptShareToken(token)", "digest-only database persistence"],
  ["process.env.NEXT_PUBLIC_APP_URL", "configured canonical public application URL"],
  ["expiryDays > 30", "bounded share expiry"],
]) {
  if (!receiptShareRouteSource.includes(contract)) errors.push(`Receipt share creation route: missing ${label}.`);
}

const publicSharePage = readFileSync(join(process.cwd(), "src", "app", "receipt-share", "page.tsx"), "utf8");
for (const [contract, label] of [
  ["window.location.hash", "fragment-only bearer token input"],
  ["window.history.replaceState", "removal of bearer token from browser address bar"],
  ['method: "POST"', "POST-only token resolution"],
  ["/api/public/receipt-shares/download", "separate POST-only PDF download endpoint"],
]) {
  if (!publicSharePage.includes(contract)) errors.push(`Public receipt share page: missing ${label}.`);
}

const stampAssetsFile = files.find((file) => file.startsWith("20261215001200_stamp_asset_library"));
if (!stampAssetsFile) {
  errors.push("Missing private Stamp Studio asset library migration (20261215001200).");
} else {
  const source = readFileSync(join(directory, stampAssetsFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.stamp_assets", "organization-scoped stamp asset registry"],
    ["alter table public.stamp_assets enable row level security", "stamp metadata RLS"],
    ["grant update (archived_at)", "archive-only update privilege"],
    ["archived_at is null", "one-way archive transition"],
    ["create policy pactora_stamp_objects_insert_managers", "manager-only private storage upload"],
    ["create or replace function public.can_delete_unregistered_stamp_object(target_path text)", "RLS-bypassing registered-object existence check for cleanup"],
    ["create policy pactora_stamp_objects_delete_unregistered_managers", "orphan-only stamp object cleanup"],
    ["create policy pactora_document_objects_delete_unregistered_stamp_outputs", "orphan-only PDF output cleanup"],
    ["name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/stamp\\.(png|jpg|webp)$'", "strict tenant-scoped storage object path"],
    ["values ('pactora-private-stamps','pactora-private-stamps',false", "private stamp storage bucket"],
    ["create or replace function public.audit_stamp_asset_change()", "stamp audit trigger function"],
    ["insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)", "canonical audit event schema"],
    ["as $", "valid dollar-quoted audit function body"],
    ["$;", "valid dollar-quoted audit function terminator"],
  ]) {
    if (!source.includes(contract)) errors.push(stampAssetsFile + ": missing stamp security contract: " + label + ".");
  }
}

const stampRendererFile = join(process.cwd(), "src", "lib", "stamp-pdf.ts");
const stampRendererSource = readFileSync(stampRendererFile, "utf8");
for (const [contract, label] of [
  ["export async function applyStampsToPdf", "server-side batch PDF renderer"],
  ["input.placements.length > 30", "bounded maximum placement batch"],
  ["sourceSha256 !== input.expectedSourceSha256", "source PDF checksum verification"],
  ["rotate: degrees(-stampRotation)", "clockwise visual rotation mapped to PDF coordinates"],
  ["mapDisplayedPlacementToPdfRect", "rotation-aware page coordinate mapping"],
]) {
  if (!stampRendererSource.includes(contract)) errors.push(`Stamp renderer: missing ${label}.`);
}
const stampActionFile = join(process.cwd(), "src", "app", "app", "[organizationId]", "stamps", "actions.ts");
const stampActionSource = readFileSync(stampActionFile, "utf8");
for (const [contract, label] of [
  ["z.array(stampPlacementSchema).min(1).max(30)", "server-validated bounded placement list"],
  ['.in("id", stampIds).eq("organization_id", input.organizationId)', "tenant-scoped multi-stamp lookup"],
  ['.is("archived_at", null)', "archived stamp exclusion"],
  ["stampBytesById", "server-side private stamp byte loading"],
]) {
  if (!stampActionSource.includes(contract)) errors.push(`Stamp action: missing ${label}.`);
}
const stampEditorFile = join(process.cwd(), "src", "app", "app", "[organizationId]", "stamps", "pdf-stamp-placement-editor.tsx");
const stampEditorSource = readFileSync(stampEditorFile, "utf8");
for (const [contract, label] of [
  ['name="placements"', "complete placement payload"],
  ["function undo()", "undo history"],
  ["function redo()", "redo history"],
  ["function duplicatePlacement", "placement duplication"],
  ['Rotation (°)', "numeric rotation control"],
  ["Conserver les proportions", "aspect ratio lock"],
]) {
  if (!stampEditorSource.includes(contract)) errors.push(`Stamp editor: missing ${label}.`);
}


const stampEvidenceFile = files.find((file) => file.startsWith("20261220000400_stamp_application_evidence"));
if (!stampEvidenceFile) {
  errors.push("Missing immutable Stamp Studio application evidence migration (20261217000100).");
} else {
  const source = readFileSync(join(directory, stampEvidenceFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["alter table public.stamp_assets", "stamp asset checksum metadata"],
    ["create trigger stamp_assets_checksum_required", "checksum required for new stamp assets"],
    ["pg_advisory_xact_lock", "race-safe organization stamp library quota"],
    ["at most 50 active stamp assets", "bounded active stamp library"],
    ["create table public.document_stamp_applications", "immutable document stamp application ledger"],
    ["revoke all on public.document_stamp_applications", "no direct client writes to stamp evidence"],
    ["document_stamp_applications_output_unique", "one application proof per output version"],
    ["create trigger document_stamp_applications_immutable", "append-only stamp application proof"],
    ["create or replace function public.register_stamp_application", "atomic version and stamp evidence registration"],
    ["for update", "document-level serialization for concurrent stamping"],
    ["for share", "source version and stamp asset locking"],
    ["stamp.applied_to_document", "stamp application audit event"],
    ["revoke all on function public.register_stamp_application", "public execution revoked for stamp registration"],
  ]) {
    if (!source.includes(contract)) errors.push(stampEvidenceFile + ": missing stamp evidence contract: " + label + ".");
  }
}
const stampActionEvidenceSource = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "stamps", "actions.ts"), "utf8");
for (const [contract, label] of [
  ["function validImageSignature", "server-side image magic-byte validation"],
  ["checksum_sha256: checksumSha256", "persisted stamp asset checksum"],
  ['rpc("register_stamp_application"', "atomic evidence registration RPC"],
  ["stampChecksumById", "server-side stamp digest verification"],
]) {
  if (!stampActionEvidenceSource.includes(contract)) errors.push("Stamp application action: missing " + label + ".");
}


const evidenceTimelineMigration = files.find((file) => file.startsWith("20261220000500_document_evidence_timeline"));
if (!evidenceTimelineMigration) {
  errors.push("Missing unified document evidence timeline migration (20261217000200).");
} else {
  const source = readFileSync(join(directory, evidenceTimelineMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.get_document_evidence_timeline", "tenant-scoped evidence timeline RPC"],
    ["security definer", "controlled privileged timeline projection"],
    ["public.can_manage_org(target_organization_id)", "manager-only timeline access"],
    ["target_limit > 200", "bounded timeline result size"],
    ["public.document_versions", "document version events"],
    ["public.document_stamp_applications", "immutable stamp application events"],
    ["public.contract_evidence", "contract evidence links"],
    ["public.sales_document_files", "commercial document file links"],
    ["public.audit_logs", "audit event projection"],
    ["revoke all on function public.get_document_evidence_timeline", "public execution revoked"],
    ["grant execute on function public.get_document_evidence_timeline", "authenticated RPC grant"],
  ]) {
    if (!source.includes(contract)) errors.push(evidenceTimelineMigration + ": missing timeline security contract: " + label + ".");
  }
}
const evidenceTimelinePage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "[documentId]", "page.tsx"), "utf8");
for (const [contract, label] of [
  ["get_document_evidence_timeline", "server-side timeline retrieval"],
  ['["owner", "admin", "manager"]', "manager-gated timeline visibility"],
  ["Chronologie documentaire", "document evidence timeline section"],
]) {
  if (!evidenceTimelinePage.includes(contract)) errors.push("Document evidence timeline page: missing " + label + ".");
}
const evidenceTimelineComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "[documentId]", "document-evidence-timeline.tsx"), "utf8");
for (const [contract, label] of [
  ["aria-label=\"Chronologie des preuves documentaires\"", "accessible timeline label"],
  ["dateTime={event.occurred_at}", "machine-readable event timestamps"],
  ["event.event_id", "stable event identity"],
]) {
  if (!evidenceTimelineComponent.includes(contract)) errors.push("Document evidence timeline UI: missing " + label + ".");
}


const supplierRfqFile = files.find((file) => file.startsWith("20261216000600_supplier_rfq_comparison"));
if (!supplierRfqFile) {
  errors.push("Missing supplier RFQ comparison migration (20261216000600).");
} else {
  const source = readFileSync(join(directory, supplierRfqFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.supplier_rfqs", "organization-scoped RFQ register"],
    ["create table public.supplier_rfq_suppliers", "invited supplier ledger"],
    ["create table public.supplier_rfq_lines", "normalized requested items"],
    ["create table public.supplier_rfq_quotes", "supplier offer ledger"],
    ["create table public.supplier_rfq_quote_lines", "comparable priced offer lines"],
    ["create or replace function public.create_supplier_rfq", "manager-only RFQ creation"],
    ["create or replace function public.issue_supplier_rfq", "controlled RFQ issuance"],
    ["create or replace function public.record_supplier_rfq_quote", "supplier offer recording"],
    ["every requested line must be priced exactly once", "complete offer line coverage"],
    ["create or replace function public.award_supplier_rfq_quote", "atomic offer award"],
    ["public.create_purchase_order(", "award converts selected quote to purchase order"],
    ["set status='awarded',awarded_quote_id=offer.id,purchase_order_id=po_id", "RFQ award and purchase order linkage"],
    ["create trigger supplier_rfq_quotes_guard_update", "immutable submitted offer terms"],
    ["alter table public.supplier_rfqs enable row level security", "RFQ row-level security"],
    ["revoke all on public.supplier_rfq_sequences,public.supplier_rfqs,public.supplier_rfq_suppliers,public.supplier_rfq_lines,public.supplier_rfq_quotes,public.supplier_rfq_quote_lines from anon,authenticated", "direct client writes revoked"],
    ["set search_path=pg_catalog,public", "pinned SECURITY DEFINER search path"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierRfqFile}: missing RFQ contract: ${label}.`);
  }
}
const rfqActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "rfq-actions.ts"), "utf8");
for (const [contract, label] of [
  ["auth.getUser()", "authenticated server actions"],
  ['rpc("create_supplier_rfq"', "RFQ creation RPC"],
  ['rpc("record_supplier_rfq_quote"', "supplier offer RPC"],
  ['rpc("award_supplier_rfq_quote"', "offer award RPC"],
]) {
  if (!rfqActions.includes(contract)) errors.push(`RFQ actions: missing ${label}.`);
}
const rfqPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
for (const [contract, label] of [
  ['from("supplier_rfqs")', "RFQ register query"],
  ['from("supplier_rfq_quotes")', "supplier offer comparison query"],
  ["SupplierRfqRegister", "RFQ comparison interface"],
]) {
  if (!rfqPage.includes(contract)) errors.push(`RFQ page: missing ${label}.`);
}
const rfqAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [contract, label] of [
  ["Supplier RFQ: multi-supplier issue", "RFQ end-to-end integration scenario"],
  ["RFQ quote line history was deletable", "append-only quote line assertion"],
  ["RFQ integration test", "atomic award-to-order assertion"],
]) {
  if (!rfqAssertions.includes(contract)) errors.push(`RFQ integration assertions: missing ${label}.`);
}


const supplierRfqIntegrityFile = files.find((file) => file.startsWith("20261220000700_supplier_rfq_quote_integrity"));
if (!supplierRfqIntegrityFile) {
  errors.push("Missing supplier RFQ quote integrity migration (20261220000700).");
} else {
  const source = readFileSync(join(directory, supplierRfqIntegrityFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["drop constraint if exists supplier_rfqs_deadline", "historical RFQ deadline compatibility"],
    ["coalesce(array_length(target_supplier_ids,1),0) not between 2 and 50", "minimum two and bounded invited suppliers"],
    ["(case when jsonb_typeof(target_lines)='array' then jsonb_array_length(target_lines) not between 1 and 100 else true end)", "safe JSON array validation"],
    ["create or replace function public.create_supplier_rfq", "safe RFQ creation validation"],
    ["create trigger supplier_rfq_quote_lines_immutable", "append-only supplier quote line history"],
    ["prepared_lines jsonb:='[]'::jsonb", "quote lines precomputed before parent insert"],
    ["seen_line_ids uuid[]:=array[]::uuid[]", "duplicate line rejection"],
    ["offer total exceeds the supported monetary precision", "bounded quote total"],
    ["create or replace function public.guard_supplier_rfq_quote_line_immutable", "dedicated append-only quote line guard"],
    ["revoke all on function public.guard_supplier_rfq_quote_line_immutable", "client execution revoked for quote line trigger"],
  ]) {
    if (!source.includes(contract)) errors.push(supplierRfqIntegrityFile + ": missing RFQ quote integrity contract: " + label + ".");
  }
}

const supplierCreditAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
const bankReconciliationFile = files.find((file) => file.startsWith("20261217000500_bank_statement_reconciliation"));
if (!bankReconciliationFile) {
  errors.push("Missing bank statement reconciliation migration (20261217000500).");
} else {
  const source = readFileSync(join(directory, bankReconciliationFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.cash_reconciliations", "organization-scoped reconciliation sessions"],
    ["create table public.cash_reconciliation_lines", "statement evidence lines"],
    ["alter table public.cash_reconciliations enable row level security", "session RLS"],
    ["alter table public.cash_reconciliation_lines enable row level security", "line RLS"],
    ["create or replace function public.create_cash_reconciliation", "atomic session creation"],
    ["create or replace function public.add_cash_reconciliation_line", "validated statement line registration"],
    ["create or replace function public.match_cash_reconciliation_line", "exact movement matching"],
    ["create or replace function public.close_cash_reconciliation", "controlled close operation"],
    ["public.cash_account_movements", "matching against source-of-truth cash movements"],
    ["public.cash_account_available_balance", "ledger balance comparison"],
    ["treasury.reconciliation_opened", "reconciliation opening audit"],
    ["treasury.reconciliation_line_matched", "line match audit"],
    ["treasury.reconciliation_closed", "reconciliation close audit"],
    ["statement and ledger balances differ", "difference blocks closing"],
    ["all statement lines must be matched", "unmatched lines block closing"],
    ["cash_reconciliation_lines_source_match_unique", "one-to-one movement matching"],
    ["matched_account_id", "account-scoped matching for both sides of internal transfers"],
    ["all ledger movements in the statement period must be matched", "complete ledger matching before close"],
    ["cash_reconciliations_account_org_currency_fk", "account organization and currency integrity"],
  ]) {
    if (!source.includes(contract)) errors.push(`${bankReconciliationFile}: missing bank reconciliation contract: ${label}.`);
  }
}

const bankReconciliationPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "cash", "reconciliation", "page.tsx"), "utf8");
const bankReconciliationActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "cash-reconciliation-actions.ts"), "utf8");
const bankReconciliationForms = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "cash-reconciliation-forms.tsx"), "utf8");
const bankCsvParser = readFileSync(join(process.cwd(), "src", "lib", "bank-statement-csv.ts"), "utf8");
const bankCsvParserTests = readFileSync(join(process.cwd(), "src", "lib", "bank-statement-csv.test.ts"), "utf8");
const bankStatementFormatsParser = readFileSync(join(process.cwd(), "src", "lib", "bank-statement-formats.ts"), "utf8");
const bankStatementFormatsTests = readFileSync(join(process.cwd(), "src", "lib", "bank-statement-formats.test.ts"), "utf8");
const bankStatementPdfParser = readFileSync(join(process.cwd(), "src", "lib", "bank-statement-pdf.ts"), "utf8");
const bankStatementPdfTests = readFileSync(join(process.cwd(), "src", "lib", "bank-statement-pdf.test.ts"), "utf8");
for (const [source, contract, label] of [
  [bankReconciliationPage, 'from "../../cash-reconciliation-forms"', "reconciliation page form import"],
  [bankReconciliationPage, "cash_reconciliations", "session list"],
  [bankReconciliationPage, "cash_reconciliation_lines", "statement line list"],
  [bankReconciliationActions, 'rpc("create_cash_reconciliation"', "session creation server action"],
  [bankReconciliationActions, 'rpc("add_cash_reconciliation_line"', "statement line server action"],
  [bankReconciliationActions, 'rpc("match_cash_reconciliation_line"', "movement matching server action"],
  [bankReconciliationActions, 'rpc("close_cash_reconciliation"', "controlled close server action"],
  [bankReconciliationForms, 'name="movementKey"', "exact source movement selector"],
  [bankReconciliationPage, 'rpc("suggest_cash_reconciliation_matches"', "ranked source movement suggestions"],
  [supplierCreditAssertions, "One ledger movement was matched to two statement lines", "one-to-one movement matching integration test"],
  [supplierCreditAssertions, "An overlapping closed reconciliation period was accepted", "closed period overlap integration test"],
  [supplierCreditAssertions, "A regular member closed a bank reconciliation", "manager-only close integration test"],
  [supplierCreditAssertions, "A statement line was added after reconciliation closure", "closed session immutability integration test"],
]) {
  if (!source.includes(contract)) errors.push(`Bank reconciliation: missing ${label}.`);
}


const bankCsvImportFile = files.find((file) => file.startsWith("20261217000600_bank_statement_csv_import"));
if (!bankCsvImportFile) {
  errors.push("Missing atomic bank statement CSV import migration (20261217000600).");
} else {
  const source = readFileSync(join(directory, bankCsvImportFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create unique index cash_reconciliation_lines_source_line_key_unique", "CSV row idempotency key"],
    ["create or replace function public.import_cash_reconciliation_lines", "atomic CSV import RPC"],
    ["line_count > 2000", "CSV batch size ceiling"],
    ["for line_item in select value from jsonb_array_elements(target_lines)", "complete row validation before insert"],
    ["treasury.reconciliation_csv_imported", "CSV import audit event"],
    ["revoke all on function public.import_cash_reconciliation_lines", "restricted CSV RPC execution"],
  ]) {
    if (!source.includes(contract)) errors.push(`${bankCsvImportFile}: missing CSV import contract: ${label}.`);
  }
}

for (const [source, contract, label] of [
  [bankReconciliationActions, 'rpc("import_cash_reconciliation_lines"', "atomic CSV import server action"],
  [bankCsvParser, "export function parseBankStatementCsv", "isolated CSV parser"],
  [bankCsvParser, "Le fichier contient un guillemet non fermé", "quoted CSV validation"],
  [bankReconciliationForms, "ImportStatementCsvForm", "CSV import form"],
  [bankReconciliationForms, "parseBankStatementFile", "multi-format parser integrated into preview form"],
  [bankStatementPdfParser, "export function parseBankStatementPdfText", "conservative PDF statement parser"],
  [bankStatementPdfParser, "ambigus", "ambiguous PDF debit/credit rejection"],
  [bankStatementPdfTests, 'describe("bank statement PDF parser"', "PDF statement parser regression tests"],
  [bankReconciliationForms, "pdfjs-dist/legacy/build/pdf.mjs", "PDF.js extraction integrated into statement preview"],
  [bankReconciliationForms, 'import("tesseract.js")', "local French/English OCR fallback for scanned PDF pages"],
  [bankReconciliationForms, "Le PDF contient", "PDF page-count safety limit"],
  [bankStatementFormatsParser, "function parseOfx", "OFX/QFX parser"],
  [bankStatementFormatsParser, "function parseMt940", "SWIFT MT940 parser"],
  [bankStatementFormatsParser, "function parseCamt053", "ISO 20022 CAMT.053 parser"],
  [bankStatementFormatsParser, "DOCTYPE|<!ENTITY", "XML entity declaration rejection"],
  [bankStatementFormatsTests, 'describe("bank statement multi-format parser"', "multi-format parser regression tests"],
  [bankStatementFormatsTests, "statement.ofx", "content-based format detection regression test"],
  [bankCsvParserTests, 'describe("bank statement CSV parser"', "CSV parser edge-case unit tests"],
  [bankReconciliationPage, "ImportStatementCsvForm", "CSV import mounted on open sessions"],
  [supplierCreditAssertions, "CSV statement import created a cash ledger movement", "CSV import does not create cash movements integration assertion"],
  [supplierCreditAssertions, "CSV import partially inserted invalid rows", "CSV import atomicity integration assertion"],
  [bankReconciliationPage, 'rpc("suggest_cash_reconciliation_matches"', "ranked suggestion retrieval query"],
  [bankReconciliationForms, "Suggestions de correspondance", "explainable suggestion presentation"],
  [bankReconciliationForms, "Confirmer manuellement un mouvement exact", "manual confirmation required for exact suggestions"],
  [supplierCreditAssertions, "suggestion.confidence_score=100 and suggestion.matchable=true", "exact suggestion ranking integration assertion"],

]) {
  if (!source.includes(contract)) errors.push(`Bank reconciliation CSV import: missing ${label}.`);
}


const bankSuggestionsFile = files.find((file) => file.startsWith("20261217000700_bank_reconciliation_suggestions"));
if (!bankSuggestionsFile) {
  errors.push("Missing ranked bank reconciliation suggestions migration (20261217000700).");
} else {
  const source = readFileSync(join(directory, bankSuggestionsFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.suggest_cash_reconciliation_matches", "ranked suggestion RPC"],
    ["confidence_score integer", "explainable confidence score"],
    ["row_number() over(partition by candidate_rows.line_id", "per-line candidate ranking"],
    ["used.matched_movement_id=m.movement_id", "exclude movements already matched"],
    ["grant execute on function public.suggest_cash_reconciliation_matches", "authenticated RPC grant"],
  ]) {
    if (!source.includes(contract)) errors.push(`${bankSuggestionsFile}: missing suggestion contract: ${label}.`);
  }
}
for (const [source, contract, label] of [
  [bankReconciliationPage, 'rpc("suggest_cash_reconciliation_matches"', "suggestion RPC loaded by reconciliation page"],
  [bankReconciliationForms, "confidence_score", "confidence displayed to finance manager"],
  [bankReconciliationForms, "Aucune suggestion ne satisfait les critères stricts", "no automatic matching when candidates are uncertain"],
  [supplierCreditAssertions, "Suggestions rank exact candidates", "suggestion ranking integration assertion"],
  [supplierCreditAssertions, "A regular member read privileged bank reconciliation suggestions", "manager-only suggestion access integration assertion"],
]) {
  if (!source.includes(contract)) errors.push(`Bank reconciliation suggestions: missing ${label}.`);
}



const supplierRfqSequenceFile = files.find((file) => file.startsWith("20261220000900_secure_supplier_rfq_sequences"));
if (!supplierRfqSequenceFile) {
  errors.push("Missing supplier RFQ sequence RLS hardening migration (20261220000900).");
} else {
  const source = readFileSync(join(directory, supplierRfqSequenceFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["alter table public.supplier_rfq_sequences enable row level security", "RLS enabled on internal RFQ number allocator"],
    ["revoke all on table public.supplier_rfq_sequences from public, anon, authenticated", "no client access to internal RFQ sequence"],
  ]) {
    if (!source.includes(contract)) errors.push(supplierRfqSequenceFile + ": missing security contract: " + label + ".");
  }
}


const bankEvidenceFile = files.find((file) => file.startsWith("20261217000800_bank_reconciliation_evidence_discrepancies"));
if (!bankEvidenceFile) {
  errors.push("Missing bank reconciliation evidence and discrepancy migration (20261217000800).");
} else {
  const source = readFileSync(join(directory, bankEvidenceFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.cash_reconciliation_evidence", "private document evidence links"],
    ["references public.document_versions(id, organization_id)", "tenant-bound private document version"],
    ["create table public.cash_reconciliation_discrepancies", "controlled discrepancy register"],
    ["status in ('open','resolved','dismissed')", "explicit discrepancy lifecycle"],
    ["create or replace function public.attach_cash_reconciliation_document", "private evidence attachment RPC"],
    ["create or replace function public.open_cash_reconciliation_discrepancy", "discrepancy opening RPC"],
    ["create or replace function public.resolve_cash_reconciliation_discrepancy", "audited discrepancy resolution RPC"],
    ["alter table public.cash_reconciliation_evidence enable row level security", "RLS enabled for private evidence"],
    ["alter table public.cash_reconciliation_discrepancies enable row level security", "RLS enabled for discrepancy register"],
    ["revoke insert, update, delete on public.cash_reconciliation_evidence", "direct evidence writes blocked"],
    ["revoke insert, update, delete on public.cash_reconciliation_discrepancies", "direct discrepancy writes blocked"],
    ["treasury.reconciliation_evidence_attached", "evidence attachment audit"],
    ["treasury.reconciliation_discrepancy_opened", "discrepancy opening audit"],
    ["treasury.reconciliation_discrepancy_", "discrepancy decision audit"],
    ["revoke insert, update, delete on public.cash_reconciliation_evidence", "no direct evidence writes"],
    ["revoke insert, update, delete on public.cash_reconciliation_discrepancies", "no direct discrepancy writes"],
  ]) {
    if (!source.includes(contract)) errors.push(`${bankEvidenceFile}: missing evidence/discrepancy contract: ${label}.`);
  }
}
const bankEvidenceActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "cash-reconciliation-actions.ts"), "utf8");
const bankEvidenceForms = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "cash-reconciliation-forms.tsx"), "utf8");
const bankEvidencePage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "cash", "reconciliation", "page.tsx"), "utf8");
for (const [source, contract, label] of [
  [bankEvidenceActions, 'rpc("attach_cash_reconciliation_document"', "private evidence server action"],
  [bankEvidenceActions, 'rpc("open_cash_reconciliation_discrepancy"', "discrepancy opening server action"],
  [bankEvidenceActions, 'rpc("resolve_cash_reconciliation_discrepancy"', "discrepancy resolution server action"],
  [bankEvidenceForms, "AttachReconciliationDocumentForm", "private document association form"],
  [bankEvidenceForms, "OpenReconciliationDiscrepancyForm", "discrepancy creation form"],
  [bankEvidenceForms, "ResolveReconciliationDiscrepancyForm", "discrepancy resolution form"],
  [bankEvidencePage, "cash_reconciliation_evidence", "evidence register retrieval"],
  [bankEvidencePage, "cash_reconciliation_discrepancies", "discrepancy register retrieval"],
  [bankEvidencePage, "document_versions", "private document picker"],
]) {
  if (!source.includes(contract)) errors.push(`Bank reconciliation evidence: missing ${label}.`);
}


const securityGrantFiles = [
  ["20261218192423_harden_security_definer_function_grants", [
    ["do $grant_hardening$", "public and anon execution revoked from SECURITY DEFINER functions"],
    ["do $grant_validation$", "anonymous SECURITY DEFINER execution audit"],
    ["resolve_payment_receipt_share_pdf", "explicitly preserved public receipt resolver"],
  ]],
  ["20261220000300_harden_new_security_definer_grants", [
    ["guard_purchase_order_update", "purchase-order trigger function hardened"],
    ["revoke all on function public.approve_purchase_order", "anonymous purchase approval blocked"],
  ]],
  ["20261220000600_harden_stamp_internal_function_grants", [
    ["guard_document_stamp_application_immutable", "stamp evidence trigger function hardened"],
    ["can_delete_unregistered_stamp_object", "stamp storage helper restricted"],
  ]],
  ["20261220000800_harden_supplier_rfq_function_grants", [
    ["issue_supplier_rfq", "RFQ issue RPC restricted to authenticated"],
    ["award_supplier_rfq_quote", "RFQ award RPC restricted to authenticated"],
  ]],
];
for (const [prefix, contracts] of securityGrantFiles) {
  const file = files.find((candidate) => candidate.startsWith(prefix));
  if (!file) {
    errors.push("Missing security grant migration: " + prefix + ".");
    continue;
  }
  const source = readFileSync(join(directory, file), "utf8").toLowerCase();
  for (const [contract, label] of contracts) {
    if (!source.includes(contract.toLowerCase())) errors.push(file + ": missing security contract: " + label + ".");
  }
}



const supplierRfqBaseFile = files.find((file) => file.startsWith("20261216000600_supplier_rfq_comparison"));
if (supplierRfqBaseFile) {
  const source = readFileSync(join(directory, supplierRfqBaseFile), "utf8").toLowerCase();
  if (source.includes("supplier_rfqs_purchase_order_fk")) {
    errors.push(supplierRfqBaseFile + ": purchase-order FK must be deferred until the purchase-order migration has run.");
  }
  if (source.includes("create trigger supplier_rfq_quote_lines_immutable")) {
    errors.push(supplierRfqBaseFile + ": quote-line immutability trigger must be installed after its dedicated guard function.");
  }
}
const supplierRfqPurchaseOrderLinkFile = files.find((file) => file.startsWith("20261220001000_supplier_rfq_purchase_order_link"));
if (!supplierRfqPurchaseOrderLinkFile) {
  errors.push("Missing deferred supplier RFQ purchase-order link migration (20261220001000).");
} else {
  const source = readFileSync(join(directory, supplierRfqPurchaseOrderLinkFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["supplier_rfqs_purchase_order_fk", "tenant-scoped RFQ to purchase order foreign key"],
    ["references public.purchase_orders(id, organization_id)", "purchase order schema dependency"],
  ]) {
    if (!source.includes(contract)) errors.push(supplierRfqPurchaseOrderLinkFile + ": missing " + label + ".");
  }
}


const stampOutputStorageFile = files.find((file) => file.startsWith("20261220001100_stamp_output_storage_insert_policy"));
if (!stampOutputStorageFile) {
  errors.push("Missing secure stamp output storage policy migration (20261220001100).");
} else {
  const source = readFileSync(join(directory, stampOutputStorageFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.can_upload_stamp_output", "manager-only stamp output upload helper"],
    ["pactora_document_stamp_outputs_insert_managers", "dedicated private PDF output upload policy"],
    ["revoke all on function public.can_upload_stamp_output(uuid,uuid) from public, anon", "anonymous execution revoked for storage helper"],
  ]) {
    if (!source.includes(contract)) errors.push(stampOutputStorageFile + ": missing " + label + ".");
  }
}


const supplierPortalFile = files.find((file) => file.startsWith("20261220001200_supplier_rfq_external_portal"));
if (!supplierPortalFile) {
  errors.push("Missing secure supplier RFQ external portal migration (20261220001200).");
} else {
  const source = readFileSync(join(directory, supplierPortalFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.supplier_rfq_invitation_links", "hashed invitation-link register"],
    ["alter table public.supplier_rfq_invitation_links enable row level security", "invitation-link RLS"],
    ["create or replace function public.create_supplier_rfq_invitation", "manager-only invitation issuance RPC"],
    ["create or replace function public.resolve_supplier_rfq_invitation", "token-scoped public invitation resolver"],
    ["create or replace function public.submit_supplier_rfq_quote_by_invitation", "atomic public quote submission RPC"],
    ["revoke all on function public.resolve_supplier_rfq_invitation(text) from public,authenticated", "resolver grants restricted to anonymous token access"],
    ["grant execute on function public.resolve_supplier_rfq_invitation(text) to anon", "public resolver grant"],
    ["revoke all on function public.submit_supplier_rfq_quote_by_invitation(text,text,integer,date,text,jsonb) from public,authenticated", "quote submission grants restricted to bearer-token access"],
    ["grant execute on function public.submit_supplier_rfq_quote_by_invitation(text,text,integer,date,text,jsonb) to anon", "public quote submission grant"],
  ]) {
    if (!source.includes(contract)) errors.push(supplierPortalFile + ": missing " + label + ".");
  }
}


const bankAllocationFile = files.find((file) => file.startsWith("20261220190000_bank_reconciliation_allocations"));
if (!bankAllocationFile) errors.push("Missing bank reconciliation allocation migration (20261220190000).");
else {
 const source=readFileSync(join(directory,bankAllocationFile),"utf8").toLowerCase();
 for(const [contract,label] of [["create table public.cash_reconciliation_line_allocations","allocation register"],["pg_advisory_xact_lock","serialized concurrent allocations"],["allocate_cash_reconciliation_movement","partial allocation RPC"],["remove_cash_reconciliation_allocation","allocation reversal RPC"],["every statement line must be fully allocated","statement allocation before close"],["every ledger movement in the period must be fully allocated","ledger allocation before close"],["remaining_amount_minor","remaining candidate amount"],["revoke insert,update,delete on public.cash_reconciliation_line_allocations","direct browser writes blocked"]]) if(!source.includes(contract)) errors.push(bankAllocationFile+": missing "+label+".");
}
const allocationActions=readFileSync(join(process.cwd(),"src","app","app","[organizationId]","cash-reconciliation-allocation-actions.ts"),"utf8");
const allocationForms=readFileSync(join(process.cwd(),"src","app","app","[organizationId]","cash-reconciliation-allocation-forms.tsx"),"utf8");
const allocationPage=readFileSync(join(process.cwd(),"src","app","app","[organizationId]","cash","reconciliation","page.tsx"),"utf8");
for(const [source,contract,label] of [[allocationActions,'rpc("allocate_cash_reconciliation_movement"',"allocation action"],[allocationActions,'rpc("remove_cash_reconciliation_allocation"',"allocation reversal"],[allocationForms,"remaining_amount_minor","remaining amount UI"],[allocationForms,"RemoveAllocation","reversible allocations"],[allocationPage,"cash_reconciliation_line_allocations","allocation data"],[allocationPage,"AllocateStatementLineForm","allocation UI"]]) if(!source.includes(contract)) errors.push("Bank reconciliation allocations: missing "+label+".");

const bankPeriodGuardFile = files.find((file) => file.startsWith("20261220190001_bank_reconciliation_period_guard"));
if (!bankPeriodGuardFile) errors.push("Missing bank reconciliation period overlap guard (20261220190001).");
else {
  const source=readFileSync(join(directory,bankPeriodGuardFile),"utf8").toLowerCase();
  for(const [contract,label] of [
    ["guard_cash_reconciliation_period_overlap","period overlap guard trigger function"],
    ["daterange(existing.period_start,existing.period_end,'[]')","closed and open period overlap detection"],
    ["cash_reconciliation_period_overlap_guard","period overlap trigger"],
    ["revoke all on function public.guard_cash_reconciliation_period_overlap() from public,anon,authenticated","trigger function execution revoked"],
  ]) if(!source.includes(contract)) errors.push(bankPeriodGuardFile+": missing "+label+".");
}

const bankSuggestionOutputFile = files.find((file) => file.startsWith("20261220190002_bank_reconciliation_suggestion_output_qualification"));
if (!bankSuggestionOutputFile) errors.push("Missing qualified bank reconciliation suggestion output migration (20261220190002).");
else {
 const source=readFileSync(join(directory,bankSuggestionOutputFile),"utf8").toLowerCase();
 for(const contract of ["select ranked.reconciliation_id","ranked.remaining_amount_minor","order by ranked.line_id,ranked.rn"]) if(!source.includes(contract)) errors.push(bankSuggestionOutputFile+": missing qualified return column "+contract+".");
}


const bankAllocationGrantFile = files.find((file) => file.startsWith("20261220190003_harden_bank_reconciliation_allocation_grants"));
if (!bankAllocationGrantFile) errors.push("Missing least-privilege allocation register grants migration (20261220190003).");
else {
 const source=readFileSync(join(directory,bankAllocationGrantFile),"utf8").toLowerCase();
 if(!source.includes("revoke all on table public.cash_reconciliation_line_allocations from public,anon,authenticated")) errors.push(bankAllocationGrantFile+": missing public and anonymous privilege revocation.");
 if(!source.includes("grant select on table public.cash_reconciliation_line_allocations to authenticated")) errors.push(bankAllocationGrantFile+": missing authenticated read grant.");
}

const bankFeePostingFile=files.find(file=>file.startsWith("20261220190004_bank_fee_reconciliation_posting"));
if(!bankFeePostingFile) errors.push("Missing atomic bank fee reconciliation posting migration (20261220190004).");
else {
 const source=readFileSync(join(directory,bankFeePostingFile),"utf8").toLowerCase();
 for(const [contract,label] of [
  ["category in (","bank fee expense category constraint"],
  ["'bank_fees'","bank fee expense category"],
  ["create table public.cash_reconciliation_bank_fees","idempotency register"],
  ["unique(line_id)","one bank fee record per statement line"],
  ["create or replace function public.record_bank_fee_from_reconciliation_line","atomic bank fee posting RPC"],
  ["public.create_expense_with_lines","expense creation reuse"],
  ["public.approve_expense","expense approval reuse"],
  ["public.record_expense_payment_with_account","account-attributed outgoing payment"],
  ["public.allocate_cash_reconciliation_movement","statement allocation"],
  ["revoke all on function public.record_bank_fee_from_reconciliation_line(uuid,uuid,text,text) from public,anon","RPC privilege hardening"]
 ]) if(!source.includes(contract)) errors.push(bankFeePostingFile+": missing "+label+".");
}


const pispiClientFile = readFileSync(join(process.cwd(), "src", "lib", "pispi", "client.ts"), "utf8");
const pispiClientTests = readFileSync(join(process.cwd(), "src", "lib", "pispi", "client.test.ts"), "utf8");
const pispiDocs = readFileSync(join(process.cwd(), "docs", "integrations", "pi-spi.md"), "utf8");
for (const [source, contract, label] of [
  [pispiClientFile, 'import "server-only"', "server-only PI-SPI client boundary"],
  [pispiClientFile, "rejectUnauthorized: true", "strict TLS certificate validation"],
  [pispiClientFile, 'accessToken("piz/compte.read")', "least-privilege account read scope"],
  [pispiClientFile, 'accessToken("piz/paiement.read")', "least-privilege payment read scope"],
  [pispiClientFile, '"/comptes"', "participant account listing endpoint"],
  [pispiClientFile, '"/paiements"', "outgoing payment history endpoint"],
  [pispiClientFile, "MAX_RESPONSE_BYTES", "bounded provider response size"],
  [pispiClientFile, "Number.isSafeInteger", "unsafe numeric balance and payment rejection"],
  [pispiClientTests, "rejects unsafe numeric provider balances", "PI-SPI amount precision regression test"],
  [pispiClientTests, "lists outgoing payments with server-side filters", "PI-SPI payment history regression test"],
  [pispiDocs, "ne constituent pas un relevé bancaire exhaustif", "explicit non-completeness boundary for bank transactions"],
  [pispiDocs, "Aucun endpoint de production n'est deviné", "no guessed production API endpoint"],
]) {
  if (!source.includes(contract)) errors.push(`PI-SPI integration: missing ${label}.`);
}

const pispiVaultMigrationFile = files.find((file) => file.startsWith("20261226172544_organization_pispi_credential_vault"));
if (!pispiVaultMigrationFile) errors.push("Missing organization PI-SPI credential vault migration (20261226172544).");
else {
  const source = readFileSync(join(directory, pispiVaultMigrationFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table if not exists public.organization_bank_connections", "organization-scoped credential vault"],
    ["alter table public.organization_bank_connections enable row level security", "credential vault RLS"],
    ["revoke all on table public.organization_bank_connections from anon, authenticated, service_role", "default vault privileges revoked"],
    ["grant select (organization_id, provider, environment, status, last_verified_at, created_at, updated_at)", "metadata-only read grant"],
    ["grant insert (organization_id, provider, environment, credentials_ciphertext", "encrypted credential insert grant"],
    ["grant update (environment, credentials_ciphertext", "encrypted credential update grant"],
    ["organization_bank_connections_manager_read", "manager-only metadata read policy"],
    ["organization_bank_connections_manager_insert", "manager-only insert policy"],
    ["organization_bank_connections_manager_update", "manager-only update policy"],
    ["organization_bank_connections_manager_delete", "manager-only delete policy"],
  ]) if (!source.includes(contract)) errors.push(pispiVaultMigrationFile + ": missing " + label + ".");
}
const pispiVaultSource = readFileSync(join(process.cwd(), "src", "lib", "pispi", "vault.ts"), "utf8");
const pispiVaultTests = readFileSync(join(process.cwd(), "src", "lib", "pispi", "vault.test.ts"), "utf8");
const pispiConnectionRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "route.ts"), "utf8");
const pispiConnectionPanel = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "pi-spi-connection-panel.tsx"), "utf8");
for (const [source, contract, label] of [
  [pispiVaultSource, '"aes-256-gcm"', "authenticated credential encryption"],
  [pispiVaultSource, "cipher.setaad", "organization-bound encryption context"],
  [pispiVaultSource, "cipher.getauthtag", "GCM authentication tag storage"],
  [pispiVaultSource, "decipher.setauthtag", "GCM authentication tag verification"],
  [pispiVaultSource, "PI_SPI_CREDENTIALS_ENCRYPTION_KEY", "dedicated server-side encryption key"],
  [pispiVaultTests, "decrypts them only for the bound organization", "cross-organization ciphertext isolation test"],
  [pispiVaultTests, "rejects ciphertext modified after storage", "ciphertext tamper detection test"],
  [pispiConnectionRoute, '["owner", "admin"]', "owner/admin connection authorization"],
  [pispiConnectionRoute, "client.listaccounts()", "provider verification before credential persistence"],
  [pispiConnectionRoute, "cache-control", "no-store response headers for connection metadata"],
  [pispiConnectionPanel, "vérifier et connecter", "organization settings connection UI"],
  [pispiConnectionPanel, 'setprivatekeypem("")', "private key cleared from the form after submission"],
]) if (!source.toLowerCase().includes(contract.toLowerCase())) errors.push("PI-SPI vault: missing " + label + ".");
if (pispiConnectionRoute.includes("createSupabaseAdminClient")) errors.push("PI-SPI vault: do not use a shared service-role client for tenant credential access.");


const pispiCredentialReadFile = files.find((file) => file.startsWith("20261226172824_read_organization_pispi_credentials_rpc"));
if (!pispiCredentialReadFile) errors.push("Missing tenant-checked PI-SPI ciphertext read RPC migration (20261226172824).");
else {
  const source = readFileSync(join(directory, pispiCredentialReadFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.read_organization_pispi_credentials", "server ciphertext read RPC"],
    ["security definer", "controlled privileged read boundary"],
    ["m.role in ('owner', 'admin')", "owner/admin membership enforcement"],
    ["revoke all on function public.read_organization_pispi_credentials(uuid) from public, anon, authenticated", "public and anonymous RPC execution revoked"],
    ["grant execute on function public.read_organization_pispi_credentials(uuid) to authenticated", "authenticated RPC grant"],
  ]) if (!source.includes(contract)) errors.push(pispiCredentialReadFile + ": missing " + label + ".");
}
const pispiServerConnection = readFileSync(join(process.cwd(), "src", "lib", "pispi", "server-connection.ts"), "utf8");
const pispiAccountsRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "accounts", "route.ts"), "utf8");
const pispiPaymentsRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "payments", "route.ts"), "utf8");
const pispiAccountDetailRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "accounts", "[accountNumber]", "route.ts"), "utf8");
for (const [source, contract, label] of [
  [pispiServerConnection, 'from("organization_bank_connections")', "server-side encrypted credential retrieval"],
  [pispiServerConnection, "credentials_ciphertext,encryption_iv,encryption_tag,encryption_version", "server-side ciphertext-only selection"],
  [pispiServerConnection, "decryptPispiCredentials", "server-side credential decryption"],
  [pispiAccountsRoute, "client.listAccounts()", "account refresh route"],
  [pispiAccountDetailRoute, "client.getAccount(accountNumber)", "account detail and live balance route"],
  [pispiAccountDetailRoute, "cache-control", "no-store account balance response"],
  [pispiPaymentsRoute, "client.listPayments(", "outgoing payment history route"],
  [pispiPaymentsRoute, "cache-control", "no-store payment history response"],
]) if (!source.toLowerCase().includes(contract.toLowerCase())) errors.push("PI-SPI read API: missing " + label + ".");


const pispiClientSource = readFileSync(join(process.cwd(), "src", "lib", "pispi", "client.ts"), "utf8");
const pispiAliasRoutes = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "accounts", "[accountNumber]", "aliases", "route.ts"), "utf8");
const pispiPaymentRequestRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "payment-requests", "route.ts"), "utf8");
const pispiPaymentConfirmationRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "payment-requests", "[transactionId]", "confirmations", "route.ts"), "utf8");
for (const [source, contract, label] of [
  [pispiClientSource, 'accessToken("piz/alias.read")', "least-privilege alias read scope"],
  [pispiClientSource, 'accessToken("piz/alias.write")', "least-privilege alias write scope"],
  [pispiClientSource, 'accessToken("piz/alias.delete")', "least-privilege alias delete scope"],
  [pispiClientSource, 'accessToken("piz/enrolement_alias.read")', "alias identity lookup scope"],
  [pispiClientSource, 'accessToken("piz/demande_paiement.write")', "invoice payment request write scope"],
  [pispiClientSource, "confirmation: true", "mandatory two-step payment request confirmation"],
  [pispiClientSource, 'refDocType: "CINV"', "invoice reference type"],
  [pispiClientTests, "creates invoice payment requests with mandatory two-step confirmation", "two-step invoice request regression test"],
  [pispiClientTests, "lists invoice payment requests with document and end-to-end references", "invoice payment final-status and reference regression test"],
  [pispiClientTests, "creates and permanently deletes an alias", "alias lifecycle regression test"],
  [pispiAliasRoutes, "client.createAlias(", "PI-SPI alias creation API"],
  [pispiPaymentRequestRoute, "createInvoicePaymentRequest(", "PI-SPI invoice collection API"],
  [pispiPaymentRequestRoute, "activeAccounts", "open-account restriction for invoice collection"],
  [pispiConnectionPanel, "loadingBalanceFor", "live account balance loading state"],
  [pispiConnectionPanel, "formatXof", "exact XOF balance formatting"],
  [pispiConnectionPanel, 'alias.type === "SHID"', "SHID-only invoice beneficiary selection"],
  [pispiPaymentConfirmationRoute, "confirmPaymentRequest(", "explicit PI-SPI confirmation API"],
  [pispiConnectionPanel, "confirmer l'envoi", "human-confirmed invoice collection UI"],
  [pispiConnectionPanel, "vérifier l'alias", "payee identity verification UI"],
]) if (!source.toLowerCase().includes(contract.toLowerCase())) errors.push("PI-SPI collection: missing " + label + ".");


const pispiServerAccessMigration = files.find((file) => file.startsWith("20261226173617_secure_pispi_vault_server_access"));
if (!pispiServerAccessMigration) errors.push("Missing server-only PI-SPI vault RLS migration (20261226173617).");
else {
  const source = readFileSync(join(directory, pispiServerAccessMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create schema if not exists extensions", "extensions schema for pgcrypto"],
    ["create extension if not exists pgcrypto with schema extensions", "pgcrypto digest implementation"],
    ["grant execute on function extensions.digest(bytea, text) to authenticated", "RLS proof digest execution grant"],
    ["x-pactora-server-proof", "server-only proof header"],
    ["extensions.digest", "hashed proof validation"],
    ["drop function if exists public.read_organization_pispi_credentials(uuid)", "browser-callable ciphertext RPC removed"],
    ["organization_bank_connections_manager_read", "server-only read policy"],
    ["organization_bank_connections_manager_insert", "server-only insert policy"],
    ["organization_bank_connections_manager_update", "server-only update policy"],
    ["organization_bank_connections_manager_delete", "server-only delete policy"],
  ]) if (!source.includes(contract)) errors.push(pispiServerAccessMigration + ": missing " + label + ".");
}
const offlineDraftVaultMigration = files.find((file) => file.startsWith("20261226182428_offline_sales_draft_cloud_vault"));
if (!offlineDraftVaultMigration) errors.push("Missing owner-scoped cloud sales draft vault migration (20261226182428).");
else {
  const source = readFileSync(join(directory, offlineDraftVaultMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["alter table public.offline_sales_drafts enable row level security", "cloud draft RLS enabled"],
    ["user_id = (select auth.uid())", "per-user cloud draft read boundary"],
    ["public.can_edit_org(target_organization_id)", "editable organization role required for sync"],
    ["revision = revision + 1", "optimistic cloud draft revision"],
    ["where id = target_id", "id-scoped cloud draft update"],
    ["and user_id = actor_id", "owner-scoped cloud draft update"],
    ["grant execute on function public.sync_offline_sales_draft", "authenticated sync RPC"],
  ]) if (!source.includes(contract)) errors.push(offlineDraftVaultMigration + ": missing " + label + ".");
}
const offlineDraftDeleteMigration = files.find((file) => file.startsWith("20261226182435_offline_sales_draft_delete"));
if (!offlineDraftDeleteMigration) errors.push("Missing owner-scoped cloud sales draft deletion migration (20261226182435).");
else {
  const source = readFileSync(join(directory, offlineDraftDeleteMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["user_id = actor_id", "owner-only cloud draft deletion"],
    ["grant execute on function public.delete_offline_sales_draft(uuid,uuid) to authenticated", "authenticated cloud draft delete RPC"],
    ["revoke all on function public.delete_offline_sales_draft(uuid,uuid) from public, anon", "anonymous cloud draft deletion revoked"],
  ]) if (!source.includes(contract)) errors.push(offlineDraftDeleteMigration + ": missing " + label + ".");
}
const pgcryptoCompatibility = readFileSync(join(directory, "20261226180936_pgcrypto_legacy_digest_compatibility.sql"), "utf8").toLowerCase();
for (const signature of ["public.digest(data bytea, type text)", "public.digest(data text, type text)"]) {
  if (!pgcryptoCompatibility.includes(signature)) errors.push("PGCrypto compatibility: missing " + signature + ".");
}
if (!pgcryptoCompatibility.includes("revoke all on function public.digest(bytea, text) from public, anon")
  || !pgcryptoCompatibility.includes("revoke all on function public.digest(text, text) from public, anon")
  || !pgcryptoCompatibility.includes("grant execute on function public.digest(bytea, text) to authenticated, service_role")
  || !pgcryptoCompatibility.includes("grant execute on function public.digest(text, text) to authenticated, service_role")) {
  errors.push("PGCrypto compatibility: digest wrappers must be callable by authenticated RPCs but not by anon/public.");
}
const pispiSupabaseServer = readFileSync(join(process.cwd(), "src", "lib", "supabase", "server.ts"), "utf8");
if (!pispiSupabaseServer.includes("PI_SPI_RPC_SERVER_PROOF") || !pispiSupabaseServer.includes("x-pactora-server-proof")) {
  errors.push("PI-SPI vault: server Supabase client must attach the private proof header.");
}

if (!JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).dependencies?.undici) {
  errors.push("PI-SPI integration: undici must remain an explicit runtime dependency.");
}


const pispiPaymentVerificationRoute = readFileSync(join(process.cwd(), "src", "app", "api", "organizations", "[organizationId]", "bank-connections", "pi-spi", "payment-requests", "[transactionId]", "verify", "route.ts"), "utf8");
for (const [source, contract, label] of [
  [pispiClientFile, 'accessToken("piz/demande_paiement.read")', "least-privilege payment request lookup scope"],
  [pispiClientFile, 'accessToken("piz/paiement.read")', "least-privilege end-to-end status verification scope"],
  [pispiClientFile, "verifyReceivedPayment(endToEndId", "PI-SPI end-to-end status verifier"],
  [pispiClientFile, '"/statuts"', "official end-to-end status endpoint"],
  [pispiClientFile, '"/demandes-paiements/"', "server-side payment request lookup endpoint"],
  [pispiClientTests, "resolves an invoice request server-side and verifies its end-to-end payment status", "manual incoming payment verification regression test"],
  [pispiClientTests, "rejects malformed transaction and end-to-end references", "payment verification input validation test"],
  [pispiPaymentVerificationRoute, "client.getPaymentRequest(transactionId)", "server-side lookup of the organization's payment request"],
  [pispiPaymentVerificationRoute, "client.verifyReceivedPayment(paymentRequest.endToEndId)", "server-side end-to-end verification"],
  [pispiPaymentVerificationRoute, '["owner", "admin"]', "owner/admin-only payment verification"],
  [pispiPaymentVerificationRoute, "cache-control", "private no-store payment verification response"],
  [pispiConnectionPanel, "verifyPaymentRequest(item.transactionId)", "manual payment verification UI"],
]) if (!source.toLowerCase().includes(contract.toLowerCase())) errors.push("PI-SPI payment verification: missing " + label + ".");


const pispiInvoiceReconciliationMigration = files.find((file) => file.startsWith("20261226210000_pispi_invoice_payment_reconciliation"));
if (!pispiInvoiceReconciliationMigration) errors.push("Missing PI-SPI invoice reconciliation migration (20261226210000).");
else {
  const source = readFileSync(join(directory, pispiInvoiceReconciliationMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.pispi_invoice_payment_requests", "invoice-linked PI-SPI request ledger"],
    ["unique (organization_id, transaction_id)", "organization-scoped transaction idempotency"],
    ["unique (organization_id, end_to_end_id)", "end-to-end transaction uniqueness"],
    ["public.register_pispi_invoice_payment_request", "atomic invoice and outstanding-balance reservation"],
    ["reserved_total", "pending PI-SPI request reservation against over-collection"],
    ["public.update_pispi_invoice_payment_request", "provider request state persistence"],
    ["public.record_pispi_invoice_payment", "atomic irreversible payment posting"],
    ["target_verified_status is distinct from 'irrevocable'", "only final PI-SPI payments can post"],
    ["a valid pi-spi end-to-end identifier is required", "verified end-to-end identifier is mandatory for ledger posting"],
    ["'pi-spi:' || request_row.end_to_end_id", "end-to-end payment reference on the sales ledger"],
    ["extensions.digest", "private server-proof validation"],
    ["revoke all on public.pispi_invoice_payment_requests from anon, authenticated", "no direct client writes to the PI-SPI reconciliation ledger"],
    ["sales_payment_id uuid unique", "one sales ledger payment per PI-SPI request"],
  ]) if (!source.includes(contract)) errors.push(pispiInvoiceReconciliationMigration + ": missing " + label + ".");
}
for (const [source, contract, label] of [
  [pispiPaymentRequestRoute, 'rpc("register_pispi_invoice_payment_request"', "PI-SPI invoice request must reserve a real invoice balance"],
  [pispiPaymentRequestRoute, 'rpc("update_pispi_invoice_payment_request"', "provider request state must be persisted"],
  [pispiPaymentConfirmationRoute, 'rpc("update_pispi_invoice_payment_request"', "PI-SPI confirmation state must be persisted"],
  [pispiPaymentVerificationRoute, 'from("pispi_invoice_payment_requests")', "verification must require an invoice-linked PACTORA request"],
  [pispiPaymentVerificationRoute, 'rpc("record_pispi_invoice_payment"', "irrevocable transfer must post to the sales payment ledger"],
  [pispiPaymentVerificationRoute, "paymentRequest.amountXof", "provider amount must match the invoice request"],
  [pispiPaymentVerificationRoute, "paymentRequest.payeeAlias", "provider beneficiary must match the organization alias"],
]) if (!source.toLowerCase().includes(contract.toLowerCase())) errors.push("PI-SPI invoice reconciliation: missing " + label + ".");


const pispiReconciliationSecurityTest = readFileSync(join(process.cwd(), "scripts", "db-integration", "pispi-invoice-reconciliation-security.sql"), "utf8").toLowerCase();
const databaseTestRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
for (const [contract, label] of [
  ["has_table_privilege('authenticated', 'public.pispi_invoice_payment_requests', 'insert')", "PI-SPI reconciliation ledger direct insert privilege regression test"],
  ["without server proof", "PI-SPI private server proof denial regression test"],
  ["direct pi-spi reconciliation ledger insert unexpectedly succeeded", "PI-SPI direct-write denial regression test"],
]) if (!pispiReconciliationSecurityTest.includes(contract)) errors.push("PI-SPI reconciliation database test: missing " + label + ".");
if (!databaseTestRunner.includes("pispi-invoice-reconciliation-security.sql")) {
  errors.push("Database test runner: PI-SPI reconciliation security test is not executed.");
}


const webhookSchedule = vercelConfig.schedules?.["webhook-deliveries"];
const webhookWorkerRoute = readFileSync(join(process.cwd(), "src", "app", "api", "cron", "webhook-deliveries", "route.ts"), "utf8");
if (!webhookSchedule
  || webhookSchedule.path !== "/api/cron/webhook-deliveries"
  || webhookSchedule.schedule !== "*/15 * * * *"
  || webhookSchedule.requestMethod !== "GET") {
  errors.push("Webhook delivery engine: durable worker must be scheduled every 15 minutes with GET.");
}
if (!webhookWorkerRoute.includes("export const maxDuration = 300;")
  || !webhookWorkerRoute.includes("timingSafeEqual")) {
  errors.push("Webhook delivery engine: worker must have a bounded long-running duration and constant-time cron authorization.");
}



const documentTemplateVersionsMigration = files.find((file) => file.startsWith("20261227000200_document_template_versions"));
if (!documentTemplateVersionsMigration) {
  errors.push("Missing immutable document template history and restore migration (20261227000200).");
} else {
  const source = readFileSync(join(directory, documentTemplateVersionsMigration), "utf8").toLowerCase();
  if (source.split("set search_path = ''").length - 1 !== 2) {
    errors.push(documentTemplateVersionsMigration + ": both SECURITY DEFINER functions must use an empty search_path.");
  }
  for (const [contract, label] of [
    ["create table public.organization_document_template_versions", "organization-scoped immutable template version ledger"],
    ["unique (organization_id, category, version)", "monotonic per-category version uniqueness"],
    ["public.is_org_member(organization_id)", "member-only history reads"],
    ["security definer", "controlled snapshot and restore functions"],
    ["set search_path = ''", "empty SECURITY DEFINER search path"],
    ["create trigger organization_document_templates_snapshot_before_update", "automatic snapshot before template mutation and deletion"],
    ["before update of template_id, template_name, custom_template or delete", "history snapshot before update or deletion"],
    ["revoke all on public.organization_document_template_versions from public, anon, authenticated", "append-only history table grants"],
    ["if tg_op = 'delete' then", "delete trigger returns the archived row"],
    ["old.custom_template is not distinct from new.custom_template", "no-op updates do not create redundant versions"],
    ["public.can_manage_org(p_organization_id)", "manager-only template restore authorization"],
    ["where id = p_version_id", "restore targets an exact immutable version"],
    ["revoke all on function public.restore_organization_document_template_version(uuid, text, uuid) from public, anon", "public and anonymous restore execution revoked"],
    ["grant execute on function public.restore_organization_document_template_version(uuid, text, uuid) to authenticated", "authenticated restore RPC grant"],
  ]) {
    if (!source.includes(contract)) errors.push(documentTemplateVersionsMigration + ": missing document template history contract: " + label + ".");
  }
}

const templateHistoryRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
const documentTemplateVersionTest = readFileSync(join(process.cwd(), "scripts", "db-integration", "document-template-versions.sql"), "utf8");
if (!templateHistoryRunner.includes("document-template-versions.sql")) {
  errors.push("Database test runner: document template version integration test is not executed.");
}
for (const [contract, label] of [
  ["restore_organization_document_template_version", "manager restore RPC coverage"],
  ["A regular member unexpectedly restored", "regular-member restore denial coverage"],
  ["An authenticated owner unexpectedly modified immutable template history", "append-only history coverage"],
  ["document_template_versions", "version ledger coverage"],
  ["Deleting the active template archives", "deletion snapshot coverage"],
]) if (!documentTemplateVersionTest.includes(contract)) errors.push("Document template version database test: missing " + label + ".");


const organizationDocumentTemplatesMigration = files.find((file) => file.startsWith("20261227000000_organization_document_templates"));
if (!organizationDocumentTemplatesMigration) {
  errors.push("Missing shared organization document template foundation migration (20261227000000).");
} else {
  const source = readFileSync(join(directory, organizationDocumentTemplatesMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table if not exists public.organization_document_templates", "shared organization template table"],
    ["unique (organization_id, category)", "one active template per organization and category"],
    ["public.organization_memberships", "organization membership boundary"],
    ["organization_document_templates_read_members", "active-member template reads"],
    ["organization_document_templates_insert_managers", "manager-only template creation"],
    ["organization_document_templates_update_managers", "manager-only template updates"],
    ["enable row level security", "template table RLS"],
    ["custom_template is not null and template_id = 'custom-pdfme'", "custom PDF template identity constraint"],
    ["touch_organization_document_template_updated_at", "automatic template update timestamp"],
  ]) if (!source.includes(contract)) errors.push(organizationDocumentTemplatesMigration + ": missing shared template foundation contract: " + label + ".");
}

const generatedDocumentArchiveMigration = files.find((file) => file.startsWith("20261227000400_generated_document_archive"));
if (!generatedDocumentArchiveMigration) {
  errors.push("Missing private generated PDF archive migration (20261227000400).");
} else {
  const source = readFileSync(join(directory, generatedDocumentArchiveMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["organization-generated-documents", "private generated PDF storage bucket"],
    ["public.organization_generated_documents", "generated PDF metadata ledger"],
    ["organization_memberships", "organization membership isolation"],
    ["generated_by = auth.uid()", "generation actor ownership"],
    ["sha256 ~ '^[0-9a-f]{64}$'", "SHA-256 checksum constraint"],
    ["size_bytes <= 20971520", "bounded PDF archive size"],
    ["revoke update, delete on public.organization_generated_documents from authenticated", "append-only generated PDF metadata"],
    ["create policy organization_generated_documents_read_members", "member-only generated PDF history reads"],
    ["create policy organization_generated_documents_insert_members", "member-only generated PDF archive writes"],
    ['create policy "members can read private generated organization documents"', "private generated PDF object reads"],
    ['create policy "members can archive generated organization documents"', "private generated PDF object writes"],
  ]) if (!source.includes(contract)) errors.push(generatedDocumentArchiveMigration + ": missing generated PDF archive contract: " + label + ".");
}

const generatedDocumentArchiveTest = readFileSync(join(process.cwd(), "scripts", "db-integration", "generated-document-archive.sql"), "utf8").toLowerCase();
const generatedDocumentArchiveRunner = readFileSync(join(process.cwd(), "scripts", "test-database.sh"), "utf8");
if (!generatedDocumentArchiveRunner.includes("generated-document-archive.sql")) {
  errors.push("Database test runner: generated document archive integration test is not executed.");
}
for (const [contract, label] of [
  ["has_table_privilege('authenticated','public.organization_generated_documents','update')", "no direct archive metadata update"],
  ["has_table_privilege('authenticated','public.organization_generated_documents','delete')", "no direct archive metadata deletion"],
  ["an outsider inserted a generated document archive record", "outsider archive write denial"],
  ["a malformed generated pdf digest was accepted", "malformed SHA-256 rejection"],
]) if (!generatedDocumentArchiveTest.includes(contract)) errors.push("Generated PDF archive database test: missing " + label + ".");

const personalVaultMigration = files.find((file) => file.startsWith("20261227130000_personal_document_vault"));
if (!personalVaultMigration) {
  errors.push("Missing isolated personal document vault migration (20261227130000).");
} else {
  const source = readFileSync(join(directory, personalVaultMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.personal_documents", "personal document records"],
    ["owner_user_id uuid not null references auth.users(id)", "direct account ownership"],
    ["create table public.personal_document_versions", "immutable personal file versions"],
    ["create or replace function public.register_personal_document_version", "atomic owner-only version registration"],
    ["checksum_sha256 text not null", "required server-computed file digest"],
    ["create table public.personal_document_events", "private append-only event history"],
    ["owner_user_id = auth.uid()", "owner-only row-level security"],
    ["create policy pactora_personal_objects_insert_owner", "owner-only private object upload"],
    ["create policy pactora_personal_objects_select_registered_owner", "registered-version-only private object reads"],
    ["'pactora-personal-documents','pactora-personal-documents',false", "private personal Storage bucket"],
    ["create trigger personal_documents_audit_change", "audited personal document lifecycle"],
    ["create trigger personal_document_versions_audit_insert", "audited immutable version creation"],
  ]) {
    if (!source.includes(contract)) errors.push(personalVaultMigration + ": missing personal vault security contract: " + label + ".");
  }
  if (/create policy [^;]+ for delete on public\\.personal_document_versions/i.test(source)) {
    errors.push(personalVaultMigration + ": personal document versions must not be client-deletable.");
  }
}

const personalVaultIntegrityMigration = files.find((file) => file.startsWith("20261227130100_harden_personal_document_version_integrity"));
if (!personalVaultIntegrityMigration) {
  errors.push("Missing server-only personal version integrity migration (20261227130100).");
} else {
  const source = readFileSync(join(directory, personalVaultIntegrityMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["revoke insert on public.personal_document_versions from anon, authenticated", "revocation of direct client version inserts"],
    ["security definer", "privileged registration boundary"],
    ["set search_path = pg_catalog, public", "pinned privileged function search path"],
    ["for update", "document-row lock before version allocation"],
    ["o.bucket_id = 'pactora-personal-documents'", "verification of uploaded private object"],
    ["p_checksum_sha256 !~", "strict server digest format validation"],
    ["revoke all on function public.register_personal_document_version", "revocation of public RPC execution"],
    ["to service_role", "service-role-only registration execution"],
  ]) {
    if (!source.includes(contract)) errors.push(personalVaultIntegrityMigration + ": missing version integrity contract: " + label + ".");
  }
}
const personalUploadAction = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "actions.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["supabase.auth.getUser()", "verified account identity"],
  ["hasExpectedDocumentSignature", "actual file signature validation"],
  ["sha256Hex(bytes)", "server-computed SHA-256"],
  ['.from("pactora-personal-documents")', "separate private personal Storage bucket"],
  ['.eq("owner_user_id", auth.user.id)', "owner-bound lifecycle mutation"],
]) {
  if (!personalUploadAction.includes(contract)) errors.push("Personal vault actions: missing " + label + ".");
}
const personalDownloadRoute = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "[documentId]", "versions", "[versionId]", "route.ts"),
  "utf8",
);
for (const [contract, label] of [
  [".eq(\"owner_user_id\", auth.user.id)", "owner-only download lookup"],
  [".createSignedUrl(version.storage_path, 60", "short-lived private download URL"],
]) {
  if (!personalDownloadRoute.includes(contract)) errors.push("Personal vault download route: missing " + label + ".");
}
const personalVaultDatabaseTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "assertions.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["a member of the same organization still cannot see the owner's personal vault", "organization-member isolation scenario"],
  ["a member impersonated another personal vault owner", "owner impersonation rejection"],
  ["a fully unrelated account is also denied", "unrelated-account isolation scenario"],
  ["the second version registration receives the next sequential version number", "atomic version numbering scenario"],
  ["archiving hides the record from active listings but preserves owner access", "archived owner download scenario"],
  ["a personal document version checksum was mutable", "immutable version checksum scenario"],
  ["pactora-personal-documents", "private Storage bucket integration scenario"],
]) {
  if (!personalVaultDatabaseTests.includes(contract)) {
    errors.push("Personal vault database integration suite: missing " + label + ".");
  }
}

const personalExpiryMigration = files.find((file) => file.startsWith("20261227130200_personal_document_expiry_reminders"));
if (!personalExpiryMigration) {
  errors.push("Missing personal document expiry reminder migration (20261227130200).");
} else {
  const source = readFileSync(join(directory, personalExpiryMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.personal_document_reminders", "owner-scoped reminder ledger"],
    ["foreign key (document_id, owner_user_id)", "composite document-owner integrity"],
    ["owner_user_id = auth.uid()", "owner-only reminder reads"],
    ["create or replace function public.process_personal_document_expiry_reminders", "scheduled personal expiry processor"],
    ["auth.jwt() ->> 'role','') <> 'service_role'", "service-role-only reminder processor"],
    ["grant execute on function public.process_personal_document_expiry_reminders(date)", "scheduled processor grant"],
    ["to service_role", "service-role-only processor grant"],
    ["create or replace function public.mark_personal_document_reminder_read", "owner-only reminder acknowledgement"],
    ["on conflict (owner_user_id, document_id, expires_on, checkpoint)", "idempotent expiry checkpoint"],
    ["superseded_at = null", "reactivation after expiry restoration"],
    ["when days_until_expiry between 28 and 30 then 'expires_30d'", "30-day pre-expiry checkpoint"],
    ["when days_until_expiry between -31 and -30 then 'overdue_30d'", "30-day overdue checkpoint"],
    ["d.expires_on is distinct from r.expires_on", "stale expiry reminder supersession"],
  ]) {
    if (!source.includes(contract)) errors.push(personalExpiryMigration + ": missing personal reminder contract: " + label + ".");
  }
}

const personalReminderCron = readFileSync(
  join(process.cwd(), "src", "app", "api", "cron", "contract-reminders", "route.ts"),
  "utf8",
);
if (!personalReminderCron.includes('"process_personal_document_expiry_reminders"')) {
  errors.push("Daily reminder scheduler: missing personal document expiry processor invocation.");
}
const personalReminderPage = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "reminders", "page.tsx"),
  "utf8",
);
for (const [contract, label] of [
  ["personal_document_reminders", "private personal reminder history"],
  ["markPersonalDocumentReminderReadAction", "owner acknowledgement action"],
  ["superseded_at", "hidden superseded reminders"],
]) {
  if (!personalReminderPage.includes(contract)) errors.push("Personal reminder UI: missing " + label + ".");
}
for (const [contract, label] of [
  ["process_personal_document_expiry_reminders(current_date)", "personal expiry scheduler integration scenario"],
  ["mark_personal_document_reminder_read", "owner reminder acknowledgement scenario"],
  ["checkpoint = 'expires_7d' and superseded_at is null", "idempotent active expiry reminder scenario"],
  ["checkpoint = 'expires_30d' and superseded_at is not null", "expiry-change supersession scenario"],
  ["checkpoint = 'expires_30d' and superseded_at is null", "reminder reactivation scenario"],
]) {
  if (!personalVaultDatabaseTests.includes(contract)) {
    errors.push("Personal vault database integration suite: missing " + label + ".");
  }
}
const personalVaultTests = readFileSync(
  join(process.cwd(), "src", "lib", "personal-document.test.ts"),
  "utf8",
);
for (const contract of ["rejects path traversal", "accepts only the declared personal categories", "validates bounded titles"]) {
  if (!personalVaultTests.includes(contract)) errors.push("Personal vault unit tests: missing " + contract + ".");
}



const personalSharingMigration = files.find((file) => file.startsWith("20261227130400_personal_document_secure_sharing"));
if (!personalSharingMigration) {
  errors.push("Missing revocable personal document sharing migration (20261227130400).");
} else {
  const source = readFileSync(join(directory, personalSharingMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["create table public.personal_document_shares", "private share capability ledger"],
    ["token_hash text not null unique", "unique token digest only"],
    ["foreign key (document_id, version_id, owner_user_id)", "share bound to an exact owner document version"],
    ["expires_at <= created_at + interval '30 days'", "bounded share expiry"],
    ["max_access_count integer not null default 20", "bounded access count"],
    ["revoke all on public.personal_document_shares from anon, authenticated", "no direct client share ledger access"],
    ["grant select, insert, update on public.personal_document_shares to service_role", "server-only share ledger management"],
    ["create table public.personal_document_share_events", "append-only share audit ledger"],
    ["grant select, insert on public.personal_document_share_events to service_role", "server-only share audit writes"],
    ["owners can read their personal document share events", "owner-only share audit visibility"],
    ["personal_document_share_events_immutable", "immutable share audit history"],
    ["create or replace function public.resolve_personal_document_share", "server-only share resolver"],
    ["create or replace function public.inspect_personal_document_share", "non-consuming public share metadata lookup"],
    ["grant execute on function public.inspect_personal_document_share(text) to service_role", "service-role-only share metadata lookup"],
    ["for update", "atomic access-cap enforcement"],
    ["share_row.access_count >= share_row.max_access_count", "access limit enforcement"],
    ["share_row.revoked_at is not null", "immediate revocation enforcement"],
    ["grant execute on function public.resolve_personal_document_share(text, boolean) to service_role", "service-role-only public resolution"],
  ]) {
    if (!source.includes(contract)) errors.push(personalSharingMigration + ": missing secure sharing contract: " + label + ".");
  }
}
const personalShareRoute = readFileSync(
  join(process.cwd(), "src", "app", "api", "personal-share", "[token]", "route.ts"),
  "utf8",
).replace(/\s+/g, " ");
for (const [contract, label] of [
  ["createHash(\"sha256\")", "hash-only bearer token lookup"],
  ["resolve_personal_document_share", "privileged share resolution"],
  ['rpc("resolve_personal_document_share"', "privileged server-side token resolution"],
  ['share.permission !== "download"', "download permission enforcement"],
  ['"Cache-Control": "private, no-store', "no-store shared file response"],
  ['"Referrer-Policy": "no-referrer"', "referrer leakage prevention"],
]) {
  if (!personalShareRoute.includes(contract)) errors.push("Personal share route: missing " + label + ".");
}
const personalShareActions = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "share-actions.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["randomBytes(32)", "cryptographically random bearer token"],
  ['.eq("owner_user_id", auth.user.id)', "owner-verified document and version"],
  ['.eq("document_id", documentId.data)', "document-scoped revocation"],
  ["revoked_at: new Date().toISOString()", "immediate share revocation"],
]) {
  if (!personalShareActions.includes(contract)) errors.push("Personal share actions: missing " + label + ".");
}


const personalDeletionMigration = files.find((file) => file.startsWith("20261227130500_personal_document_retention_and_deletion"));
if (!personalDeletionMigration) {
  errors.push("Missing personal document retention and permanent deletion migration (20261227130500).");
} else {
  const source = readFileSync(join(directory, personalDeletionMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["'deletion_pending','deleted'", "explicit pending and deleted lifecycle states"],
    ["create or replace function public.prepare_personal_document_deletion", "transactional deletion preparation"],
    ["create or replace function public.complete_personal_document_deletion", "storage-verified deletion finalization"],
    ["grant execute on function public.prepare_personal_document_deletion(uuid,uuid) to service_role", "service-role-only preparation"],
    ["grant execute on function public.complete_personal_document_deletion(uuid,uuid) to service_role", "service-role-only finalization"],
    ["set revoked_at = now()", "share revocation before file removal"],
    ["set superseded_at = coalesce(superseded_at,now())", "expiry reminder supersession"],
    ["from storage.objects", "storage object absence verification"],
    ["document.deletion_started", "deletion-start audit event"],
    ["document.deleted", "deletion-completion audit event"],
    ["old.status = 'deleted'", "immutable deleted tombstone"],
    ["only the service role can prepare a personal document deletion", "service-role-only lifecycle transitions"],
    ["from storage.objects o", "orphan-inclusive private object enumeration"],
  ]) {
    if (!source.includes(contract)) errors.push(personalDeletionMigration + ": missing deletion lifecycle contract: " + label + ".");
  }
}
const personalActionsForDeletion = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "actions.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["supabase.auth.getUser()", "verified user identity"],
  ['rpc("prepare_personal_document_deletion"', "transactional deletion preparation"],
  ["bucket.remove(batch)", "private Storage removal"],
  ['rpc("complete_personal_document_deletion"', "verified finalization"],
  ["pathsResult.data.slice(offset, offset + 100)", "bounded idempotent Storage batches"],
]) {
  if (!personalActionsForDeletion.includes(contract)) errors.push("Personal document deletion action: missing " + label + ".");
}
const personalDeleteUi = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "[documentId]", "delete-button.tsx"),
  "utf8",
);
for (const contract of ["window.confirm", "disabled={pending}", "deletePersonalDocumentPermanentlyAction"]) {
  if (!personalDeleteUi.includes(contract)) errors.push("Personal document deletion UI: missing " + contract + ".");
}
const personalDeletionTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "assertions.sql"),
  "utf8",
).toLowerCase();
for (const [contract, label] of [
  ["personal document deletion is not exposed to authenticated clients", "service-role-only deletion RPC grants"],
  ["deletion preparation revokes every active share", "share revocation before deletion"],
  ["deletion cannot finalize while storage objects remain", "fail-closed storage verification"],
  ["deletion retains immutable version fingerprints", "retained integrity evidence"],
  ["a deleted personal document cannot be restored", "terminal deleted state"],
]) {
  if (!personalDeletionTests.includes(contract)) errors.push("Personal vault deletion integration suite: missing " + label + ".");
}


const integrityMigration = files.find((file) => file.startsWith("20261227130600_personal_document_integrity_checks"));
if (!integrityMigration) {
  errors.push("Missing personal document integrity verification migration (20261227130600).");
} else {
  const source = readFileSync(join(directory, integrityMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["create table public.personal_document_integrity_checks", "append-only integrity ledger"],
    ["enable row level security", "RLS enabled for integrity ledger"],
    ["create policy personal_document_integrity_select_owner", "owner-only integrity history reads"],
    ["grant insert on public.personal_document_integrity_checks to service_role", "trusted server-only integrity writes"],
    ["grant select on public.personal_document_integrity_checks to authenticated", "owner-visible integrity history"],
    ["checksum_mismatch", "checksum mismatch result"],
    ["size_mismatch", "size mismatch result"],
    ["storage_error", "storage read error result"],
    ["personal_document_integrity_result_shape", "consistent integrity result constraints"],
    ["create or replace function public.guard_personal_document_integrity_check_insert", "trusted integrity write guard"],
    ["pg_advisory_xact_lock(hashtextextended(new.version_id::text, 0))", "concurrent per-version verification lock"],
    ["interval '30 seconds'", "per-version integrity verification cooldown"],
    ["revoke all on function public.guard_personal_document_integrity_check_insert() from public, anon, authenticated, service_role", "non-callable integrity trigger function"],
  ]) {
    if (!source.includes(contract)) errors.push(integrityMigration + ": missing integrity verification contract: " + label + ".");
  }
  if (/grant\\s+(?:all|update|delete)\\s+on\\s+public\\.personal_document_integrity_checks\\s+to\\s+(?:authenticated|service_role)/i.test(source)) {
    errors.push(integrityMigration + ": integrity history must not be mutable.");
  }
}
const integrityAction = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "actions.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["verifyPersonalDocumentVersionAction", "owner-authenticated integrity action"],
  ['.download(version.storage_path)', "private Storage read"],
  ["sha256Hex(bytes)", "server-side SHA-256 recomputation"],
  ['from("personal_document_integrity_checks").insert', "append-only result registration"],
  ['segments[0] !== auth.user.id', "owner-bound storage path validation"],
]) {
  if (!integrityAction.includes(contract)) errors.push("Personal document integrity action: missing " + label + ".");
}
const integrityUi = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "[documentId]", "integrity-button.tsx"),
  "utf8",
);
for (const contract of ["Vérifier l’intégrité", "verifyPersonalDocumentVersionAction", "role=\"alert\""]) {
  if (!integrityUi.includes(contract)) errors.push("Personal document integrity UI: missing " + contract + ".");
}
const integrityTests = readFileSync(
  join(process.cwd(), "scripts", "db-integration", "assertions.sql"),
  "utf8",
).toLowerCase();
for (const contract of [
  "personal document integrity ledger is owner-readable only",
  "personal document integrity history is immutable to authenticated users",
  "personal document integrity writes are restricted to trusted server code",
  "repeated integrity checks are throttled per version",
]) {
  if (!integrityTests.includes(contract)) errors.push("Personal document integrity integration suite: missing " + contract + ".");
}

const recycleBinMigration = files.find((file) => file.startsWith("20261227130700_personal_document_recycle_bin"));
if (!recycleBinMigration) {
  errors.push("Missing personal document recycle-bin migration (20261227130700).");
} else {
  const source = readFileSync(join(directory, recycleBinMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["interval '30 days'", "fixed 30-day recovery window"],
    ["create or replace function public.trash_personal_document", "privileged trash transition"],
    ["create or replace function public.restore_personal_document_from_trash", "privileged restore transition"],
    ["create or replace function public.prepare_personal_document_deletion", "expiry-gated permanent purge"],
    ["now() >= document_row.purge_after", "server-side recovery deadline enforcement"],
    ["document.trashed", "append-only trash audit event"],
    ["document.restored_from_trash", "append-only restore audit event"],
    ["set revoked_at=now()", "immediate share revocation"],
    ["grant execute on function public.trash_personal_document(uuid,uuid) to service_role", "service-role-only trash RPC"],
    ["grant execute on function public.restore_personal_document_from_trash(uuid,uuid) to service_role", "service-role-only restore RPC"],
  ]) {
    if (!source.includes(contract)) errors.push(recycleBinMigration + ": missing recycle-bin contract: " + label + ".");
  }
}
const recycleActions = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "actions.ts"), "utf8");
for (const [contract, label] of [
  ['rpc("trash_personal_document"', "authenticated trash orchestration"],
  ['rpc("restore_personal_document_from_trash"', "authenticated restore orchestration"],
  ['rpc("prepare_personal_document_deletion"', "expiry-gated purge orchestration"],
]) {
  if (!recycleActions.includes(contract)) errors.push("Personal recycle-bin actions: missing " + label + ".");
}
const recycleDownloadRoute = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "[documentId]", "versions", "[versionId]", "route.ts"),
  "utf8",
);
for (const contract of ['["active", "archived"].includes(document.status)', 'document.status']) {
  if (!recycleDownloadRoute.includes(contract)) errors.push("Personal version download: missing trashed-document access denial.");
}

const recycleCron = readFileSync(join(process.cwd(), "src", "app", "api", "cron", "personal-document-purge", "route.ts"), "utf8");
for (const contract of [
  'request.headers.get("authorization")',
  'process.env.CRON_SECRET',
  'prepare_personal_document_deletion',
  'complete_personal_document_deletion',
  '.in("status", ["trashed", "deletion_pending"])',
  '.lte("purge_after", new Date().toISOString())',
  '.limit(10)',
  'maxDuration = 60',
]) {
  if (!recycleCron.includes(contract)) errors.push("Personal recycle-bin cron: missing " + contract + ".");
}
const personalPurgeVercelConfig = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
const personalPurgeSchedule = personalPurgeVercelConfig.schedules?.["personal-document-purge"];
if (personalPurgeSchedule?.path !== "/api/cron/personal-document-purge" || personalPurgeSchedule?.schedule !== "43 3 * * *") {
  errors.push("Vercel schedule: missing daily personal document purge schedule.");
}

const recycleTests = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8").toLowerCase();
for (const contract of [
  "personal document trash is a service-role transition",
  "a personal document is recoverable for 30 days",
  "permanent purge is rejected before the recovery deadline",
  "a trashed document restores to its previous active or archived state",
  "expired personal documents can be purged through the existing idempotent storage cleanup",
]) {
  if (!recycleTests.includes(contract)) errors.push("Personal recycle-bin integration suite: missing " + contract + ".");
}


const personalExportPrivilegeMigration = files.find((file) => file.startsWith("20261227130300_personal_vault_export_service_access"));
if (!personalExportPrivilegeMigration) {
  errors.push("Missing service-role read grants for the personal vault export endpoint.");
} else {
  const source = readFileSync(join(directory, personalExportPrivilegeMigration), "utf8").toLowerCase();
  for (const table of ["personal_documents", "personal_document_versions", "personal_document_events", "personal_document_reminders"]) {
    if (!source.includes(`grant select on public.${table} to service_role`)) {
      errors.push(personalExportPrivilegeMigration + ": missing service-role SELECT grant for " + table + ".");
    }
  }
}

const personalExportRoute = readFileSync(
  join(process.cwd(), "src", "app", "api", "personal", "export", "route.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["session.auth.getUser()", "verified authenticated export owner"],
  ['.eq("owner_user_id", ownerId)', "owner-filtered personal data export"],
  ['.from(BUCKET).download(version.storage_path)', "private Storage source retrieval"],
  ["sha256ArchiveEntry(bytes)", "per-version SHA-256 verification"],
  ["MAX_EXPORT_BYTES", "bounded export size"],
  ['"Cache-Control": "private, no-store', "non-cacheable private archive response"],
  ["manifest.sha256", "independent manifest integrity sidecar"],
]) {
  if (!personalExportRoute.includes(contract)) errors.push("Personal vault export route: missing " + label + ".");
}
const personalArchiveBuilder = readFileSync(
  join(process.cwd(), "src", "lib", "personal-vault-archive.ts"),
  "utf8",
);
for (const [contract, label] of [
  ["MAX_UNCOMPRESSED_BYTES", "archive size limit"],
  ["Unsafe archive entry path", "ZIP path traversal protection"],
  ["Duplicate archive entry path", "duplicate archive entry rejection"],
  ["deflateRawSync", "built-in ZIP compression"],
]) {
  if (!personalArchiveBuilder.includes(contract)) errors.push("Personal vault archive builder: missing " + label + ".");
}



// Purchase-order supplier portal, response review, receipt quality, three-way match and claims.
const purchaseOrderSupplierPortalFile = files.find((file) => file.startsWith("20261227140000_purchase_order_supplier_portal"));
if (!purchaseOrderSupplierPortalFile) {
  errors.push("Missing supplier portal capability migration (20261227140000).");
} else {
  const source = readFileSync(join(directory, purchaseOrderSupplierPortalFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.purchase_order_supplier_portal_tokens", "private supplier capability ledger"],
    ["create table public.purchase_order_supplier_responses", "append-only supplier response history"],
    ["extensions.gen_random_bytes(32)", "cryptographically random bearer token generation"],
    ["public.digest(raw_token,'sha256')", "one-way token digest storage"],
    ["now_at + make_interval(days=>target_valid_days)", "bounded token expiry"],
    ["max_accesses integer not null default 100", "bounded portal consultation count"],
    ["set revoked_at=now_at", "automatic previous-link revocation"],
    ["create or replace function public.resolve_purchase_order_supplier_portal", "service-role-only token resolution"],
    ["already_responded", "one-time supplier response completion state"],
    ["target_decision='change_requested' and target_proposed_delivery_date is null", "database-enforced proposed delivery date"],
    ["create or replace function public.respond_to_purchase_order_supplier_portal", "service-role-only supplier response"],
    ["supplier_response_one_per_token", "one response per bearer capability"],
    ["create or replace function public.list_purchase_order_supplier_responses", "manager-only supplier response history"],
    ["create trigger purchase_order_supplier_responses_immutable", "immutable supplier response ledger"],
    ["grant execute on function public.resolve_purchase_order_supplier_portal(text) to service_role", "service-role-only public token resolution"],
    ["grant execute on function public.respond_to_purchase_order_supplier_portal(text,text,text,date) to service_role", "service-role-only public response submission"],
  ]) {
    if (!source.includes(contract)) errors.push(`${purchaseOrderSupplierPortalFile}: missing supplier portal security contract: ${label}.`);
  }
  if (source.includes("grant select on public.purchase_order_supplier_portal_tokens")) errors.push(`${purchaseOrderSupplierPortalFile}: portal token ledger must not be directly readable.`);
}
const purchaseOrderSupplierPortalActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-portal-actions.ts"), "utf8");
const purchaseOrderSupplierPublicActions = readFileSync(join(process.cwd(), "src", "app", "supplier", "actions.ts"), "utf8");
const purchaseOrderSupplierPublicPage = readFileSync(join(process.cwd(), "src", "app", "supplier", "[token]", "page.tsx"), "utf8");
for (const [source, contract, label] of [
  [purchaseOrderSupplierPortalActions, 'rpc("create_purchase_order_supplier_portal_link"', "authenticated link creation RPC"],
  [purchaseOrderSupplierPortalActions, 'rpc("revoke_purchase_order_supplier_portal_links"', "authenticated link revocation RPC"],
  [purchaseOrderSupplierPublicActions, 'createHash("sha256")', "server-side public token hashing"],
  [purchaseOrderSupplierPublicActions, 'rpc("respond_to_purchase_order_supplier_portal"', "server-side supplier response RPC"],
  [purchaseOrderSupplierPublicPage, 'rpc("resolve_purchase_order_supplier_portal"', "server-side token resolution"],
  [purchaseOrderSupplierPublicPage, 'robots:{index:false', "non-indexable supplier portal"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier portal: missing ${label}.`);
}
const purchaseOrderSupplierPortalAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [contract, label] of [
  ["supplier_portal_token_one", "one-way stored supplier token digest"],
  ["supplier_portal_hash_one", "old capability revocation after link replacement"],
  ["resolve_purchase_order_supplier_portal", "service-role-only public token resolution test"],
  ["A second supplier response on the same capability was accepted", "single-response capability test"],
  ["list_purchase_order_supplier_responses", "manager response history test"],
  ["Supplier response history was mutable", "append-only supplier response update test"],
  ["Supplier response history was deletable", "append-only supplier response delete test"],
]) {
  if (!purchaseOrderSupplierPortalAssertions.includes(contract)) errors.push(`Supplier portal integration tests: missing ${label}.`);
}
const purchaseOrderSupplierResponseReviewFile = files.find((file) => file.startsWith("20261227140100_purchase_order_supplier_response_reviews"));
if (!purchaseOrderSupplierResponseReviewFile) {
  errors.push("Missing supplier response review lifecycle migration (20261227140100).");
} else {
  const source = readFileSync(join(directory, purchaseOrderSupplierResponseReviewFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.purchase_order_supplier_response_reviews", "separate internal review ledger"],
    ["review_status in ('acknowledged','follow_up_required','closed')", "bounded review decision vocabulary"],
    ["create or replace function public.review_purchase_order_supplier_response", "manager-authorized review RPC"],
    ["public.can_manage_org(target_organization_id)", "organization manager authorization"],
    ["create trigger purchase_order_supplier_response_reviews_immutable", "append-only internal review history"],
    ["procurement.supplier_response_reviewed", "audited review event"],
    ["create or replace function public.list_purchase_order_supplier_responses", "manager history enriched with latest review"],
    ["grant execute on function public.review_purchase_order_supplier_response(uuid,uuid,uuid,text,text) to authenticated", "authenticated manager review entrypoint"],
  ]) {
    if (!source.includes(contract)) errors.push(`${purchaseOrderSupplierResponseReviewFile}: missing response review contract: ${label}.`);
  }
}
const purchaseOrderSupplierReviewActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-portal-actions.ts"), "utf8");
const purchaseOrderSupplierReviewComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-response-review.tsx"), "utf8");
const procurementSupplierOperationsPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
for (const [source, contract, label] of [
  [purchaseOrderSupplierReviewActions, 'rpc("review_purchase_order_supplier_response"', "server-side supplier response review RPC"],
  [purchaseOrderSupplierReviewComponent, "reviewSupplierResponseAction", "internal review interface action"],
  [procurementSupplierOperationsPage, "SupplierResponseReview", "review controls in the procurement register"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier response review: missing ${label}.`);
}
const purchaseOrderSupplierReviewAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [contract, label] of [
  ["Supplier response review is a separate append-only internal decision trail", "internal review workflow test"],
  ["Follow-up review without a meaningful note was accepted", "follow-up note validation test"],
  ["Supplier response review history was mutable", "review update immutability test"],
  ["Supplier response review history was deletable", "review delete immutability test"],
  ["procurement.supplier_response_reviewed", "review audit assertion"],
]) {
  if (!purchaseOrderSupplierReviewAssertions.includes(contract)) errors.push(`Supplier response review integration tests: missing ${label}.`);
}

const procurementReceiptQualityActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");

const procurementReceiptQualityFile = files.find((file) => file.startsWith("20261227140200_procurement_receipt_quality_inspections"));
if (!procurementReceiptQualityFile) {
  errors.push("Missing immutable goods receipt quality inspection migration (20261227140200).");
} else {
  const source = readFileSync(join(directory, procurementReceiptQualityFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.goods_receipt_inspections", "append-only receipt inspection ledger"],
    ["disposition in ('accepted','rejected')", "bounded acceptance and rejection decisions"],
    ["public.can_manage_org(target_organization_id)", "manager-only inspection authorization"],
    ["already_inspected + target_quantity > line_row.quantity", "inspection quantity cap against delivered amount"],
    ["target_disposition='rejected' and char_length(coalesce(clean_reason,''))<5", "mandatory rejection reason"],
    ["create trigger goods_receipt_inspections_immutable", "immutable inspection history"],
    ["procurement.receipt_inspected", "inspection audit event"],
    ["create or replace function public.record_goods_receipt_inspection", "transactional inspection RPC"],
  ]) {
    if (!source.includes(contract)) errors.push(`${procurementReceiptQualityFile}: missing receipt quality contract: ${label}.`);
  }
}
const procurementReceiptQualityComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "receipt-quality-review.tsx"), "utf8");
const procurementReceiptQualityPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
if (!procurementReceiptQualityActions.includes('rpc("record_goods_receipt_inspection"')) errors.push("Receipt quality action: inspection RPC is missing.");
if (!procurementReceiptQualityComponent.includes("recordGoodsReceiptInspectionAction")) errors.push("Receipt quality component: inspection action is missing.");
if (!procurementReceiptQualityPage.includes("ReceiptQualityReview")) errors.push("Procurement page: receipt quality review is not rendered.");
const procurementReceiptQualityAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const contract of [
  "A rejected inspection without a reason was accepted",
  "Inspection accepted more than the uninspected delivered quantity",
  "Goods receipt inspection history was mutable",
  "Goods receipt inspection history was deletable",
  "procurement.receipt_inspected",
]) {
  if (!procurementReceiptQualityAssertions.includes(contract)) errors.push(`Receipt quality integration tests: missing ${contract}.`);
}


const procurementThreeWayMatchFile = files.find((file) => file.startsWith("20261227140300_procurement_three_way_invoice_match"));
if (!procurementThreeWayMatchFile) {
  errors.push("Missing immutable procurement three-way invoice match migration (20261227140300).");
} else {
  const source = readFileSync(join(directory, procurementThreeWayMatchFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.purchase_order_expense_line_matches", "append-only invoice-line matching ledger"],
    ["public.is_org_member(organization_id)", "organization-scoped match visibility"],
    ["public.can_manage_org(target_organization_id)", "manager-only reconciliation authorization"],
    ["i.disposition='accepted'", "accepted-goods-only invoice reconciliation"],
    ["exp_line.unit_price_minor<>po_line.unit_price_minor", "approved unit price verification"],
    ["exp_line.tax_rate<>po_line.tax_rate", "approved tax rate verification"],
    ["every supplier bill line must be reconciled exactly once", "complete line mapping"],
    ["create trigger purchase_order_expense_matches_immutable", "immutable reconciliation history"],
    ["procurement.supplier_bill_reconciled", "reconciliation audit event"],
    ["revoke execute on function public.link_purchase_order_expense", "legacy amount-only matching disabled"],
    ["create trigger expenses_reconciled_supplier_bill_guard", "reconciled invoice cannot be detached or voided"],
    ["create trigger expense_lines_reconciled_supplier_bill_guard", "reconciled invoice line evidence is frozen"],
  ]) {
    if (!source.includes(contract)) errors.push(`${procurementThreeWayMatchFile}: missing three-way match contract: ${label}.`);
  }
}
const procurementThreeWayActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");
const procurementThreeWayComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "purchase-order-invoice-reconciliation.tsx"), "utf8");
const procurementThreeWayPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
if (!procurementThreeWayActions.includes('rpc("reconcile_purchase_order_expense"')) errors.push("Three-way invoice matching action: reconciliation RPC is missing.");
if (!procurementThreeWayComponent.includes("purchase_order_line_id")) errors.push("Three-way invoice matching UI: line mapping is missing.");
if (!procurementThreeWayPage.includes("acceptedByOrderLine")) errors.push("Three-way invoice matching page: accepted quantities are not supplied.");
const procurementThreeWayAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const contract of [
  "Invoice exceeding accepted goods was reconciled",
  "Invoice with a unit-price deviation was reconciled",
  "Three-way match history was mutable",
  "Three-way match history was deletable",
  "A reconciled supplier bill was voided",
  "A reconciled supplier bill line was mutable",
  "A reconciled supplier bill line was deletable",
  "procurement.supplier_bill_reconciled",
]) {
  if (!procurementThreeWayAssertions.includes(contract)) errors.push(`Three-way invoice match integration tests: missing ${contract}.`);
}

const procurementSupplierClaimsFile = files.find((file) => file.startsWith("20261227140400_procurement_supplier_claims_and_disputes"));
if (!procurementSupplierClaimsFile) {
  errors.push("Missing supplier claims and dispute lifecycle migration (20261227140400).");
} else {
  const source = readFileSync(join(directory, procurementSupplierClaimsFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.purchase_order_supplier_claims", "tenant-scoped supplier claim register"],
    ["create table public.purchase_order_supplier_claim_events", "append-only dispute event history"],
    ["create table public.purchase_order_supplier_claim_portal_tokens", "revocable supplier response capabilities"],
    ["create table public.purchase_order_supplier_claim_responses", "immutable supplier response evidence"],
    ["public.can_manage_org(target_organization_id)", "manager-only claim creation and resolution"],
    ["public.is_org_member(organization_id)", "organization-scoped claim visibility"],
    ["inspection_row.disposition<>'rejected'", "quality claims require rejected inspection evidence"],
    ["create trigger supplier_claim_events_immutable", "immutable claim event history"],
    ["create trigger supplier_claim_responses_immutable", "immutable supplier responses"],
    ["public.resolve_purchase_order_supplier_claim_portal", "supplier portal payload resolver"],
    ["public.respond_to_purchase_order_supplier_claim", "single-response supplier portal RPC"],
    ["public.review_purchase_order_supplier_claim", "internal resolution lifecycle"],
    ["procurement.supplier_claim_opened", "claim opening audit event"],
    ["procurement.supplier_claim_response_received", "supplier response audit event"],
    ["procurement.supplier_claim_reviewed", "internal resolution audit event"],
    ["supplier_credit_note_reference is not null and supplier_credit_amount_minor is not null", "credit note evidence is recorded for financial follow-up"],
  ]) {
    if (!source.includes(contract)) errors.push(`${procurementSupplierClaimsFile}: missing supplier claim contract: ${label}.`);
  }
}
const procurementSupplierClaimActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");
const procurementSupplierClaimComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-claim-center.tsx"), "utf8");
const procurementSupplierClaimPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
const procurementSupplierClaimPortalPage = readFileSync(join(process.cwd(), "src", "app", "supplier", "claim", "[token]", "page.tsx"), "utf8");
const procurementSupplierClaimPortalAction = readFileSync(join(process.cwd(), "src", "app", "supplier", "claim-actions.ts"), "utf8");
if (!procurementSupplierClaimActions.includes('rpc("open_purchase_order_supplier_claim"')) errors.push("Supplier claim action: opening RPC is missing.");
if (!procurementSupplierClaimActions.includes('rpc("review_purchase_order_supplier_claim"')) errors.push("Supplier claim action: review RPC is missing.");
if (!procurementSupplierClaimComponent.includes("createSupplierClaimPortalLinkAction")) errors.push("Supplier claim UI: supplier response link workflow is missing.");
if (!procurementSupplierClaimPage.includes("SupplierClaimCenter")) errors.push("Procurement page: supplier claim center is not rendered.");
if (!procurementSupplierClaimPortalPage.includes("resolve_purchase_order_supplier_claim_portal")) errors.push("Supplier claim portal: secure resolver is missing.");
if (!procurementSupplierClaimPortalAction.includes("respond_to_purchase_order_supplier_claim")) errors.push("Supplier claim portal: response submission is missing.");
const procurementSupplierClaimAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const contract of [
  "Supplier claim without rejected inspection was accepted",
  "Supplier claim exceeded rejected inspection quantity",
  "Supplier claim exceeded unreceived order balance",
  "Supplier claim portal exposed an internal note",
  "A renewed claim link was blocked by an earlier supplier response",
  "A second supplier claim response on the same link was accepted",
  "Supplier claim response history was mutable",
  "Supplier claim response history was deletable",
  "Supplier claim event history was mutable",
  "Supplier claim event history was deletable",
  "supplier_credit_note_received",
  "procurement.supplier_claim_response_received",
]) {
  if (!procurementSupplierClaimAssertions.includes(contract)) errors.push(`Supplier claim integration tests: missing ${contract}.`);
}





// Supplier credit ledger, net budget reporting and cash refund receipts.
const supplierCreditLedgerFile = files.find((file) => file.startsWith("20261227150000_supplier_credit_note_ledger"));
if (!supplierCreditLedgerFile) {
  errors.push("Missing supplier credit note ledger and payable allocation migration (20261227150000).");
} else {
  const source = readFileSync(join(directory, supplierCreditLedgerFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.supplier_credit_notes", "append-only supplier credit note register"],
    ["create table public.supplier_credit_note_allocations", "append-only supplier credit allocation ledger"],
    ["constraint supplier_credit_note_source_claim_unique unique(source_claim_id)", "one credit note per resolved claim"],
    ["public.can_manage_org(target_organization_id)", "manager-only credit note and allocation RPCs"],
    ["public.is_org_member(organization_id)", "tenant-scoped credit note visibility"],
    ["create trigger supplier_credit_notes_immutable", "immutable credit note evidence"],
    ["create trigger supplier_credit_allocations_immutable", "immutable credit allocations"],
    ["create or replace function public.record_supplier_credit_note", "supplier credit note recording RPC"],
    ["create or replace function public.apply_supplier_credit_note", "supplier credit application RPC"],
    ["finance.supplier_credit_note_recorded", "credit note audit event"],
    ["finance.supplier_credit_applied", "credit allocation audit event"],
    ["credit note and approved supplier expense must share supplier and currency", "supplier and currency matching"],
    ["credit allocation exceeds the available supplier credit note balance", "credit note over-allocation guard"],
    ["credit allocation exceeds the outstanding supplier payable", "invoice outstanding balance guard"],
    ["cash and supplier credits to equal the expense total", "net payable status reconciliation"],
    ["expense_payments_supplier_credit_balance_guard", "cash payment over-settlement trigger"],
    ["supplier_credit_note_created", "claim resolution posts a supplier credit note"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierCreditLedgerFile}: missing supplier credit contract: ${label}.`);
  }
}
const supplierCreditAllocationActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expense-actions.ts"), "utf8");
const supplierCreditAllocationComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-credit-allocation.tsx"), "utf8");
const supplierCreditAllocationDetail = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expenses", "[expenseId]", "page.tsx"), "utf8");
const supplierCreditAllocationRegister = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expenses", "page.tsx"), "utf8");
const supplierCreditLedgerAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [source, contract, label] of [
  [supplierCreditAllocationActions, 'rpc("apply_supplier_credit_note"', "server-side supplier credit allocation RPC"],
  [supplierCreditAllocationComponent, "applySupplierCreditNoteAction", "supplier credit allocation interface"],
  [supplierCreditAllocationDetail, "SupplierCreditAllocation", "supplier credit allocation on expense details"],
  [supplierCreditAllocationRegister, "supplier_credit_note_allocations", "net payable register query"],
  [supplierCreditLedgerAssertions, "Supplier credit over-allocation was accepted", "credit over-allocation rejection test"],
  [supplierCreditLedgerAssertions, "Supplier credit note was mutable", "credit note immutability test"],
  [supplierCreditLedgerAssertions, "Supplier credit allocation was deletable", "allocation immutability test"],
  [supplierCreditLedgerAssertions, "finance.supplier_credit_applied", "credit allocation audit assertion"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier credit ledger: missing ${label}.`);
}


const supplierCreditBudgetReportFile = files.find((file) => file.startsWith("20261227150100_supplier_credit_budget_reporting"));
if (!supplierCreditBudgetReportFile) {
  errors.push("Missing net supplier credit budget reporting migration (20261227150100).");
} else {
  const source = readFileSync(join(directory, supplierCreditBudgetReportFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace view public.expense_budget_performance", "budget performance view extension"],
    ["coalesce(credits.total_minor, 0)::bigint as credited_minor", "separate supplier credit measure"],
    ["l.amount_minor-coalesce(ec.total_minor,0)-coalesce(pc.total_minor,0)+coalesce(credits.total_minor,0)", "net budget availability calculation"],
    ["public.supplier_credit_note_allocations", "source supplier credit allocations"],
    ["with (security_invoker = true)", "caller-scoped view security"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierCreditBudgetReportFile}: missing budget credit contract: ${label}.`);
  }
}
const supplierCreditBudgetReportPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "budgets", "page.tsx"), "utf8");
if (!supplierCreditBudgetReportPage.includes("credited_minor")) errors.push("Budget page: supplier credit amounts are not displayed.");
if (!supplierCreditLedgerAssertions.includes("min(credited_minor)=4500")) errors.push("Supplier credit integration tests: net budget performance assertion is missing.");

const supplierRefundReceiptFile = files.find((file) => file.startsWith("20261227150200_supplier_refund_receipts"));
if (!supplierRefundReceiptFile) {
  errors.push("Missing supplier refund receipt and treasury integration migration (20261227150200).");
} else {
  const source = readFileSync(join(directory, supplierRefundReceiptFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.supplier_refunds", "append-only supplier refund receipt ledger"],
    ["public.can_manage_org(target_organization_id)", "manager-only supplier refund recording"],
    ["public.is_org_member(organization_id)", "tenant-scoped supplier refund visibility"],
    ["create trigger supplier_refunds_immutable", "immutable supplier refund evidence"],
    ["create trigger supplier_refunds_claim_guard", "claim, supplier and amount evidence guard"],
    ["create trigger supplier_refunds_guard_cash_account", "cash account validation"],
    ["create or replace function public.record_supplier_refund", "supplier refund recording RPC"],
    ["finance.supplier_refund_received", "supplier refund audit event"],
    ["create or replace view public.cash_account_balances", "supplier refund treasury balance integration"],
    ["create or replace view public.cash_account_movements", "supplier refund treasury activity integration"],
    ["left join public.cash_movement_attributions ma", "historical cash attribution preservation"],
    ["public.cash_account_available_balance", "supplier refund availability integration"],
    ["refund receipts exceed the approved claim amount", "partial refund total cap"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierRefundReceiptFile}: missing supplier refund contract: ${label}.`);
  }
}
const supplierRefundReceiptAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const contract of [
  "supplier_refund_claim_id",
  "supplier_refund_first_id",
  "Supplier refund exceeded the approved claim amount",
  "Supplier refund receipt was mutable",
  "Supplier refund receipt was deletable",
  "source_type='supplier_refund'",
]) {
  if (!supplierRefundReceiptAssertions.includes(contract)) errors.push(`Supplier refund integration tests: missing ${contract}.`);
}

const supplierRefundPositiveAmountGuard = files.find((file) => file.startsWith("20261227150300_supplier_refund_claim_amount_guard"));
if (!supplierRefundPositiveAmountGuard) {
  errors.push("Missing positive supplier refund claim amount guard migration (20261227150300).");
} else {
  const source = readFileSync(join(directory, supplierRefundPositiveAmountGuard), "utf8").toLowerCase();
  if (!source.includes("supplier_claim_refund_amount") || !source.includes("requested_amount_minor > 0")) {
    errors.push(`${supplierRefundPositiveAmountGuard}: refund resolution must require a positive approved amount.`);
  }
}


// Supplier credit notes and refund receipts are posted through SYSCOHADA.

const supplierFinancialAccountingFile = files.find((file) => file.startsWith("20261227150400_supplier_credit_refund_accounting_posting"));
if (!supplierFinancialAccountingFile) {
  errors.push("Missing SYSCOHADA posting integration for supplier credits and refund receipts (20261227150400).");
} else {
  const source = readFileSync(join(directory, supplierFinancialAccountingFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["'supplier_credit_note','supplier_refund'", "supplier financial source types"],
    ["create trigger supplier_credit_notes_enqueue_accounting_posting", "supplier credit note posting trigger"],
    ["create trigger supplier_refunds_enqueue_accounting_posting", "supplier refund posting trigger"],
    ["side','debit','amount_minor',credit_note.amount_minor", "supplier credit note payable debit"],
    ["side','credit','amount_minor',credit_note.amount_minor", "supplier credit note expense reversal"],
    ["side','debit','amount_minor',supplier_refund.amount_minor", "supplier refund cash debit"],
    ["side','credit','amount_minor',supplier_refund.amount_minor", "supplier refund payable credit"],
    ["public.process_accounting_source_posting", "shared SYSCOHADA posting pipeline"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierFinancialAccountingFile}: missing accounting contract: ${label}.`);
  }
}
const supplierFinancialAccountingPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "accounting", "page.tsx"), "utf8");
for (const contract of ["supplier_credit_note: \"Avoir fournisseur\"", "supplier_refund: \"Remboursement fournisseur\""]) {
  if (!supplierFinancialAccountingPage.includes(contract)) errors.push(`Accounting page: missing supplier source label ${contract}.`);
}
const supplierFinancialAccountingAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const contract of ["source_type='supplier_credit_note'", "source_type='supplier_refund'"]) {
  if (!supplierFinancialAccountingAssertions.includes(contract)) errors.push(`Supplier financial accounting tests: missing ${contract}.`);
}


// Privileged RPC grants are an explicit release contract, not an undocumented default.
for (const [prefix, contracts] of [
  ["20261227220200_lock_trigger_function_execute", [
    ["revoke all on function %s from public, anon, authenticated", "trigger functions revoked from API roles"],
    ["p.prorettype='trigger'::regtype", "trigger-returning function discovery"]
  ]],
  ["20261227220300_restrict_admin_rpc_to_authenticated", [
    ["revoke all on function public.create_organization_api_key", "anonymous API-key creation revoked"],
    ["grant execute on function public.create_organization_api_key", "authenticated API-key creation retained"],
    ["revoke all on function public.create_purchase_order_supplier_portal_link", "anonymous supplier portal link creation revoked"],
    ["grant execute on function public.create_purchase_order_supplier_portal_link", "authenticated supplier portal link creation retained"],
    ["revoke all on function public.create_signature_envelope", "anonymous signature envelope creation revoked"],
    ["grant execute on function public.create_signature_envelope", "authenticated signature envelope creation retained"]
  ]]
]) {
  const migration = files.find((file) => file.startsWith(prefix));
  if (!migration) {
    errors.push(`Missing privileged RPC grant migration (${prefix}).`);
    continue;
  }
  const source = readFileSync(join(directory, migration), "utf8").toLowerCase();
  for (const [contract, label] of contracts) {
    if (!source.includes(contract.toLowerCase())) errors.push(`${migration}: missing grant contract: ${label}.`);
  }
}
const developerApiSecurityTests = readFileSync(join(process.cwd(), "scripts", "db-integration", "developer-api-security.sql"), "utf8");
for (const contract of [
  "Anonymous clients can execute administrative RPC",
  "Authenticated clients cannot execute required administrative RPC",
  "Trigger implementation function remains callable through API roles"
]) {
  if (!developerApiSecurityTests.includes(contract)) errors.push(`Developer API security integration tests: missing ${contract}.`);
}

// The organization dashboard must aggregate its six-month activity in one RLS-preserving query.
const monthlyActivityMigration = files.find((file) => file.startsWith("20261229214500_dashboard_monthly_activity_aggregation"));
if (!monthlyActivityMigration) {
  errors.push("Missing monthly dashboard activity aggregation migration (20261229214500).");
} else {
  const source = readFileSync(join(directory, monthlyActivityMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.get_organization_monthly_document_activity", "monthly activity aggregate RPC"],
    ["security invoker", "caller RLS preserved"],
    ["set search_path = pg_catalog, public", "pinned safe search path"],
    ["sd.organization_id = p_organization_id", "organization scope"],
    ["sd.created_at >= (valid_range.from_date::timestamp at time zone 'utc')", "UTC lower date boundary"],
    ["sd.created_at < (valid_range.to_date::timestamp at time zone 'utc')", "exclusive UTC upper date boundary"],
    ["p_to <= (p_from + interval '13 months')::date", "thirteen-month maximum aggregate window"],
    ["revoke all on function public.get_organization_monthly_document_activity", "public execution revoked"],
    ["grant execute on function public.get_organization_monthly_document_activity", "authenticated execution granted"]
  ]) {
    if (!source.includes(contract)) errors.push(`${monthlyActivityMigration}: missing monthly activity contract: ${label}.`);
  }
}
const organizationDashboard = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "page.tsx"), "utf8");
const organizationActivitySection = readFileSync(
  join(process.cwd(), "src", "app", "app", "[organizationId]", "workspace-activity-section.tsx"),
  "utf8",
);
if (!organizationDashboard.includes("<WorkspaceActivitySection")) {
  errors.push("Organization dashboard must render the monthly activity section.");
}
if (!organizationActivitySection.includes('rpc("get_organization_monthly_document_activity"')) {
  errors.push("Organization activity section must use the single monthly activity aggregate RPC.");
}
if (organizationDashboard.includes("Promise.all(Array.from({ length: 6 }")) {
  errors.push("Organization dashboard must not issue six independent exact-count queries for monthly activity.");
}
if (organizationActivitySection.includes("Promise.all(Array.from({ length: 6 }")) {
  errors.push("Organization activity section must not issue six independent exact-count queries for monthly activity.");
}


const salesPaymentIdempotencyMigration = files.find((file) => file.startsWith("20270102000100_sales_payment_idempotency"));
if (!salesPaymentIdempotencyMigration) {
  errors.push("Missing sales payment idempotency migration (20270102000100).");
} else {
  const source = readFileSync(join(directory, salesPaymentIdempotencyMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["add column idempotency_key uuid", "client operation identity"],
    ["add column request_fingerprint text", "normalized request fingerprint"],
    ["request_fingerprint ~ '^[a-f0-9]{64}
  for (const error of errors) process.stderr.write("ERROR: " + error + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("Validated " + files.length + " migration files and database security contracts.\n");
}
", "strict SHA-256 hexadecimal fingerprint validation"],
    ["create unique index sales_payments_org_idempotency_key_uidx", "organization-scoped unique idempotency key"],
    ["where idempotency_key is not null", "partial index for opted-in idempotent payments"],
  ]) {
    if (!source.includes(contract)) errors.push(`${salesPaymentIdempotencyMigration}: missing payment idempotency contract: ${label}.`);
  }
  if ((source.match(/create unique index sales_payments_org_idempotency_key_uidx/g) ?? []).length !== 1) {
    errors.push(`${salesPaymentIdempotencyMigration}: payment idempotency index must be declared exactly once.`);
  }
  if (!/request_fingerprint\s*~\s*'\^\[a-f0-9\]\{64\}\
  for (const error of errors) process.stderr.write("ERROR: " + error + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("Validated " + files.length + " migration files and database security contracts.\n");
}
/.test(source)) {
    errors.push(`${salesPaymentIdempotencyMigration}: request fingerprint check must be a complete 64-character lowercase SHA-256 pattern.`);
  }
}

if (errors.length) {
  for (const error of errors) process.stderr.write("ERROR: " + error + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("Validated " + files.length + " migration files and database security contracts.\n");
}
