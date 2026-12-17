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
  const openings = source.match(/\b(?:as|do)\s+\$\$/gi) ?? [];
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


const personalVaultMigration = files.find((file) => file.startsWith("20261215001600_personal_document_vault"));
if (!personalVaultMigration) {
  errors.push("Missing isolated personal document vault migration (20261215001600).");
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

const personalVaultIntegrityMigration = files.find((file) => file.startsWith("20261215001700_harden_personal_document_version_integrity"));
if (!personalVaultIntegrityMigration) {
  errors.push("Missing server-only personal version integrity migration (20261215001700).");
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

const personalExpiryMigration = files.find((file) => file.startsWith("20261215001800_personal_document_expiry_reminders"));
if (!personalExpiryMigration) {
  errors.push("Missing personal document expiry reminder migration (20261215001800).");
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
if (!personalReminderCron.includes('rpc(\n    "process_personal_document_expiry_reminders"')) {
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
const workflowSource = readFileSync(join(process.cwd(), ".github", "workflows", "ci.yml"), "utf8");
if (!workflowSource.includes('"feature/**"') || !workflowSource.includes('"arena/**"')) {
  errors.push("CI must run on feature and arena branch pushes so stacked feature PRs receive quality gates.");
}

const personalVaultTests = readFileSync(
  join(process.cwd(), "src", "lib", "personal-document.test.ts"),
  "utf8",
);
for (const contract of ["rejects path traversal", "accepts only the declared personal categories", "validates bounded titles"]) {
  if (!personalVaultTests.includes(contract)) errors.push("Personal vault unit tests: missing " + contract + ".");
}



const personalSharingMigration = files.find((file) => file.startsWith("20261215001900_personal_document_secure_sharing"));
if (!personalSharingMigration) {
  errors.push("Missing revocable personal document sharing migration (20261215001900).");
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


const personalDeletionMigration = files.find((file) => file.startsWith("20261216000200_personal_document_retention_and_deletion"));
if (!personalDeletionMigration) {
  errors.push("Missing personal document retention and permanent deletion migration (20261216000200).");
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


const integrityMigration = files.find((file) => file.startsWith("20261216000300_personal_document_integrity_checks"));
if (!integrityMigration) {
  errors.push("Missing personal document integrity verification migration (20261216000300).");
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

const recycleBinMigration = files.find((file) => file.startsWith("20261216000400_personal_document_recycle_bin"));
if (!recycleBinMigration) {
  errors.push("Missing personal document recycle-bin migration (20261216000400).");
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
if (!personalPurgeVercelConfig.crons?.some((cron) => cron.path === "/api/cron/personal-document-purge" && cron.schedule === "43 3 * * *")) {
  errors.push("Vercel cron: missing daily personal document purge schedule.");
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


const personalMetadataMigration = files.find((file) => file.startsWith("20261216000500_personal_document_metadata_permissions"));
if (!personalMetadataMigration) {
  errors.push("Missing personal document metadata permissions migration (20261216000500).");
} else {
  const source = readFileSync(join(directory, personalMetadataMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["revoke update on public.personal_documents from authenticated", "remove broad authenticated UPDATE privilege"],
    ["grant update (title, category, description, expires_on, status, archived_at)", "grant only editable metadata and lifecycle columns"],
    ["has_column_privilege('authenticated','public.personal_documents','owner_user_id','update')", "owner identity privilege assertion"],
    ["has_column_privilege('authenticated','public.personal_documents','purge_after','update')", "retention metadata privilege assertion"],
  ]) {
    if (!source.includes(contract)) errors.push(personalMetadataMigration + ": missing " + label + ".");
  }
}
const personalMetadataAction = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "actions.ts"), "utf8");
for (const contract of [
  "updatePersonalDocumentMetadataAction", 'auth.getUser()', '.eq("owner_user_id", auth.user.id)',
  '.in("status", ["active", "archived"])', "personalDocumentTitleSchema",
  "personalDocumentCategorySchema", "personalDocumentDescriptionSchema", "personalDocumentExpirySchema",
]) {
  if (!personalMetadataAction.includes(contract)) errors.push("Personal document metadata action: missing " + contract + ".");
}
const personalDocumentBrowser = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "document-list.tsx"),
  "utf8",
);
for (const [contract, label] of [
  ["useState", "interactive filter state"],
  ["toLocaleLowerCase", "case-insensitive title/category search"],
  ["categoryLabels", "category filtering"],
  ['type ExpiryFilter = "all" | "expiring" | "expired" | "no-date"', "expiration filters"],
  ['type SortOrder = "recent" | "oldest" | "title"', "stable sort choices"],
  ["aria-live=\"polite\"", "announced result count"],
  ["Réinitialiser", "filter reset"],
]) {
  if (!personalDocumentBrowser.includes(contract)) errors.push("Personal document browser: missing " + label + ".");
}
const personalVaultPage = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "page.tsx"),
  "utf8",
);
for (const contract of [
  '<PersonalDocumentList documents={documents} mode="active" savedViews={savedViews ?? []} />',
  '<PersonalDocumentList documents={archived} mode="archived" savedViews={savedViews ?? []} />',
]) {
  if (!personalVaultPage.includes(contract)) errors.push("Personal vault page: missing searchable list integration " + contract + ".");
}

const personalOrganizationMigration = files.find((file) => file.startsWith("20261217000100_personal_document_folders_and_tags"));
if (!personalOrganizationMigration) {
  errors.push("Missing private personal document folders and tags migration (20261217000100).");
} else {
  const source = readFileSync(join(directory, personalOrganizationMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["create table public.personal_document_folders", "owner-scoped private folders"],
    ["create table public.personal_document_tags", "owner-scoped custom tags"],
    ["create table public.personal_document_tag_assignments", "many-to-many document tag assignments"],
    ["create or replace function public.organize_personal_document", "atomic owner-verified document organization RPC"],
    ["cardinality(p_tag_ids) > 20", "bounded tag assignment count"],
    ["personal folder belongs to another owner", "cross-owner folder assignment rejection"],
    ["personal tag assignment crosses owner boundary", "cross-owner tag assignment rejection"],
    ["revoke update(folder_id) on public.personal_documents from authenticated", "folder changes restricted to guarded RPC"],
  ]) {
    if (!source.includes(contract)) errors.push(personalOrganizationMigration + ": missing organization security contract: " + label + ".");
  }
}
const personalOrganizationPanel = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "organization-panel.tsx"),
  "utf8",
);
for (const contract of ["createPersonalFolderAction", "createPersonalTagAction", "organizePersonalDocumentAction", 'name="tagIds"', "Enregistrer le classement"]) {
  if (!personalOrganizationPanel.includes(contract)) errors.push("Personal organization UI: missing " + contract + ".");
}
const personalOrganizationPage = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "organize", "page.tsx"),
  "utf8",
);
if (!personalOrganizationPage.includes("personal_document_tag_assignments") || !personalOrganizationPage.includes("PersonalOrganizationPanel")) {
  errors.push("Personal organization page: missing owner-scoped folder/tag/document data integration.");
}
const personalOrganizationActions = readFileSync(
  join(process.cwd(), "src", "app", "app", "personal", "actions.ts"),
  "utf8",
);
for (const contract of ["createPersonalFolderAction", "createPersonalTagAction", 'rpc("organize_personal_document"', "p_tag_ids: [...new Set(tagIds.data)]"]) {
  if (!personalOrganizationActions.includes(contract)) errors.push("Personal organization actions: missing " + contract + ".");
}


