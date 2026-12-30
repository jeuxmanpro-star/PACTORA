"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { contactSchema } from "@/lib/commercial";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface ContactActionState { error?: string; success?: string; }

const contactFormSchema = z.object({
  organizationId: z.string().uuid(),
  contact: contactSchema,
});

function readContact(formData: FormData) {
  return {
    kind: formData.get("kind"),
    displayName: formData.get("displayName"),
    email: formData.get("email") || undefined,
    phone: formData.get("phone") || undefined,
    taxIdentifier: formData.get("taxIdentifier") || undefined,
    address: formData.get("address") || undefined,
    notes: formData.get("notes") || undefined,
  };
}

async function getAuthenticatedClient() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { error: "Votre session a expiré. Reconnectez-vous." as const };
  return { supabase };
}

export async function createContactAction(_previous: ContactActionState, formData: FormData): Promise<ContactActionState> {
  const parsed = contactFormSchema.safeParse({
    organizationId: formData.get("organizationId"),
    contact: readContact(formData),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations du contact." };

  const auth = await getAuthenticatedClient();
  if ("error" in auth) return { error: auth.error };
  const { error } = await auth.supabase.from("business_contacts").insert({
    organization_id: parsed.data.organizationId,
    kind: parsed.data.contact.kind,
    display_name: parsed.data.contact.displayName,
    email: parsed.data.contact.email || null,
    phone: parsed.data.contact.phone || null,
    tax_identifier: parsed.data.contact.taxIdentifier || null,
    address: parsed.data.contact.address || null,
    notes: parsed.data.contact.notes || null,
    created_by: (await auth.supabase.auth.getUser()).data.user!.id,
  });
  if (error) return { error: error.code === "42501" ? "Vous n'avez pas accès à cette organisation." : "Le contact n'a pas pu être enregistré." };
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Contact enregistré." };
}

const contactIdentitySchema = z.object({
  organizationId: z.string().uuid(),
  contactId: z.string().uuid(),
});

export async function updateContactAction(_previous: ContactActionState, formData: FormData): Promise<ContactActionState> {
  const parsed = contactFormSchema.extend({ contactId: z.string().uuid() }).safeParse({
    organizationId: formData.get("organizationId"),
    contactId: formData.get("contactId"),
    contact: readContact(formData),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations du contact." };

  const auth = await getAuthenticatedClient();
  if ("error" in auth) return { error: auth.error };
  const { data, error } = await auth.supabase.from("business_contacts").update({
    kind: parsed.data.contact.kind,
    display_name: parsed.data.contact.displayName,
    email: parsed.data.contact.email || null,
    phone: parsed.data.contact.phone || null,
    tax_identifier: parsed.data.contact.taxIdentifier || null,
    address: parsed.data.contact.address || null,
    notes: parsed.data.contact.notes || null,
  }).eq("id", parsed.data.contactId)
    .eq("organization_id", parsed.data.organizationId)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { error: error.code === "42501" ? "Vous n'avez pas les droits nécessaires pour modifier ce contact." : "Les modifications n'ont pas pu être enregistrées." };
  if (!data) return { error: "Ce contact est introuvable ou vous n'avez pas les droits nécessaires." };
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Modifications enregistrées." };
}

export async function archiveContactAction(_previous: ContactActionState, formData: FormData): Promise<ContactActionState> {
  const parsed = contactIdentitySchema.safeParse({
    organizationId: formData.get("organizationId"),
    contactId: formData.get("contactId"),
  });
  if (!parsed.success) return { error: "La demande d'archivage est invalide." };

  const auth = await getAuthenticatedClient();
  if ("error" in auth) return { error: auth.error };
  const { data, error } = await auth.supabase.from("business_contacts")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", parsed.data.contactId)
    .eq("organization_id", parsed.data.organizationId)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { error: error.code === "42501" ? "Vous n'avez pas les droits nécessaires pour archiver ce contact." : "Le contact n'a pas pu être archivé." };
  if (!data) return { error: "Ce contact est introuvable ou déjà archivé." };
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Contact archivé." };
}
