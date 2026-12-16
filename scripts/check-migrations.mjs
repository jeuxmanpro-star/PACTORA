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
if (!vercelConfig.crons?.some((cron) => cron.path === "/api/cron/contract-reminders" && cron.schedule === "17 0 * * *")) {
  errors.push("Vercel daily contract reminder schedule is missing or has changed.");
}
if (!vercelConfig.crons?.some((cron) => cron.path === "/api/cron/link-preview-cleanup" && cron.schedule === "31 2 * * *")) {
  errors.push("Vercel daily link preview cleanup schedule is missing or has changed.");
}



const procurementFile = files.find((file) => file.startsWith("20261216000500_procurement_purchase_orders"));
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
  ['rpc("link_purchase_order_expense"', "supplier bill matching RPC"],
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
    ["coalesce(array_length(target_supplier_ids,1),0) not between 2 and 50", "minimum two and bounded invited suppliers"],
    ["create or replace function public.issue_supplier_rfq", "controlled RFQ issuance"],
    ["create or replace function public.record_supplier_rfq_quote", "supplier offer recording"],
    ["every requested line must be priced exactly once", "complete offer line coverage"],
    ["create or replace function public.award_supplier_rfq_quote", "atomic offer award"],
    ["public.create_purchase_order(", "award converts selected quote to purchase order"],
    ["set status='awarded',awarded_quote_id=offer.id,purchase_order_id=po_id", "RFQ award and purchase order linkage"],
    ["create trigger supplier_rfq_quotes_guard_update", "immutable submitted offer terms"],
    ["prepared_lines jsonb:='[]'::jsonb", "precomputed quote lines before parent insertion"],
    ["subtotal::bigint,tax_total::bigint,(subtotal+tax_total)::bigint", "final monetary totals inserted without mutable placeholders"],
    ["create trigger supplier_rfq_quote_lines_immutable", "append-only supplier quote line history"],
    ["guard_supplier_rfq_quote_line_immutable", "dedicated supplier quote line immutability guard"],
    ["(case when jsonb_typeof(target_lines)='array' then jsonb_array_length(target_lines) not between 1 and 100 else true end)", "safe JSON array validation"],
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
const rfqPortalFile = files.find((file) => file.startsWith("20261216000800_supplier_rfq_public_portal"));
if (!rfqPortalFile) {
  errors.push("Missing external supplier RFQ portal migration (20261216000800).");
} else {
  const source = readFileSync(join(directory, rfqPortalFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.supplier_rfq_portal_tokens", "per-supplier capability tokens"],
    ["token_hash char(64) not null unique", "hash-only token persistence"],
    ["revoke all on public.supplier_rfq_portal_tokens from public,anon,authenticated,service_role", "no direct token table access"],
    ["create or replace function public.create_supplier_rfq_portal_links", "manager-issued supplier links"],
    ["create or replace function public.resolve_supplier_rfq_portal", "minimal public RFQ resolution"],
    ["create or replace function public.submit_supplier_rfq_quote_portal", "external quote submission"],
    ["submission_channel", "internal versus supplier portal provenance"],
    ["supplier_rfq_quotes_submission_actor", "submission actor/channel consistency"],
    ["new.submission_channel is distinct from old.submission_channel", "immutable offer provenance"],
    ["\u0027supplier_portal\u0027", "external submission channel marker"],
    ["keep the same rfq -> token lock order", "deadlock-safe RFQ/token lock order"],
    ["grant execute on function public.resolve_supplier_rfq_portal(text) to service_role", "service-role-only portal resolver"],
    ["grant execute on function public.submit_supplier_rfq_quote_portal(text,text,integer,date,text,jsonb) to service_role", "service-role-only quote submission"],
  ]) {
    if (!source.includes(contract)) errors.push(`${rfqPortalFile}: missing portal contract: ${label}.`);
  }
}
const rfqPortalActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "rfq-portal-actions.ts"), "utf8");
for (const [contract, label] of [
  [\u0027rpc("create_supplier_rfq_portal_links"\u0027, "manager link creation"],
  [\u0027rpc("revoke_supplier_rfq_portal_links"\u0027, "manager link revocation"],
  [\u0027rpc("submit_supplier_rfq_quote_portal"\u0027, "server-side external offer submission"],
  ["createHash", "SHA-256 token hashing"],
]) {
  if (!rfqPortalActions.includes(contract)) errors.push(`RFQ portal actions: missing ${label}.`);
}
const publicRfqPage = readFileSync(join(process.cwd(), "src", "app", "rfq", "[token]", "page.tsx"), "utf8");
for (const [contract, label] of [
  ["noarchive:true", "non-indexable token page"],
  [\u0027rpc("resolve_supplier_rfq_portal"\u0027, "server-side public RFQ resolution"],
  ["SupplierRfqQuoteForm", "external quote submission form"],
]) {
  if (!publicRfqPage.includes(contract)) errors.push(`Public RFQ page: missing ${label}.`);
}
const rfqPortalUi = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "rfq-portal-access.tsx"), "utf8");
for (const [contract, label] of [
  ["createSupplierRfqPortalLinksAction", "supplier link generation UI"],
  ["revokeSupplierRfqPortalLinksAction", "supplier link revocation UI"],
  ["navigator.clipboard.writeText", "copyable individual supplier links"],
]) {
  if (!rfqPortalUi.includes(contract)) errors.push(`RFQ portal UI: missing ${label}.`);
}
const rfqAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [contract, label] of [
  ["Supplier RFQ: multi-supplier issue", "RFQ end-to-end integration scenario"],
  ["RFQ quote line history was deletable", "append-only quote line assertion"],
  ["RFQ integration test", "atomic award-to-order assertion"],
  ["Supplier RFQ public portal: individual invitation links", "external supplier invitation lifecycle"],
  ["submission_channel=\u0027supplier_portal\u0027", "external quote provenance assertion"],
  ["RFQ portal link was not revoked", "portal revocation assertion"],
]) {
  if (!rfqAssertions.includes(contract)) errors.push(`RFQ integration assertions: missing ${label}.`);
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and scheduled reminder security contracts.\n`);
}
