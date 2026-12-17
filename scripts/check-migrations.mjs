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
  ['rpc("process_automation_obligation_events"', "scheduled automation event producer invocation"],
]) {
  if (!cronSource.includes(contract)) errors.push(`Contract reminder route: missing ${label}.`);
}

const automationRuleActionSource = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "automations", "actions.ts"), "utf8");
const automationRuleEditorSource = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "automations", "rule-editor.tsx"), "utf8");
const automationRuleEditPageSource = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "automations", "[ruleId]", "edit", "page.tsx"), "utf8");
for (const [contract, label] of [
  ['"contact.created"', "server allow-list for connected CRM events"],
  ['"payment.recorded"', "server allow-list for connected payment events"],
  ['"obligation.due_soon"', "server allow-list for scheduled obligation events"],
  ['z.enum(catalogEventTypes)', "server-side catalogue validation"],
  ['!activeEventSet.has(eventType.data) && !targetRuleId.data', "server-side rejection of unconnected new rules"],
]) {
  if (!automationRuleActionSource.includes(contract)) errors.push(`Automation rule action: missing ${label}.`);
}
for (const [contract, label] of [
  ['conditionNegate.data === "true"', "server-side NOT wrapper persistence"],
  ['name="conditionNegate"', "submitted boolean negation state"],
]) {
  if (!automationRuleActionSource.includes(contract) && !automationRuleEditorSource.includes(contract)) {
    errors.push(`Automation rule condition editor: missing ${label}.`);
  }
}
for (const [contract, label] of [
  ['const [conditionNegate, setConditionNegate]', "interactive NOT group state"],
  ['Inverser le résultat du groupe (NON)', "visible NOT group control"],
]) {
  if (!automationRuleEditorSource.includes(contract)) errors.push(`Automation rule editor: missing ${label}.`);
}
for (const [contract, label] of [
  ['const conditionNegate = tree.op === "not"', "NOT tree hydration"],
  ['conditionNegate, conditions, actions', "NOT state passed to version editor"],
]) {
  if (!automationRuleEditPageSource.includes(contract)) errors.push(`Automation rule edit page: missing ${label}.`);
}