const savedViewsMigration = files.find((file) => file.startsWith("20261217000200_personal_saved_views_and_bulk_lifecycle"));
if (!savedViewsMigration) {
  errors.push("Missing saved personal document views and bulk lifecycle migration (20261217000200).");
} else {
  const source = readFileSync(join(directory, savedViewsMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["create table public.personal_document_saved_views", "owner-scoped saved views"],
    ["jsonb_typeof(filters) = 'object'", "structured saved filter object"],
    ["pg_column_size(filters) <= 4096", "bounded saved filter payload"],
    ["filters - array['query','category','expiry','sort'] = '{}'::jsonb", "allowlisted saved filter keys"],
    ["create or replace function public.bulk_update_personal_document_lifecycle", "atomic bulk lifecycle RPC"],
    ["cardinality(p_document_ids) > 100", "bounded bulk operation size"],
    ["pg_advisory_xact_lock", "concurrent saved-view quota serialization"],
    ["create constraint trigger personal_saved_view_limit_guard", "deferred database saved-view quota enforcement"],
    ["at most 20 saved views are allowed per list", "hard database saved-view quota"],
    ["p_intent is null or p_intent not in", "null bulk intent rejection"],
    ["for update", "row locks during bulk lifecycle transition"],
    ["revoke all on function public.bulk_update_personal_document_lifecycle(uuid[],text) from public, anon", "bulk lifecycle RPC unavailable to public callers"],
  ]) {
    if (!source.includes(contract)) errors.push(savedViewsMigration + ": missing saved-view/bulk security contract: " + label + ".");
  }
}
const personalVaultActions = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "actions.ts"), "utf8");
for (const contract of [
  "savePersonalDocumentViewAction", "deletePersonalDocumentViewAction",
  "bulkUpdatePersonalDocumentLifecycleAction", 'rpc("bulk_update_personal_document_lifecycle"',
  "uniqueIds.length !== ids.data.length",
]) {
  if (!personalVaultActions.includes(contract)) errors.push("Personal saved-view/bulk actions: missing " + contract + ".");
}
for (const contract of [
  "personal_document_saved_views", "savedViews={savedViews ?? []}",
]) {
  if (!personalVaultPage.includes(contract)) errors.push("Personal vault page: missing saved-view integration " + contract + ".");
}
for (const contract of [
  "savePersonalDocumentViewAction", "bulkUpdatePersonalDocumentLifecycleAction",
  "selectionLimit = 100", "Enregistrer les filtres", 'aria-live="polite"',
]) {
  if (!personalDocumentBrowser.includes(contract)) errors.push("Personal document browser: missing saved-view/bulk UI " + contract + ".");
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and personal document security contracts.\\n`);
}


const personalOrganizationManagementMigration = files.find((file) => file.startsWith("20261217000300_personal_vault_organization_management"));
if (!personalOrganizationManagementMigration) {
  errors.push("Missing personal vault organization management migration (20261217000300).");
} else {
  const source = readFileSync(join(directory, personalOrganizationManagementMigration), "utf8").toLowerCase().replace(/\s+/g, " ");
  for (const [contract, label] of [
    ["create or replace function public.bulk_organize_personal_documents", "atomic bulk folder/tag organization RPC"],
    ["cardinality(p_document_ids) > 100", "bounded bulk organization batch"],
    ["cardinality(p_tag_ids) > 20", "bounded tag selection"],
    ["order by d.id", "stable row lock order"],
    ["for update", "document row locks"],
    ["nothing was changed", "all-or-nothing failure"],
    ["grant execute on function public.bulk_organize_personal_documents(uuid[],uuid,uuid[],boolean) to authenticated", "authenticated owner organization permission"],
    ["revoke all on function public.bulk_organize_personal_documents(uuid[],uuid,uuid[],boolean) from public, anon", "no public or anonymous organization access"],
  ]) {
    if (!source.includes(contract)) errors.push(personalOrganizationManagementMigration + ": missing organization management contract: " + label + ".");
  }
}
const personalOrganizationManagementActions = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "actions.ts"), "utf8");
for (const contract of [
  "managePersonalOrganizationItemAction", "bulkOrganizePersonalDocumentsAction",
  'rpc("bulk_organize_personal_documents"', '.eq("owner_user_id", auth.user.id)',
]) {
  if (!personalOrganizationManagementActions.includes(contract)) errors.push("Personal organization management actions: missing " + contract + ".");
}
const personalOrganizationManagementPanel = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "organization-panel.tsx"), "utf8");
for (const contract of [
  "managePersonalOrganizationItemAction", "bulkOrganizePersonalDocumentsAction",
  "selectedIds.length >= 100", "Supprimer", "Appliquer à la sélection",
]) {
  if (!personalOrganizationManagementPanel.includes(contract)) errors.push("Personal organization management UI: missing " + contract + ".");
}


const personalAnalyticsPage = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "analytics", "page.tsx"), "utf8");
for (const contract of [
  '.eq("owner_user_id", auth.user.id)',
  '.in("status", ["active", "archived", "trashed"])',
  'select("id,name")',
  'select("document_id,tag_id")',
  'PersonalVaultAnalyticsChart',
  'documentRows.length > 5000',
]) {
  if (!personalAnalyticsPage.includes(contract)) errors.push("Personal vault analytics: missing " + contract + ".");
}
const personalAnalyticsChart = readFileSync(join(process.cwd(), "src", "app", "app", "personal", "analytics-chart.tsx"), "utf8");
for (const contract of [
  'useState<"bar" | "line" | "donut">',
  'aria-pressed={style === "bar"}',
  'aria-pressed={style === "line"}',
  'aria-pressed={style === "donut"}',
  'keyof PersonalAnalyticsSeries',
  'aria-label="Style du graphique"',
]) {
  if (!personalAnalyticsChart.includes(contract)) errors.push("Personal analytics chart: missing " + contract + ".");
}
if (!personalVaultPage.includes('href="/app/personal/analytics"')) {
  errors.push("Personal vault navigation: missing analytics entry point.");
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\\n`);
  process.exitCode = 1;
}


