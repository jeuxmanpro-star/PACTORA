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
  ['rpc("reconcile_purchase_order_expense"', "line-level supplier bill reconciliation RPC"],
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


const supplierPortalFile = files.find((file) => file.startsWith("20261216000700_purchase_order_supplier_portal"));
if (!supplierPortalFile) {
  errors.push("Missing supplier portal capability migration (20261216000700).");
} else {
  const source = readFileSync(join(directory, supplierPortalFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.purchase_order_supplier_portal_tokens", "private supplier capability ledger"],
    ["create table public.purchase_order_supplier_responses", "append-only supplier response history"],
    ["public.gen_random_bytes(32)", "cryptographically random bearer token generation"],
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
    if (!source.includes(contract)) errors.push(`${supplierPortalFile}: missing supplier portal security contract: ${label}.`);
  }
  if (source.includes("grant select on public.purchase_order_supplier_portal_tokens")) errors.push(`${supplierPortalFile}: portal token ledger must not be directly readable.`);
}
const supplierPortalActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-portal-actions.ts"), "utf8");
const supplierPublicActions = readFileSync(join(process.cwd(), "src", "app", "supplier", "actions.ts"), "utf8");
const supplierPublicPage = readFileSync(join(process.cwd(), "src", "app", "supplier", "[token]", "page.tsx"), "utf8");
for (const [source, contract, label] of [
  [supplierPortalActions, 'rpc("create_purchase_order_supplier_portal_link"', "authenticated link creation RPC"],
  [supplierPortalActions, 'rpc("revoke_purchase_order_supplier_portal_links"', "authenticated link revocation RPC"],
  [supplierPublicActions, 'createHash("sha256")', "server-side public token hashing"],
  [supplierPublicActions, 'rpc("respond_to_purchase_order_supplier_portal"', "server-side supplier response RPC"],
  [supplierPublicPage, 'rpc("resolve_purchase_order_supplier_portal"', "server-side token resolution"],
  [supplierPublicPage, 'robots:{index:false', "non-indexable supplier portal"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier portal: missing ${label}.`);
}
const supplierPortalAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [contract, label] of [
  ["supplier_portal_token_one", "one-way stored supplier token digest"],
  ["supplier_portal_hash_one", "old capability revocation after link replacement"],
  ["resolve_purchase_order_supplier_portal", "service-role-only public token resolution test"],
  ["A second supplier response on the same capability was accepted", "single-response capability test"],
  ["list_purchase_order_supplier_responses", "manager response history test"],
  ["Supplier response history was mutable", "append-only supplier response update test"],
  ["Supplier response history was deletable", "append-only supplier response delete test"],
]) {
  if (!supplierPortalAssertions.includes(contract)) errors.push(`Supplier portal integration tests: missing ${label}.`);
}
const procurementRejectionFile = files.find((file) => file.startsWith("20261216000600_procurement_rejection"));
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


const supplierResponseReviewFile = files.find((file) => file.startsWith("20261216000800_purchase_order_supplier_response_reviews"));
if (!supplierResponseReviewFile) {
  errors.push("Missing supplier response review lifecycle migration (20261216000800).");
} else {
  const source = readFileSync(join(directory, supplierResponseReviewFile), "utf8").toLowerCase();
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
    if (!source.includes(contract)) errors.push(`${supplierResponseReviewFile}: missing response review contract: ${label}.`);
  }
}
const supplierReviewActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-portal-actions.ts"), "utf8");
const supplierReviewComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-response-review.tsx"), "utf8");
const procurementSupplierPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
for (const [source, contract, label] of [
  [supplierReviewActions, 'rpc("review_purchase_order_supplier_response"', "server-side supplier response review RPC"],
  [supplierReviewComponent, "reviewSupplierResponseAction", "internal review interface action"],
  [procurementSupplierPage, "SupplierResponseReview", "review controls in the procurement register"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier response review: missing ${label}.`);
}
const supplierReviewAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [contract, label] of [
  ["Supplier response review is a separate append-only internal decision trail", "internal review workflow test"],
  ["Follow-up review without a meaningful note was accepted", "follow-up note validation test"],
  ["Supplier response review history was mutable", "review update immutability test"],
  ["Supplier response review history was deletable", "review delete immutability test"],
  ["procurement.supplier_response_reviewed", "review audit assertion"],
]) {
  if (!supplierReviewAssertions.includes(contract)) errors.push(`Supplier response review integration tests: missing ${label}.`);
}

const receiptQualityActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");

const receiptQualityFile = files.find((file) => file.startsWith("20261216000900_procurement_receipt_quality_inspections"));
if (!receiptQualityFile) {
  errors.push("Missing immutable goods receipt quality inspection migration (20261216000900).");
} else {
  const source = readFileSync(join(directory, receiptQualityFile), "utf8").toLowerCase();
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
    if (!source.includes(contract)) errors.push(`${receiptQualityFile}: missing receipt quality contract: ${label}.`);
  }
}
const receiptQualityComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "receipt-quality-review.tsx"), "utf8");
const receiptQualityPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
if (!receiptQualityActions.includes('rpc("record_goods_receipt_inspection"')) errors.push("Receipt quality action: inspection RPC is missing.");
if (!receiptQualityComponent.includes("recordGoodsReceiptInspectionAction")) errors.push("Receipt quality component: inspection action is missing.");
if (!receiptQualityPage.includes("ReceiptQualityReview")) errors.push("Procurement page: receipt quality review is not rendered.");
const receiptQualityAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const contract of [
  "A rejected inspection without a reason was accepted",
  "Inspection accepted more than the uninspected delivered quantity",
  "Goods receipt inspection history was mutable",
  "Goods receipt inspection history was deletable",
  "procurement.receipt_inspected",
]) {
  if (!receiptQualityAssertions.includes(contract)) errors.push(`Receipt quality integration tests: missing ${contract}.`);
}


