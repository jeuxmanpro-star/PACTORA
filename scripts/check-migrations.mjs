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

const signLifecycleFile = files.find((file) => file.startsWith("20261215000300_pactora_sign_external_invitation_lifecycle"));
if (!signLifecycleFile) {
  errors.push("Missing Pactora Sign external invitation lifecycle migration (20261215000300).");
} else {
  const source = readFileSync(join(directory, signLifecycleFile), "utf8").toLowerCase();
  const contracts = [
    ["create or replace function public.respond_to_signature_invitation", "public external invitation response RPC"],
    ["public.digest(raw_invitation_token, 'sha256')", "server-side token digest verification"],
    ["grant execute on function public.respond_to_signature_invitation(text,text,text,boolean) to anon, authenticated", "anonymous and authenticated bearer-token redemption"],
    ["signer_action is null", "explicit action validation"],
    ["earlier.status <> 'signed'", "sequential signer ordering"],
    ["consent_accepted is not true", "affirmative signer consent"],
    ["pactora-sign-consent-v1", "versioned consent record"],
    ["create unique index signature_signers_invitation_hash_uidx", "unique invitation token digest"],
    ["signature_signers_external_token_required", "non-null external invitation token invariant"],
    ["signature_request.completed", "completion event"],
    ["signature_request.declined", "decline terminal event"],
  ];
  for (const [contract, label] of contracts) {
    if (!source.includes(contract)) errors.push(signLifecycleFile + ": missing external signing lifecycle contract: " + label + ".");
  }
}
const signRequestLifecycleFile = files.find((file) => file.startsWith("20261215000500_pactora_sign_request_lifecycle"));
if (!signRequestLifecycleFile) {
  errors.push("Missing Pactora Sign request cancellation and invitation renewal migration (20261215000500).");
} else {
  const source = readFileSync(join(directory, signRequestLifecycleFile), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.cancel_signature_request", "manager-only request cancellation RPC"],
    ["create or replace function public.renew_signature_invitation", "manager-only invitation renewal RPC"],
    ["public.digest(gen_random_uuid()::text, 'sha256')", "token invalidation without storing a raw bearer token"],
    ["invitation_token_hash = replacement_token_hash", "atomic invitation token digest rotation"],
    ["signature_request.cancelled", "append-only cancellation event"],
    ["signature_invitation.renewed", "append-only renewal event"],
    ["revoke all on function public.cancel_signature_request", "restricted cancellation RPC execution"],
    ["revoke all on function public.renew_signature_invitation", "restricted renewal RPC execution"],
  ]) {
    if (!source.includes(contract)) errors.push(signRequestLifecycleFile + ": missing request lifecycle contract: " + label + ".");
  }
}
const signatureLifecycleTest = readFileSync(join(process.cwd(), "scripts", "db-integration", "signature-lifecycle.sql"), "utf8").toLowerCase();
for (const [contract, label] of [
  ["old invitation token unexpectedly remained valid after renewal", "old token invalidation after renewal"],
  ["new-lifecycle-token-ci", "replacement token redemption"],
  ["invitation token unexpectedly remained valid after request cancellation", "token invalidation after cancellation"],
  ["status = 'cancelled'", "cancelled request state assertion"],
  ["status = 'revoked'", "revoked signer state assertion"],
]) {
  if (!signatureLifecycleTest.includes(contract)) errors.push("Signature lifecycle integration suite: missing " + label + ".");
}
const signatureTest = readFileSync(join(process.cwd(), "scripts", "db-integration", "signatures.sql"), "utf8").toLowerCase();
for (const [contract, label] of [
  ["out-of-order signature unexpectedly succeeded", "sequential signing order rejection test"],
  ["signature without explicit consent unexpectedly succeeded", "explicit consent rejection test"],
  ["completed invitation token was unexpectedly reusable", "single-use invitation token test"],
  ["external-decline-token-ci-2026-xyz", "external signer decline integration test"],
  ["signature_invitation.viewed", "invitation view audit test"],
  ["bool_and(completed_at is not null)", "completed request timestamp test"],
  ["pactora-sign-consent-v1", "versioned consent persistence test"],
  ["resend_message_decline_001", "email provider acceptance persistence test"],
  ["http_429", "safe provider failure persistence test"],
  ["signature_invitation.email_sent", "email sent append-only audit test"],
  ["can_sign_now", "public signer readiness integration assertion"],
]) {
  if (!signatureTest.includes(contract)) errors.push("Signature integration suite: missing " + label + ".");
}