const personalAnalyticsExportRoute = readFileSync(join(process.cwd(), "src", "app", "api", "personal", "analytics", "export", "route.ts"), "utf8");
for (const contract of [
  'await supabase.auth.getUser()',
  '.eq("owner_user_id", auth.user.id)',
  '.in("status", ["active", "archived", "trashed"])',
  'buildPersonalAnalyticsCsv',
  'isPersonalAnalyticsExportTruncated',
  "buildPersonalAnalyticsCsv",
  "isPersonalAnalyticsExportTruncated",
  'Cache-Control": "private, no-store, max-age=0"',
  'X-Pactora-Export-Limit',
  'range(0, 5000)',
]) {
  if (!personalAnalyticsExportRoute.includes(contract)) errors.push("Personal analytics CSV export: missing " + contract + ".");
}
if (!personalAnalyticsPage.includes('href="/api/personal/analytics/export"')) {
  errors.push("Personal analytics page: missing CSV export entry point.");
}

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\\n`);
  process.exitCode = 1;
}

const personalAnalyticsCsvTests = readFileSync(join(process.cwd(), "src", "lib", "personal-analytics-csv.test.ts"), "utf8");
for (const contract of [
  "spreadsheet formula prefix",
  "UTF-8 BOM, semicolon separators",
  "strict export boundary",
  "PERSONAL_ANALYTICS_EXPORT_LIMIT",
]) {
  if (!personalAnalyticsCsvTests.includes(contract)) errors.push("Personal analytics CSV tests: missing " + contract + ".");
}
if (errors.length) {
  for (const error of errors) process.stderr.write("ERROR: " + error + "\\n");
  process.exitCode = 1;
}
