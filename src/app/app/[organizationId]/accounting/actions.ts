"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const mappingKeys = ["customer_receivable","sales_revenue","output_tax","cash","bank","mobile_money","card_clearing"] as const;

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
  if (membership?.status !== "active" || !["owner","admin","manager"].includes(membership.role)) {
    redirect("/app");
  }
  return supabase;
}

export async function saveAccountingMapping(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  const mappingKey = String(formData.get("mappingKey") ?? "");
  const accountId = String(formData.get("accountId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !mappingKeys.includes(mappingKey as typeof mappingKeys[number]) || !/^[0-9a-f-]{36}$/i.test(accountId)) {
    redirect(`/app/${organizationId}/accounting?error=invalid`);
  }
  const supabase = await authorizeManager(organizationId);
  const { error } = await supabase.rpc("set_accounting_account_mapping", {
    target_organization_id: organizationId,
    target_mapping_key: mappingKey,
    target_account_id: accountId,
  });
  if (error) redirect(`/app/${organizationId}/accounting?error=mapping`);
  revalidatePath(`/app/${organizationId}/accounting`);
  redirect(`/app/${organizationId}/accounting?saved=1`);
}

export async function processPendingAccounting(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) redirect("/app");
  const supabase = await authorizeManager(organizationId);
  const { error } = await supabase.rpc("process_pending_accounting_postings", {
    target_organization_id: organizationId,
    target_limit: 200,
  });
  if (error) redirect(`/app/${organizationId}/accounting?error=process`);
  revalidatePath(`/app/${organizationId}/accounting`);
  redirect(`/app/${organizationId}/accounting?processed=1`);
}

export async function installSyscohadaChart(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) redirect("/app");
  const supabase = await authorizeManager(organizationId);
  const { error } = await supabase.rpc("install_syscohada_chart", {
    target_organization_id: organizationId,
  });
  if (error) redirect(`/app/${organizationId}/accounting?error=chart`);
  revalidatePath(`/app/${organizationId}/accounting`);
  redirect(`/app/${organizationId}/accounting?installed=1`);
}
