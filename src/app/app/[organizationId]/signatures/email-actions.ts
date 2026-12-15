"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const schema = z.object({
  organizationId: z.string().uuid(),
  deliveryId: z.string().uuid(),
});

export async function retrySignatureInvitationEmailAction(formData: FormData): Promise<void> {
  const parsed = schema.safeParse({
    organizationId: formData.get("organizationId"),
    deliveryId: formData.get("deliveryId"),
  });
  if (!parsed.success) return;

  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) return;

  const { error } = await supabase.rpc("retry_signature_email_delivery", {
    target_delivery_id: parsed.data.deliveryId,
  });
  if (!error) {
    revalidatePath(`/app/${parsed.data.organizationId}/signatures`);
  }
}

export async function resendSignatureInvitationEmailAction(formData: FormData): Promise<void> {
  const parsed = schema.safeParse({
    organizationId: formData.get("organizationId"),
    deliveryId: formData.get("deliveryId"),
  });
  if (!parsed.success) return;

  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) return;

  const { error } = await supabase.rpc("resend_signature_email_delivery", {
    target_delivery_id: parsed.data.deliveryId,
  });
  if (!error) revalidatePath(`/app/${parsed.data.organizationId}/signatures`);
}
