"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface SaveSignaturePlacementsState {
  error?: string;
  success?: string;
}

const placementSchema = z.object({
  signerId: z.string().uuid(),
  assetId: z.string().uuid(),
  kind: z.enum(["signature", "stamp"]),
  pageNumber: z.number().int().min(1).max(1000),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
  rotationDegrees: z.number().int().min(0).max(359),
  required: z.boolean(),
}).refine((placement) => placement.x + placement.width <= 1
  && placement.y + placement.height <= 1, {
  message: "Chaque élément doit rester à l'intérieur de la page.",
});

export async function saveSignaturePlacementsAction(
  _previous: SaveSignaturePlacementsState,
  formData: FormData,
): Promise<SaveSignaturePlacementsState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const documentId = z.string().uuid().safeParse(formData.get("documentId"));
  const requestId = z.string().uuid().safeParse(formData.get("requestId"));
  if (!organizationId.success || !documentId.success || !requestId.success) {
    return { error: "Le dossier de signature est invalide." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("placements") ?? "[]"));
  } catch {
    return { error: "Les placements transmis ne sont pas un JSON valide." };
  }
  const parsed = z.array(placementSchema).min(1).max(100).safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les placements du document." };

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId.data)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les gestionnaires actifs peuvent positionner les signatures." };
  }

  const { data: request } = await supabase.from("signature_requests")
    .select("id,status,document_id")
    .eq("id", requestId.data)
    .eq("organization_id", organizationId.data)
    .eq("document_id", documentId.data)
    .maybeSingle();
  if (!request || request.status !== "pending") {
    return { error: "Les placements sont verrouillés dès qu'un signataire ouvre son invitation." };
  }

  const { data, error } = await supabase.rpc("replace_signature_placements", {
    target_request_id: requestId.data,
    target_placements: parsed.data.map((placement) => ({
      signer_id: placement.signerId,
      asset_id: placement.assetId,
      kind: placement.kind,
      page_number: placement.pageNumber,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      rotation_degrees: placement.rotationDegrees,
      required: placement.required,
    })),
  });
  if (error) {
    return { error: "Les placements n'ont pas été enregistrés. La demande a peut-être déjà été ouverte par un signataire." };
  }

  const { data: activatedCount, error: activationError } = await supabase.rpc("activate_signature_email_deliveries", {
    target_request_id: requestId.data,
  });

  revalidatePath(`/app/${organizationId.data}/signatures`);
  revalidatePath(`/app/${organizationId.data}/files/${documentId.data}`);
  revalidatePath(`/app/${organizationId.data}/files/${documentId.data}/signatures/${requestId.data}`);
  revalidatePath(`/app/${organizationId.data}/files/${documentId.data}/signatures/${requestId.data}/placements`);
  const emailStatus = activationError
    ? " La file d’e-mail n’a pas pu être activée ; vérifiez les migrations Pactora Sign."
    : Number(activatedCount) > 0
      ? " " + Number(activatedCount) + " invitation(s) sont maintenant prêtes à être envoyées."
      : "";
  return { success: `${Number(data)} placement(s) enregistré(s). Les champs sont verrouillables dès l’ouverture de l’invitation.${emailStatus}` };
}
