"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function startOrganizationTrialAction(formData: FormData): Promise<void> {
  const organizationId = String(formData.get("organizationId") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    redirect("/app?billing_error=invalid");
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect(`/app/${organizationId}/billing?billing_error=service`);
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { error } = await supabase.rpc("start_organization_trial", {
    target_organization_id: organizationId,
    target_plan_key: "team",
    target_trial_days: 14,
  });

  if (error) {
    const reason = error.code === "42501" ? "forbidden"
      : error.code === "23505" ? "already_used"
      : error.code === "23514" ? "not_eligible"
      : "unavailable";
    redirect(`/app/${organizationId}/billing?billing_error=${reason}`);
  }

  revalidatePath(`/app/${organizationId}`);
  revalidatePath(`/app/${organizationId}/billing`);
  redirect(`/app/${organizationId}/billing?billing_success=trial_started`);
}