const threeWayMatchFile = files.find((file) => file.startsWith("20261216001000_procurement_three_way_invoice_match"));
if (!threeWayMatchFile) {
  errors.push("Missing immutable procurement three-way invoice match migration (20261216001000).");
} else {
  const source = readFileSync(join(directory, threeWayMatchFile), "utf8").toLowerCase();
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
    if (!source.includes(contract)) errors.push(`${threeWayMatchFile}: missing three-way match contract: ${label}.`);
  }
}
const threeWayActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");
const threeWayComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "purchase-order-invoice-reconciliation.tsx"), "utf8");
const threeWayPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
if (!threeWayActions.includes('rpc("reconcile_purchase_order_expense"')) errors.push("Three-way invoice matching action: reconciliation RPC is missing.");
if (!threeWayComponent.includes("purchase_order_line_id")) errors.push("Three-way invoice matching UI: line mapping is missing.");
if (!threeWayPage.includes("acceptedByOrderLine")) errors.push("Three-way invoice matching page: accepted quantities are not supplied.");
const threeWayAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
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
  if (!threeWayAssertions.includes(contract)) errors.push(`Three-way invoice match integration tests: missing ${contract}.`);
}

const supplierClaimsFile = files.find((file) => file.startsWith("20261216001100_procurement_supplier_claims_and_disputes"));
if (!supplierClaimsFile) {
  errors.push("Missing supplier claims and dispute lifecycle migration (20261216001100).");
} else {
  const source = readFileSync(join(directory, supplierClaimsFile), "utf8").toLowerCase();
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
    if (!source.includes(contract)) errors.push(`${supplierClaimsFile}: missing supplier claim contract: ${label}.`);
  }
}
const supplierClaimActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement-actions.ts"), "utf8");
const supplierClaimComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-claim-center.tsx"), "utf8");
const supplierClaimPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "procurement", "page.tsx"), "utf8");
const supplierClaimPortalPage = readFileSync(join(process.cwd(), "src", "app", "supplier", "claim", "[token]", "page.tsx"), "utf8");
const supplierClaimPortalAction = readFileSync(join(process.cwd(), "src", "app", "supplier", "claim-actions.ts"), "utf8");
if (!supplierClaimActions.includes('rpc("open_purchase_order_supplier_claim"')) errors.push("Supplier claim action: opening RPC is missing.");
if (!supplierClaimActions.includes('rpc("review_purchase_order_supplier_claim"')) errors.push("Supplier claim action: review RPC is missing.");
if (!supplierClaimComponent.includes("createSupplierClaimPortalLinkAction")) errors.push("Supplier claim UI: supplier response link workflow is missing.");
if (!supplierClaimPage.includes("SupplierClaimCenter")) errors.push("Procurement page: supplier claim center is not rendered.");
if (!supplierClaimPortalPage.includes("resolve_purchase_order_supplier_claim_portal")) errors.push("Supplier claim portal: secure resolver is missing.");
if (!supplierClaimPortalAction.includes("respond_to_purchase_order_supplier_claim")) errors.push("Supplier claim portal: response submission is missing.");
const supplierClaimAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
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
  if (!supplierClaimAssertions.includes(contract)) errors.push(`Supplier claim integration tests: missing ${contract}.`);
}


