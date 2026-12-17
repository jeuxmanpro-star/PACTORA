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
    ["as $$", "valid dollar-quoted audit function body"],
    ["$$;", "valid dollar-quoted audit function terminator"],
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


const stampEvidenceFile = files.find((file) => file.startsWith("20261217000100_stamp_application_evidence"));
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

if (errors.length) {
  for (const error of errors) process.stderr.write(`ERROR: ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${files.length} migration files and scheduled reminder security contracts.\n`);
}


const evidenceTimelineMigration = files.find((file) => file.startsWith("20261217000200_document_evidence_timeline"));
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

const signatureEnvelopeMigration = files.find((file) => file.startsWith("20261217000300_signature_envelopes_and_public_signing"));
if (!signatureEnvelopeMigration) {
  errors.push("Missing Pactora Sign envelope lifecycle migration (20261217000300).");
} else {
  const source = readFileSync(join(directory, signatureEnvelopeMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.signature_envelopes", "tenant-scoped signature envelopes"],
    ["create table public.signature_participants", "one-time participant credentials"],
    ["create table public.signature_events", "append-only signature event ledger"],
    ["token_hash text not null unique", "unique token digest storage"],
    ["foreign key(document_version_id,organization_id)", "same-tenant immutable source version binding"],
    ["public.can_manage_org(target_organization_id)", "manager-only envelope lifecycle"],
    ["create or replace function public.get_public_signature_request", "token-scoped public request lookup"],
    ["create or replace function public.record_public_signature", "explicit public signature submission"],
    ["for update", "concurrency-safe single-use signing"],
    ["previous signers must complete first", "sequential signing enforcement"],
    ["signature_method='typed_name_and_explicit_consent'", "explicit recorded signing method"],
    ["create trigger signature_events_immutable", "immutable signature event ledger"],
    ["grant execute on function public.get_public_signature_request(text) to anon,authenticated", "anonymous token-only request lookup"],
    ["grant execute on function public.record_public_signature(text,text,text) to anon,authenticated", "anonymous token-only signing endpoint"],
  ]) {
    if (!source.includes(contract)) errors.push(signatureEnvelopeMigration + ": missing signature security contract: " + label + ".");
  }
}


const signaturePreviewMigration = files.find((file) => file.startsWith("20261217000400_signature_preview_gate"));
if (!signaturePreviewMigration) {
  errors.push("Missing token-scoped signer preview gate migration (20261217000400).");
} else {
  const source = readFileSync(join(directory, signaturePreviewMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create or replace function public.get_public_signature_preview", "token-scoped frozen-document preview authorization"],
    ["security definer", "privileged preview lookup"],
    ["for update", "serialized first-view transition"],
    ["participant.status='pending'", "first-view-only state transition"],
    ["signature_events(envelope_id,participant_id,event_type,metadata)", "immutable preview event"],
    ["version.mime_type<>'application/pdf'", "PDF-only signer preview"],
    ["revoke all on function public.get_public_signature_preview(text) from public,anon,authenticated", "no public preview path disclosure"],
    ["grant execute on function public.get_public_signature_preview(text) to service_role", "trusted server-only preview lookup"],
    ["participant.status<>'viewed'", "signature blocked until preview is recorded"],
    ["grant execute on function public.record_public_signature(text,text,text) to anon,authenticated", "token-scoped public signing remains available"],
  ]) {
    if (!source.includes(contract)) errors.push(signaturePreviewMigration + ": missing preview security contract: " + label + ".");
  }
}
const publicSignPage = readFileSync(join(process.cwd(), "src", "app", "sign", "[token]", "page.tsx"), "utf8");
for (const [contract, label] of [
  ["createSupabaseAdminClient()", "server-only privileged storage access"],
  ['rpc("get_public_signature_preview"', "token-scoped preview authorization"],
  ['.from("pactora-private-documents").createSignedUrl', "short-lived private PDF URL"],
  ["canSign={request.can_sign && Boolean(previewUrl)}", "signing disabled without successful preview"],
  ['referrerPolicy="no-referrer"', "no-referrer preview embedding"],
]) {
  if (!publicSignPage.includes(contract)) errors.push("Public signature page: missing " + label + ".");
}


const signatureTimelineMigration = files.find((file) => file.startsWith("20261217000500_signature_events_in_document_timeline"));
if (!signatureTimelineMigration) {
  errors.push("Missing Pactora Sign document timeline projection migration (20261217000500).");
} else {
  const source = readFileSync(join(directory, signatureTimelineMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["public.signature_events", "signature event projection"],
    ["public.signature_envelopes", "document-bound envelope join"],
    ["public.signature_participants", "participant attribution"],
    ["signature.' || se.event_type", "distinct signature event namespace"],
    ["e.document_id = target_document_id", "same-document timeline filtering"],
    ["public.can_manage_org(target_organization_id)", "manager-only timeline boundary"],
  ]) {
    if (!source.includes(contract)) errors.push(signatureTimelineMigration + ": missing signature timeline contract: " + label + ".");
  }
}

if (errors.length) {
  for (const error of errors) process.stderr.write("ERROR: " + error + "\\n");
  process.exitCode = 1;
}


const signatureCertificateMigration = files.find((file) => file.startsWith("20261217000600_signature_evidence_certificates"));
if (!signatureCertificateMigration) {
  errors.push("Missing immutable Pactora Sign evidence certificate migration (20261217000600).");
} else {
  const source = readFileSync(join(directory, signatureCertificateMigration), "utf8").toLowerCase();
  for (const [contract, label] of [
    ["create table public.signature_artifacts", "certificate artifact registry"],
    ["foreign key(envelope_id,organization_id)", "tenant-scoped envelope ownership"],
    ["unique(envelope_id,artifact_type)", "idempotent certificate identity"],
    ["signature_artifacts_path_shape", "tenant-scoped certificate storage path"],
    ["checksum_sha256 text not null", "certificate checksum"],
    ["source_checksum_sha256 text not null", "frozen source checksum"],
    ["public.can_manage_org(organization_id)", "manager-only artifact reads"],
    ["create trigger signature_artifacts_immutable", "immutable certificate records"],
    ["create trigger signature_artifact_certificate_event", "atomic certificate event projection"],
    ["after insert on public.signature_artifacts", "artifact and evidence event transaction"],
    ["'certificate_generated'", "certificate event in signature ledger"],
  ]) {
    if (!source.includes(contract)) errors.push(signatureCertificateMigration + ": missing certificate security contract: " + label + ".");
  }
}
const certificateAction = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "sign", "actions.ts"), "utf8");
for (const [contract, label] of [
  ["sourceHash !== version.checksum_sha256", "source PDF integrity re-verification"],
  ["createHash(\"sha256\").update(pdfBytes)", "certificate SHA-256 calculation"],
  ["status !== \"completed\"", "completed-envelope-only certificate generation"],
  ["signature_artifacts", "private artifact registry persistence"],
  ["pactora-private-documents", "private certificate storage"],
]) {
  if (!certificateAction.includes(contract)) errors.push("Certificate action: missing " + label + ".");
}
const certificateRoute = readFileSync(join(process.cwd(), "src", "app", "app", "[organizationId]", "sign", "[envelopeId]", "certificate", "route.ts"), "utf8");
for (const [contract, label] of [
  ["membership?.status !== \"active\"", "active membership check"],
  ["createHash(\"sha256\")", "download-time checksum verification"],
  ["Cache-Control", "private no-store download"],
]) {
  if (!certificateRoute.includes(contract)) errors.push("Certificate download route: missing " + label + ".");
}