const publicSignaturePage = readFileSync(join(process.cwd(), "src", "app", "sign", "[token]", "page.tsx"), "utf8");
const publicSignatureAction = readFileSync(join(process.cwd(), "src", "app", "sign", "[token]", "actions.ts"), "utf8");
const signatureManagerAction = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "actions.ts"), "utf8");
const signatureManagerForm = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "signature-request-form.tsx"), "utf8");
for (const [source, contracts, label] of [
  [publicSignaturePage, [
    ["createSupabaseAdminClient", "server-only privileged storage access"],
    ["createSignedUrl", "short-lived private document URL"],
    ["checksum_sha256 !== invitation.document_sha256", "exact version checksum verification"],
    ["can_sign_now", "ordered signer waiting state"],
  ], "Public signing page"],
  [publicSignatureAction, [
    ["respond_to_signature_invitation", "public invitation decision RPC"],
    ["consent_accepted", "explicit consent submission"],
  ], "Public signing action"],
  [signatureManagerAction, [
    ["randomBytes(32)", "cryptographically random invitation tokens"],
    ["createHash(" + '"sha256"' + ")", "server-side token hashing"],
    ["invitation_token_hash", "digest-only database payload"],
    ["checksum_sha256: createHash", "checksum persistence for new uploads"],
    [".download(sourceVersion.storage_path)", "legacy document checksum backfill from private storage"],
    ["update({ checksum_sha256: digest })", "one-time checksum backfill write"],
    ["NEXT_PUBLIC_APP_URL", "canonical public invitation origin"],
    ["sendSignatureInvitationEmail", "transactional invitation email delivery"],
    ["record_signature_invitation_delivery", "persisted provider delivery evidence"],
  ], "Manager signature action"],
  [signatureManagerForm, [
    ["navigator.clipboard.writeText", "copyable one-time invitation links"],
    ["ordre obligatoire de signature", "ordered signer interface"],
    ["emailStatus", "per-invitation email delivery result"],
  ], "Manager signature form"],
]) {
  for (const [contract, description] of contracts) {
    if (!source.includes(contract)) errors.push(label + ": missing " + description + ".");
  }
}