const supplierCreditFile = files.find((file) => file.startsWith("20261217000100_supplier_credit_note_ledger"));
if (!supplierCreditFile) {
  errors.push("Missing supplier credit note ledger and payable allocation migration (20261217000100).");
} else {
  const source = readFileSync(join(directory, supplierCreditFile), "utf8").toLowerCase();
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
    if (!source.includes(contract)) errors.push(`${supplierCreditFile}: missing supplier credit contract: ${label}.`);
  }
}
const supplierCreditActions = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expense-actions.ts"), "utf8");
const supplierCreditComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-credit-allocation.tsx"), "utf8");
const supplierCreditDetail = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expenses", "[expenseId]", "page.tsx"), "utf8");
const supplierCreditRegister = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expenses", "page.tsx"), "utf8");
const supplierCreditAssertions = readFileSync(join(process.cwd(), "scripts", "db-integration", "assertions.sql"), "utf8");
for (const [source, contract, label] of [
  [supplierCreditActions, 'rpc("apply_supplier_credit_note"', "server-side supplier credit allocation RPC"],
  [supplierCreditComponent, "applySupplierCreditNoteAction", "supplier credit allocation interface"],
  [supplierCreditDetail, "SupplierCreditAllocation", "supplier credit allocation on expense details"],
  [supplierCreditRegister, "supplier_credit_note_allocations", "net payable register query"],
  [supplierCreditAssertions, "Supplier credit over-allocation was accepted", "credit over-allocation rejection test"],
  [supplierCreditAssertions, "Supplier credit note was mutable", "credit note immutability test"],
  [supplierCreditAssertions, "Supplier credit allocation was deletable", "allocation immutability test"],
  [supplierCreditAssertions, "finance.supplier_credit_applied", "credit allocation audit assertion"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier credit ledger: missing ${label}.`);
}


const supplierCreditBudgetFile = files.find((file) => file.startsWith("20261217000200_supplier_credit_budget_reporting"));
if (!supplierCreditBudgetFile) {
  errors.push("Missing net supplier credit budget reporting migration (20261217000200).");
} else {
  const source = readFileSync(join(directory, supplierCreditBudgetFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace view public.expense_budget_performance", "budget performance view extension"],
    ["coalesce(credits.total_minor, 0)::bigint as credited_minor", "separate supplier credit measure"],
    ["l.amount_minor - coalesce(committed.total_minor, 0) + coalesce(credits.total_minor, 0)", "net budget availability calculation"],
    ["public.supplier_credit_note_allocations", "source supplier credit allocations"],
    ["with (security_invoker = true)", "caller-scoped view security"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierCreditBudgetFile}: missing budget credit contract: ${label}.`);
  }
}
const supplierCreditBudgetPage = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "budgets", "page.tsx"), "utf8");
if (!supplierCreditBudgetPage.includes("credited_minor")) errors.push("Budget page: supplier credit amounts are not displayed.");
if (!supplierCreditAssertions.includes("min(credited_minor)=4500")) errors.push("Supplier credit integration tests: net budget performance assertion is missing.");

const supplierCashRefundFile = files.find((file) => file.startsWith("20261217000300_supplier_credit_cash_refunds"));
if (!supplierCashRefundFile) {
  errors.push("Missing supplier credit cash refund ledger migration (20261217000300).");
} else {
  const source = readFileSync(join(directory, supplierCashRefundFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.supplier_credit_note_cash_refunds", "append-only cash refund ledger"],
    ["create or replace function public.record_supplier_credit_note_cash_refund", "manager-only cash refund RPC"],
    ["supplier_credit_note_allocations", "shared available-credit accounting"],
    ["public.cash_account_balances", "cash balance integration"],
    ["public.cash_account_movements", "treasury movement integration"],
    ["public.cash_account_available_balance", "future outflow liquidity integration"],
    ["finance.supplier_credit_cash_refund_received", "cash refund audit event"],
    ["for update", "serialized credit and account locks"],
  ]) {
    if (!source.includes(contract)) errors.push(`${supplierCashRefundFile}: missing supplier cash refund contract: ${label}.`);
  }
}
const supplierCashRefundAction = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expense-actions.ts"), "utf8");
const supplierCashRefundComponent = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "supplier-credit-cash-refund.tsx"), "utf8");
const supplierCashRefundDetail = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "expenses", "[expenseId]", "page.tsx"), "utf8");
for (const [source, contract, label] of [
  [supplierCashRefundAction, 'rpc("record_supplier_credit_note_cash_refund"', "cash refund server action"],
  [supplierCashRefundComponent, "SupplierCreditCashRefunds", "cash refund user interface"],
  [supplierCashRefundDetail, "supplier_credit_note_cash_refunds", "refund history on supplier expense detail"],
  [supplierCreditAssertions, "Supplier cash refund exceeded the residual after allocations", "combined refund/allocation cap test"],
  [supplierCreditAssertions, "Supplier cash refund evidence was mutable", "cash refund immutability test"],
  [supplierCreditAssertions, "supplier_credit_note_cash_refund", "treasury movement integration test"],
]) {
  if (!source.includes(contract)) errors.push(`Supplier cash refunds: missing ${label}.`);
}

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
  [bankReconciliationForms, "parseBankStatementCsv", "CSV parser integrated into preview form"],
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

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and scheduled reminder security contracts.\n`);
}