for (const [contract, label] of [
  ['const connectedEvents = events.filter((event) => event[2])', "connected event selector group"],
  ['const pendingEvents = events.filter((event) => !event[2])', "future event selector group"],
  ['disabled>{label} · bientôt</option>', "disabled UI for events without a producer"],
]) {
  if (!automationRuleEditorSource.includes(contract)) errors.push(`Automation rule editor: missing ${label}.`);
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


const taskEngineFile = files.find((file) => file.startsWith("20261216000100_organization_task_center"));
if (!taskEngineFile) {
  errors.push("Missing organization task center migration (20261216000100).");
} else {
  const source = readFileSync(join(directory, taskEngineFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.organization_tasks", "tenant-scoped task ledger"],
    ["constraint organization_tasks_creator_member", "creator membership binding"],
    ["constraint organization_tasks_assignee_member", "assignee membership binding"],
    ["create policy organization_tasks_select_scope", "assignee/creator/manager read scope"],
    ["revoke all on public.organization_tasks from anon,authenticated", "no direct browser task mutations"],
    ["create or replace function public.create_organization_task", "manager-only task creation RPC"],
    ["pg_catalog.pg_timezone_names", "validated IANA timezone"],
    ["due_local at time zone due_timezone", "local due time converted to UTC"],
    ["is distinct from due_local", "nonexistent daylight-saving local time rejected"],
    ["linked document must be active in this organization", "linked document tenant binding"],
    ["linked sales document must belong to this organization", "linked sales record tenant binding"],
    ["linked contract must belong to this organization", "linked contract tenant binding"],
    ["linked obligation must belong to this organization", "linked obligation tenant binding"],
    ["linked contact must be active in this organization", "linked contact tenant binding"],
    ["create or replace function public.set_organization_task_status", "authorized task lifecycle RPC"],
    ["only a manager can reopen a completed task", "manager-only task reopening"],
    ["create or replace function public.reassign_organization_task", "manager-only reassignment RPC"],
    ["terminal tasks cannot be reassigned", "terminal task assignment freeze"],
    ["task.created", "task creation audit event"],
    ["task.reassigned", "task reassignment audit event"],
    ["task.completed", "task completion audit event"],
    ["task.reopened", "task reopening audit event"],
    ["task_assigned", "in-app assignment notification"],
    ["on conflict(user_id,dedupe_key) do nothing", "idempotent assignment notification"],
  ]) {
    if (!source.includes(contract)) errors.push(`${taskEngineFile}: missing task-engine security contract: ${label}.`);
  }
}


const automationEngineMigration = files.find((file) => file.startsWith("20261216000300_automation_engine_core"));
if (!automationEngineMigration) {
  errors.push("Missing tenant-safe automation engine core migration (20261216000300).");
} else {
  const source = readFileSync(join(directory, automationEngineMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.automation_event_catalog", "allow-listed versioned event catalog"],
    ["create table public.automation_event_outbox", "transactional tenant-scoped event outbox"],
    ["automation_event_outbox_id_org_unique", "composite tenant key for outbox references"],
    ["create table public.automation_rules", "organization-scoped automation rules"],
    ["create table public.automation_rule_versions", "immutable rule-version history"],
    ["create table public.automation_executions", "durable automation execution history"],
    ["create table public.automation_execution_actions", "durable action-level execution history"],
    ["create or replace function public.enqueue_automation_event", "trusted event producer entry point"],
    ["create trigger sales_document_automation_event", "transactional invoice and quote issue event producer"],
    ["create or replace function public.save_automation_rule_version", "role-checked rule version publication"],
    ["create or replace function public.dispatch_automation_outbox", "bounded service-role outbox dispatcher"],
    ["for update skip locked", "concurrent-safe worker claim"],
    ["create or replace function public.recover_automation_outbox_leases", "expired worker lease recovery"],
    ["grant execute on function public.dispatch_automation_outbox(integer) to service_role", "service-role-only event dispatcher"],
    ["grant execute on function public.recover_automation_outbox_leases() to service_role", "service-role-only lease recovery"],
    ["'create_task','in_app_notice','request_approval'", "restricted safe initial action catalog"],
    ["unique (event_id, rule_version_id)", "event and immutable-version idempotency"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationEngineMigration}: missing automation engine contract: ${label}.`);
  }
  for (const table of [
    "automation_event_outbox",
    "automation_rules",
    "automation_rule_versions",
    "automation_executions",
    "automation_execution_actions",
  ]) {
    if (!source.includes(`alter table public.${table} enable row level security`)) {
      errors.push(`${automationEngineMigration}: RLS is not enabled for ${table}.`);
    }
  }
}


const automationRunnerMigration = files.find((file) => file.startsWith("20261216000400_automation_action_runner"));
if (!automationRunnerMigration) {
  errors.push("Missing automation condition evaluator and action runner migration (20261216000400).");
} else {
  const source = readFileSync(join(directory, automationRunnerMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.evaluate_automation_condition", "bounded recursive condition evaluator"],
    ["depth > 5", "condition recursion depth limit"],
    ["condition_node -> 'children'", "boolean condition groups"],
    ["create or replace function public.execute_automation_actions", "service-role action runner"],
    ["grant execute on function public.execute_automation_actions(integer) to service_role", "service-role-only action execution"],
    ["'automation_notice'", "private automation notification type"],
    ["'automation',execution_row.event_id", "task provenance and source event attribution"],
    ["on conflict(user_id,dedupe_key) do nothing", "notification idempotency"],
    ["state = 'awaiting_approval'", "approval action pause state"],
    ["'automation_action_failed'", "sanitized action failure recording"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationRunnerMigration}: missing automation runner contract: ${label}.`);
  }
  if (!source.includes("revoke all on function public.evaluate_automation_condition")) {
    errors.push(`${automationRunnerMigration}: condition evaluator must not be executable by browser roles.`);
  }
}


const automationConditionMigration = files.find((file) => file.startsWith("20261216000500_automation_condition_engine"));
if (!automationConditionMigration) {
  errors.push("Missing shared bounded automation condition evaluator migration (20261216000500).");
} else {
  const source = readFileSync(join(directory, automationConditionMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.automation_condition_matches", "typed shared condition evaluator"],
    ["nesting_depth > 5", "condition recursion depth limit"],
    ["child_count > 20", "condition group fan-out limit"],
    ["from public, anon, authenticated", "browser-role execution denial"],
    ["and public.automation_condition_matches(", "condition-gated event planning"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationConditionMigration}: missing automation condition contract: ${label}.`);
  }
}


const automationVersionImmutability = files.find((file) => file.startsWith("20261216000600_automation_rule_version_immutability"));
if (!automationVersionImmutability) {
  errors.push("Missing immutable automation rule version guard migration (20261216000600).");
} else {
  const source = readFileSync(join(directory, automationVersionImmutability), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.reject_automation_rule_version_mutation", "immutable version mutation guard"],
    ["before update or delete on public.automation_rule_versions", "update/delete trigger"],
    ["using errcode = '55000'", "stable immutable-version error"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationVersionImmutability}: missing version immutability contract: ${label}.`);
  }
}


const automationDomainProducers = files.find((file) => file.startsWith("20261216000800_automation_domain_event_producers"));
if (!automationDomainProducers) {
  errors.push("Missing transactional automation domain producer migration (20261216000800).");
} else {
  const source = readFileSync(join(directory, automationDomainProducers), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.emit_contact_automation_event", "CRM lifecycle event producer"],
    ["create trigger business_contacts_automation_event", "contact insert/update/archive trigger"],
    ["create or replace function public.emit_document_version_automation_event", "private document version event producer"],
    ["create trigger document_versions_automation_event", "document upload/version trigger"],
    ["create or replace function public.emit_sales_document_lifecycle_automation_event", "quote acceptance, invoice overdue and credit-note issue producer"],
    ["create trigger sales_document_lifecycle_automation_event", "sales document lifecycle trigger"],
    ["create or replace function public.emit_sales_payment_automation_event", "incoming payment producer"],
    ["create trigger sales_payments_automation_event", "payment insert trigger"],
    ["create or replace function public.emit_sales_refund_automation_event", "refund producer"],
    ["create trigger sales_refunds_automation_event", "refund insert trigger"],
    ["create or replace function public.emit_expense_automation_event", "expense approval producer"],
    ["create trigger expenses_automation_event", "expense status trigger"],
    ["create or replace function public.emit_contract_approval_automation_event", "contract approval request producer"],
    ["create trigger contract_approvals_automation_event", "contract approval insert trigger"],
    ["create or replace function public.emit_contract_completed_automation_event", "contract completion producer"],
    ["create trigger contracts_automation_completed_event", "contract completion trigger"],
    ["perform public.enqueue_automation_event", "transactional outbox integration"],
    ["revoke all on function public.emit_contact_automation_event() from public", "browser execution denied for CRM trigger function"],
    ["revoke all on function public.emit_document_version_automation_event() from public", "browser execution denied for document trigger function"],
    ["revoke all on function public.emit_sales_payment_automation_event() from public", "browser execution denied for payment trigger function"],
    ["revoke all on function public.emit_sales_refund_automation_event() from public", "browser execution denied for refund trigger function"],
    ["revoke all on function public.emit_expense_automation_event() from public", "browser execution denied for expense trigger function"],
    ["create table public.automation_obligation_event_markers", "due-date-specific idempotency marker ledger"],
    ["create or replace function public.process_automation_obligation_events", "bounded service-role obligation event worker"],
    ["for update of o skip locked", "concurrent-safe obligation event claiming"],
    ["grant execute on function public.process_automation_obligation_events(date,integer) to service_role", "service-role-only obligation event processing"],
    ["and not exists (", "skip already emitted obligation markers to prevent batch starvation"],
    ["target_limit > 5000", "hard maximum on scheduled worker batch size"],

  ]) {
    if (!source.includes(contract)) errors.push(`${automationDomainProducers}: missing domain event contract: ${label}.`);
  }
}

