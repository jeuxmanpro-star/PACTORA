"use server";

import { revalidatePath } from "next/cache";
import { createHash, randomUUID } from "node:crypto";
import { expenseEvidenceExtension, isSupportedExpenseEvidence, sanitizeExpenseEvidenceFilename } from "@/lib/expense-evidence";


export async function uploadExpenseEvidenceAction(
  _previous: ExpenseActionState,
  formData: FormData,
): Promise<ExpenseActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(),
    expenseId: z.string().uuid(),
  }).safeParse({
    organizationId: formData.get("organizationId"),
    expenseId: formData.get("expenseId"),
  });
  if (!parsed.success) return { error: "Référence de dépense invalide." };

  const file = formData.get("evidence");
  if (!(file instanceof File) || file.size < 1 || file.size > 6 * 1024 * 1024) {
    return { error: "Choisissez un fichier JPG, PNG, WebP ou PDF de 6 Mo maximum." };
  }
  const mime = file.type;
  const validationBytes = new Uint8Array(await file.arrayBuffer());
  if (!isSupportedExpenseEvidence(mime, validationBytes)) {
    return { error: "Format non accepté ou contenu de fichier invalide. Utilisez JPG, PNG, WebP ou PDF." };
  }

  let context;
  try { context = await getAuthenticatedClient(); }
  catch { return { error: "Service de données momentanément indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };

  const { data: expense, error: expenseError } = await context.supabase
    .from("expenses")
    .select("id,status")
    .eq("id", parsed.data.expenseId)
    .eq("organization_id", parsed.data.organizationId)
    .is("archived_at", null)
    .maybeSingle();
  if (expenseError || !expense || expense.status === "void") {
    return { error: "Cette dépense est introuvable ou ne peut plus recevoir de justificatif." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isSupportedExpenseEvidence(mime, bytes)) {
    return { error: "Le contenu du fichier ne correspond pas à son format déclaré." };
  }
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const extension = expenseEvidenceExtension(mime);
  const storagePath = parsed.data.organizationId + "/" + parsed.data.expenseId + "/" + randomUUID() + "." + extension;
  const safeFilename = sanitizeExpenseEvidenceFilename(file.name, extension);

  const { error: uploadError } = await context.supabase.storage
    .from("pactora-expense-evidence")
    .upload(storagePath, bytes, { contentType: mime, cacheControl: "60", upsert: false });
  if (uploadError) return { error: "Le justificatif n'a pas pu être téléversé. Vérifiez vos droits et réessayez." };

  const { error: registerError } = await context.supabase.rpc("register_expense_attachment", {
    target_organization_id: parsed.data.organizationId,
    target_expense_id: parsed.data.expenseId,
    target_storage_path: storagePath,
    target_original_filename: safeFilename,
    target_mime_type: mime,
    target_byte_size: file.size,
    target_checksum_sha256: checksum,
  });
  if (registerError) {
    await context.supabase.storage.from("pactora-expense-evidence").remove([storagePath]).catch(() => undefined);
    if (registerError.code === "42501") return { error: "Votre rôle ne permet pas d'ajouter un justificatif." };
    return { error: "Le fichier a été envoyé mais son inscription sécurisée a échoué. L'envoi temporaire a été nettoyé ; réessayez." };
  }

  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + parsed.data.expenseId);
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  return { success: "Justificatif ajouté. L'original est conservé dans le coffre privé avec son empreinte SHA-256." };
}

import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const categories = ["rent", "utilities", "payroll", "transport", "supplies", "equipment", "marketing", "telecom", "taxes", "insurance", "maintenance", "professional_services", "bank_fees", "other"] as const;
const lineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.number().positive().max(1_000_000),
  unit_price_minor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  tax_rate: z.number().min(0).max(100),
});
const createSchema = z.object({
  organizationId: z.string().uuid(),
  supplierContactId: z.string().uuid().nullable(),
  category: z.enum(categories),
  description: z.string().trim().min(2).max(240),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  notes: z.string().trim().max(5000).nullable(),
  lines: z.array(lineSchema).min(1).max(100),
}).superRefine((value, ctx) => {
  if (value.dueDate && value.dueDate < value.issueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "L'échéance ne peut pas précéder la date de dépense." });
  }
});