const signatureProductDocs = readFileSync(join(process.cwd(), "docs", "product", "electronic-signatures.md"), "utf8").toLowerCase();
for (const [contract, label] of [
  ["les gestionnaires disposent désormais de contrôles", "documented manager lifecycle controls"],
  ["ancien lien cesse immédiatement de fonctionner", "documented old-token invalidation"],
  ["chaque renouvellement utilise une clé d'idempotence distincte", "documented unique delivery idempotency for rotated token"],
]) {
  if (!signatureProductDocs.includes(contract)) errors.push("Pactora Sign product documentation: missing " + label + ".");
}
const signatureLifecycleControls = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "signature-request-controls.tsx"), "utf8");
for (const [contract, label] of [
  ["cancelSignatureRequestAction", "manager cancellation action wiring"],
  ["renewSignatureInvitationAction", "manager invitation renewal action wiring"],
  ["Copier le nouveau lien", "one-time renewed link copy interface"],
  ["Annuler la demande", "request cancellation interface"],
]) {
  if (!signatureLifecycleControls.includes(contract)) errors.push("Signature lifecycle controls: missing " + label + ".");
}
for (const [contract, label] of [
  ["cancel_signature_request", "cancellation RPC invocation"],
  ["renew_signature_invitation", "invitation renewal RPC invocation"],
  ["randomBytes(32)", "cryptographically random replacement invitation"],
  ["invitation_token_hash", "hashed-only token persistence"],
]) {
  if (!signatureManagerAction.includes(contract)) errors.push("Manager signature actions: missing " + label + ".");
}
const signatureEvidenceRoute = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "files", "[documentId]", "signatures", "[requestId]", "evidence", "route.ts"), "utf8");
for (const [contract, label] of [
  ["auth.getUser()", "authenticated evidence export"],
  ["organization_memberships", "organization membership lookup"],
  ["[" + '"owner", "admin", "manager"' + "]", "manager-only evidence export"],
  ["sha256: request.document_sha256", "document snapshot digest in evidence dossier"],
  ["checksum_sha256 !== request.document_sha256", "evidence/version checksum consistency"],
  ['"signature_events"', "append-only event history export"],
  ["invitation_email_provider_id", "email provider receipt metadata"],
  ['"Cache-Control": "private, no-store, max-age=0"', "non-cacheable private evidence response"],
  ["Content-Disposition", "downloadable JSON dossier"],
]) {
  if (!signatureEvidenceRoute.includes(contract)) errors.push("Signature evidence export: missing " + label + ".");
}
const publicSignatureMetadata = publicSignaturePage;
if (!publicSignatureMetadata.includes('referrer: "no-referrer"') || !publicSignatureMetadata.includes("index: false")) {
  errors.push("Public signing page: invitation bearer token referrer and indexing protections are missing.");
}
const signEmailMigration = files.find((file) => file.startsWith("20261215000400_pactora_sign_invitation_email_delivery"));
if (!signEmailMigration) {
  errors.push("Missing Pactora Sign invitation email delivery migration (20261215000400).");
} else {
  const source = readFileSync(join(directory, signEmailMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["invitation_email_status", "persisted provider delivery status"],
    ["signature_invitation.email_sent", "email sent audit event"],
    ["signature_invitation.email_failed", "email failure audit event"],
    ["create or replace function public.record_signature_invitation_delivery", "manager-only delivery evidence RPC"],
    ["set search_path = pg_catalog, public", "pinned delivery RPC search path"],
    ["revoke all on function public.record_signature_invitation_delivery", "restricted delivery RPC execution"],
  ]) {
    if (!source.includes(contract)) errors.push(signEmailMigration + ": missing email delivery contract: " + label + ".");
  }
}
const resendAdapter = readFileSync(join(process.cwd(), "src", "lib", "email", "resend.ts"), "utf8");
for (const [contract, label] of [
  ["https://api.resend.com/emails", "official Resend email endpoint"],
  ['"Idempotency-Key"', "provider idempotency header"],
  ["process.env.RESEND_API_KEY", "server-only Resend API key"],
  ["process.env.PACTORA_FROM_EMAIL", "configurable sender identity"],
  ["deliveryAttemptId", "distinct idempotency key for renewed invitation delivery"],
  ["escapeHtml", "HTML-escaped invitation content"],
  ["status: \"not_configured\"", "safe no-provider fallback"],
]) {
  if (!resendAdapter.includes(contract)) errors.push("Resend adapter: missing " + label + ".");
}
const resendTest = readFileSync(join(process.cwd(), "src", "lib", "email", "resend.test.ts"), "utf8");
for (const [contract, label] of [
  ["stable idempotency key", "provider idempotency regression test"],
  ["uses a new idempotency key for each rotated invitation token", "renewed invitation idempotency regression test"],
  ["http_429", "provider rate-limit handling test"],
  ["network_error", "network failure handling test"],
  ["not_configured", "no-credentials fallback test"],
]) {
  if (!resendTest.includes(contract)) errors.push("Resend adapter tests: missing " + label + ".");
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and Pactora Sign security contracts.\n`);
}
