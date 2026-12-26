"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  ACCOUNTING_MAPPING_KEYS,
  parseAccountingFilters,
  parseCustomAccountForm,
  parseManualJournalForm,
  parseReversalForm,
} from "@/lib/accounting";

async function authorizeManager(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    redirect("/app");
  }
  return supabase;
}

function accountingRedirect(
  organizationId: string,
  params: Record<string, string>,
  rawCurrency?: string,
): never {
  const baseCurrency = rawCurrency && /^[A-Z]{3}$/i.test(rawCurrency) ? rawCurrency.toUpperCase() : undefined;
  const filters = parseAccountingFilters({ currency: baseCurrency }, baseCurrency ?? "XOF");
  const search = new URLSearchParams();
  if (baseCurrency) search.set("currency", filters.currency);
  for (const [key, value] of Object.entries(params)) search.set(key, value);
  redirect(`/app/${encodeURIComponent(organizationId)}/accounting?${search.toString()}`);
}

export async function saveAccountingMapping(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  const mappingKey = String(formData.get("mappingKey") ?? "");
  const accountId = String(formData.get("accountId") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !(ACCOUNTING_MAPPING_KEYS as readonly string[]).includes(mappingKey) || !/^[0-9a-f-]{36}$/i.test(accountId)) {
    accountingRedirect(organizationId, { error: "invalid" }, currency);
  }
  const supabase = await authorizeManager(organizationId);
  const { error } = await supabase.rpc("set_accounting_account_mapping", {
    target_organization_id: organizationId,
    target_mapping_key: mappingKey,
    target_account_id: accountId,
  });
  if (error) accountingRedirect(organizationId, { error: "mapping" }, currency);
  revalidatePath(`/app/${organizationId}/accounting`);
  accountingRedirect(organizationId, { saved: "1" }, currency);
}

export async function processPendingAccounting(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) redirect("/app");
  const supabase = await authorizeManager(organizationId);
  const { data, error } = await supabase.rpc("process_pending_accounting_postings", {
    target_organization_id: organizationId,
    target_limit: 200,
  });
  if (error) accountingRedirect(organizationId, { error: "process" }, currency);
  revalidatePath(`/app/${organizationId}/accounting`);
  const count = typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : 0;
  accountingRedirect(organizationId, { processed: String(count) }, currency);
}

export async function installSyscohadaChart(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) redirect("/app");
  const supabase = await authorizeManager(organizationId);
  const { data, error } = await supabase.rpc("install_syscohada_chart", {
    target_organization_id: organizationId,
  });
  if (error) accountingRedirect(organizationId, { error: "chart" }, currency);
  revalidatePath(`/app/${organizationId}/accounting`);
  const count = typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : null;
  accountingRedirect(organizationId, count !== null ? { installed: String(count) } : { installed: "1" }, currency);
}

export async function createCustomAccountingAccount(formData: FormData) {
  const parsed = parseCustomAccountForm(formData);
  const rawOrg = String(formData.get("organizationId") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (!parsed.ok) accountingRedirect(rawOrg, { error: "account" }, currency);
  const value = parsed.value;
  const supabase = await authorizeManager(value.organizationId);
  const { error } = await supabase.rpc("create_accounting_account", {
    target_organization_id: value.organizationId,
    target_code: value.code,
    target_name: value.name,
    target_class: value.accountClass,
    target_type: value.type,
    target_normal_side: value.normalSide,
    target_parent_id: null,
    target_is_postable: true,
  });
  if (error) accountingRedirect(value.organizationId, { error: "account" }, currency);
  revalidatePath(`/app/${value.organizationId}/accounting`);
  accountingRedirect(value.organizationId, { accountCreated: "1" }, currency);
}

export async function postManualAccountingJournal(formData: FormData) {
  const parsed = parseManualJournalForm(formData);
  const rawOrg = String(formData.get("organizationId") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (!parsed.ok) {
    accountingRedirect(rawOrg, { error: parsed.reason === "unbalanced" ? "journalUnbalanced" : "journal" }, currency);
  }
  const value = parsed.value;
  const supabase = await authorizeManager(value.organizationId);
  const { error } = await supabase.rpc("post_accounting_journal", {
    target_organization_id: value.organizationId,
    target_entry_date: value.entryDate,
    target_currency: value.currency,
    target_description: value.description,
    target_lines: value.lines,
    target_idempotency_key: value.idempotencyKey,
    target_source_type: "manual",
    target_source_id: null,
  });
  if (error) accountingRedirect(value.organizationId, { error: "journal" }, value.currency);
  revalidatePath(`/app/${value.organizationId}/accounting`);
  accountingRedirect(value.organizationId, { posted: "1" }, value.currency);
}

export async function reverseAccountingJournalEntry(formData: FormData) {
  const parsed = parseReversalForm(formData);
  const rawOrg = String(formData.get("organizationId") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (!parsed.ok) accountingRedirect(rawOrg, { error: "reversal" }, currency);
  const value = parsed.value;
  const supabase = await authorizeManager(value.organizationId);
  const { error } = await supabase.rpc("reverse_accounting_journal", {
    target_organization_id: value.organizationId,
    target_journal_id: value.journalId,
    target_entry_date: value.entryDate,
    target_reason: value.reason,
  });
  if (error) accountingRedirect(value.organizationId, { error: "reversal" }, currency);
  revalidatePath(`/app/${value.organizationId}/accounting`);
  accountingRedirect(value.organizationId, { reversed: "1" }, currency);
}