export type ExpenseActionState = { error?: string; success?: string; expenseId?: string };

async function getAuthenticatedClient() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

export async function createExpenseAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  let lines: unknown;
  try { lines = JSON.parse(String(formData.get("lines") ?? "[]")); }
  catch { return { error: "Les lignes de dépense sont invalides." }; }
  const parsed = createSchema.safeParse({
    organizationId: formData.get("organizationId"),
    supplierContactId: formData.get("supplierContactId") || null,
    category: formData.get("category"),
    description: formData.get("description"),
    issueDate: formData.get("issueDate"),
    dueDate: formData.get("dueDate") || null,
    currency: formData.get("currency"),
    notes: formData.get("notes") || null,
    lines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations de la dépense." };

  const sourceEvidenceValue = formData.get("sourceEvidence");
  const sourceEvidence = sourceEvidenceValue instanceof File && sourceEvidenceValue.size > 0 ? sourceEvidenceValue : null;
  if (sourceEvidenceValue !== null && !(sourceEvidenceValue instanceof File)) {
    return { error: "Le justificatif sélectionné est invalide." };
  }
  if (sourceEvidence && (sourceEvidence.size > 6 * 1024 * 1024
    || !isSupportedExpenseEvidence(sourceEvidence.type, new Uint8Array(await sourceEvidence.arrayBuffer())))) {
    return { error: "Le justificatif doit être un JPG, PNG, WebP ou PDF valide de 6 Mo maximum." };
  }

  let context;
  try { context = await getAuthenticatedClient(); }
  catch { return { error: "Le service de données est momentanément indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await context.supabase.rpc("create_expense_with_lines", {
    target_organization_id: parsed.data.organizationId,
    target_supplier_contact_id: parsed.data.supplierContactId,
    target_category: parsed.data.category,
    target_description: parsed.data.description,
    target_issue_date: parsed.data.issueDate,
    target_due_date: parsed.data.dueDate,
    target_currency: parsed.data.currency,
    target_notes: parsed.data.notes,
    target_lines: parsed.data.lines,
  });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de créer une dépense." };
    if (error.code === "23514") return { error: "La dépense est invalide. Vérifiez le fournisseur, les montants et les lignes." };
    return { error: "La dépense n'a pas pu être enregistrée." };
  }
  const expenseId = String(data);
  let success = "Dépense enregistrée en brouillon.";
  if (sourceEvidence) {
    const mime = sourceEvidence.type;
    const bytes = new Uint8Array(await sourceEvidence.arrayBuffer());
    const checksum = createHash("sha256").update(bytes).digest("hex");
    const extension = expenseEvidenceExtension(mime);
    const storagePath = parsed.data.organizationId + "/" + expenseId + "/" + randomUUID() + "." + extension;
    const filename = sanitizeExpenseEvidenceFilename(sourceEvidence.name, extension);
    const { error: uploadError } = await context.supabase.storage.from("pactora-expense-evidence")
      .upload(storagePath, bytes, { contentType: mime, cacheControl: "60", upsert: false });
    if (uploadError) {
      success += " La dépense existe, mais le justificatif n'a pas pu être conservé. Ajoutez-le depuis sa fiche.";
    } else {
      const { error: registerError } = await context.supabase.rpc("register_expense_attachment", {
        target_organization_id: parsed.data.organizationId,
        target_expense_id: expenseId,
        target_storage_path: storagePath,
        target_original_filename: filename,
        target_mime_type: mime,
        target_byte_size: sourceEvidence.size,
        target_checksum_sha256: checksum,
      });
      if (registerError) {
        await context.supabase.storage.from("pactora-expense-evidence").remove([storagePath]).catch(() => undefined);
        success += " La dépense existe, mais l'inscription sécurisée du justificatif a échoué. Ajoutez-le depuis sa fiche.";
      } else {
        success += " Le justificatif original a été conservé dans le coffre privé avec son empreinte SHA-256.";
      }
    }
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + expenseId);
  revalidatePath("/app/" + parsed.data.organizationId);
  return { success, expenseId };
}