const automationTaskDeadlineMigration = files.find((file) => file.startsWith("20261216001200_automation_task_deadline_events"));
if (!automationTaskDeadlineMigration) {
  errors.push("Missing automation task deadline events migration (20261216001200).");
} else {
  const source = readFileSync(join(directory, automationTaskDeadlineMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.automation_task_deadline_event_markers", "idempotent task deadline markers"],
    ["create or replace function public.process_automation_task_deadline_events", "bounded task deadline event processor"],
    ["for update of t skip locked", "concurrent-safe task deadline claiming"],
    ["grant execute on function public.process_automation_task_deadline_events(integer) to service_role", "service-role-only task deadline processing"],
    ["on conflict do nothing", "duplicate deadline marker protection"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationTaskDeadlineMigration}: missing task deadline contract: ${label}.`);
  }
}

const automationWorkerRoute = join(process.cwd(), "src", "app", "api", "cron", "automation-worker", "route.ts");
const automationWorkerSource = readFileSync(automationWorkerRoute, "utf8");
for (const [contract, label] of [
  ["process.env.CRON_SECRET", "server-only cron secret"],
  ["timingSafeEqual", "constant-time cron authorization comparison"],
  ["createSupabaseAdminClient()", "service-role Supabase client"],
  ['rpc("recover_automation_outbox_leases")', "expired outbox lease recovery"],
  ['rpc("expire_automation_approvals"', "bounded approval expiry"],
  ['rpc("process_automation_task_deadline_events"', "scheduled task deadline event production"],
  ['rpc("dispatch_automation_outbox"', "transactional event dispatch"],
  ['rpc("execute_automation_actions"', "automation action execution"],
  ["MAX_PASSES = 5", "bounded worker passes"],
  ["WORKER_BATCH_SIZE = 100", "bounded database worker batches"],
  ["eventsProcessed === 0 && executionsProcessed === 0", "idle worker early exit"],
]) {
  if (!automationWorkerSource.includes(contract)) errors.push(`Automation worker route: missing ${label}.`);
}
if (!vercelConfig.crons?.some((cron) => cron.path === "/api/cron/automation-worker" && cron.schedule === "*/5 * * * *")) {
  errors.push("Vercel five-minute automation worker schedule is missing or has changed.");
}

const automationApprovalMigration = files.find((file) => file.startsWith("20261216000700_automation_approval_lifecycle"));
if (!automationApprovalMigration) {
  errors.push("Missing automation approval lifecycle migration (20261216000700).");
} else {
  const source = readFileSync(join(directory, automationApprovalMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.automation_approvals", "durable tenant-scoped approval requests"],
    ["automation_approvals_action_unique", "one approval per gated action"],
    ["create or replace function public.create_automation_approval_request", "approval request creation from gate"],
    ["create or replace function public.decide_automation_approval", "authorized approve/reject RPC"],
    ["role in ('owner','admin','manager')", "manager-only review authority"],
    ["create or replace function public.expire_automation_approvals", "bounded approval expiry worker"],
    ["set state='queued'", "safe resume after approval"],
    ["approval_rejected", "terminal rejection handling"],
    ["automation.approval_requested", "request audit event"],
    ["automation.approval_approved", "approval audit event"],
    ["automation.approval_rejected", "rejection audit event"],
    ["for update skip locked", "concurrent-safe expiry processing"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationApprovalMigration}: missing approval lifecycle contract: ${label}.`);
  }
}


const automationOperationsMigration = files.find((file) => file.startsWith("20261216001000_automation_operations_center"));
if (!automationOperationsMigration) {
  errors.push("Missing automation operations center migration (20261216001000).");
} else {
  const source = readFileSync(join(directory, automationOperationsMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.get_automation_operations_snapshot", "tenant-safe operations snapshot"],
    ["role in ('owner','admin','manager')", "manager-only operations access"],
    ["create or replace function public.retry_automation_execution", "safe failed-action retry"],
    ["state in ('failed','partially_succeeded')", "retry limited to failed executions"],
    ["set state = 'pending'", "failed actions requeued without replaying successful actions"],
    ["create or replace function public.retry_automation_dead_letter", "dead-letter recovery"],
    ["event_row.state <> 'dead_letter'", "dead-letter state guard"],
    ["automation.execution_retry_requested", "execution retry audit"],
    ["automation.event_retry_requested", "event retry audit"],
    ["for update", "concurrent-safe recovery row locks"],
  ]) {
    if (!source.includes(contract)) errors.push(`${automationOperationsMigration}: missing operations contract: ${label}.`);
  }
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and scheduled automation/security contracts.\n`);
}