export async function approveExpenseAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  const parsed = z.object({ organizationId: z.string().uuid(), expenseId: z.string().uuid() }).safeParse({
    organizationId: formData.get("organizationId"), expenseId: formData.get("expenseId"),
  });
  if (!parsed.success) return { error: "Référence de dépense invalide." };
  let context;
  try { context = await getAuthenticatedClient(); } catch { return { error: "Service indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("approve_expense", {
    target_organization_id: parsed.data.organizationId, target_expense_id: parsed.data.expenseId,
  });
  if (error) {
    if (error.code === "42501") return { error: "Approbation refusée : un responsable différent de la personne ayant créé la dépense doit la valider." };
    if (error.code === "23514") return { error: "Cette dépense n'est pas éligible à l'approbation ou son total est nul." };
    return { error: "L'approbation a échoué." };
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + parsed.data.expenseId);
  return { success: "Dépense approuvée. Ses conditions financières sont maintenant verrouillées." };
}

const paymentSchema = z.object({
  organizationId: z.string().uuid(), expenseId: z.string().uuid(), accountId: z.string().uuid(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  paymentDate: z.iso.date(),
  method: z.enum(["cash", "bank_transfer", "mobile_money", "card", "cheque", "other"]),
  reference: z.string().trim().max(160).nullable(),
  notes: z.string().trim().max(2000).nullable(),
});
export async function recordExpensePaymentAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  const parsed = paymentSchema.safeParse({
    organizationId: formData.get("organizationId"), expenseId: formData.get("expenseId"), accountId: formData.get("accountId"),
    amountMinor: Number(formData.get("amountMinor")), paymentDate: formData.get("paymentDate"),
    method: formData.get("method"), reference: formData.get("reference") || null,
    notes: formData.get("notes") || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Données de paiement invalides." };
  let context;
  try { context = await getAuthenticatedClient(); } catch { return { error: "Service indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("record_expense_payment_with_account", {
    target_organization_id: parsed.data.organizationId, target_expense_id: parsed.data.expenseId,
    target_amount_minor: parsed.data.amountMinor, target_payment_date: parsed.data.paymentDate,
    target_account_id: parsed.data.accountId, target_method: parsed.data.method, target_reference: parsed.data.reference, target_notes: parsed.data.notes,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les responsables peuvent enregistrer un décaissement." };
    if (error.code === "23514") return { error: "Paiement refusé : vérifiez le statut de la dépense et le solde restant." };
    return { error: "Le décaissement n'a pas pu être enregistré." };
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + parsed.data.expenseId);
  revalidatePath("/app/" + parsed.data.organizationId + "/cash");
  return { success: "Décaissement enregistré et affecté au compte sélectionné." };
}

const supplierCreditAllocationSchema = z.object({
  organizationId: z.string().uuid(),
  expenseId: z.string().uuid(),
  creditNoteId: z.string().uuid(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

export async function applySupplierCreditNoteAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  const parsed = supplierCreditAllocationSchema.safeParse({
    organizationId: formData.get("organizationId"),
    expenseId: formData.get("expenseId"),
    creditNoteId: formData.get("creditNoteId"),
    amountMinor: Number(formData.get("amountMinor")),
  });
  if (!parsed.success) return { error: "Montant ou référence d'avoir invalide." };
  let context;
  try { context = await getAuthenticatedClient(); } catch { return { error: "Service indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("apply_supplier_credit_note", {
    target_organization_id: parsed.data.organizationId,
    target_credit_note_id: parsed.data.creditNoteId,
    target_expense_id: parsed.data.expenseId,
    target_amount_minor: parsed.data.amountMinor,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les responsables peuvent affecter un avoir fournisseur." };
    if (error.code === "23514") return { error: "Affectation refusée : vérifiez le fournisseur, la devise et les soldes disponibles." };
    return { error: "L'avoir n'a pas pu être affecté à cette dépense." };
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + parsed.data.expenseId);
  revalidatePath("/app/" + parsed.data.organizationId + "/procurement");
  return { success: "Avoir fournisseur affecté au solde de la dépense. Aucun mouvement de trésorerie n'a été créé." };
}
