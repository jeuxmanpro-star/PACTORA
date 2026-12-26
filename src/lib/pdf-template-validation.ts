export const CUSTOM_TEMPLATE_MAX_BYTES = 256 * 1024;
export const CUSTOM_TEMPLATE_MAX_FIELDS = 300;

export function validateCustomPdfTemplate(value: unknown):
  | { valid: true; template: Record<string, unknown> }
  | { valid: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, message: "Modèle PDF invalide." };
  }
  const template = value as Record<string, unknown>;
  if (!("basePdf" in template) || !Array.isArray(template.schemas) ||
      template.schemas.length < 1 || template.schemas.length > 100) {
    return { valid: false, message: "Le modèle doit contenir un format PDF et entre 1 et 100 pages." };
  }
  let fields = 0;
  for (const page of template.schemas) {
    if (!Array.isArray(page) || page.length > CUSTOM_TEMPLATE_MAX_FIELDS) {
      return { valid: false, message: "Une page contient trop de champs." };
    }
    fields += page.length;
  }
  if (fields > CUSTOM_TEMPLATE_MAX_FIELDS) {
    return { valid: false, message: "Le modèle dépasse 300 champs." };
  }
  let serialized: string;
  try { serialized = JSON.stringify(template); }
  catch { return { valid: false, message: "Le modèle ne peut pas être sérialisé." }; }
  if (new TextEncoder().encode(serialized).byteLength > CUSTOM_TEMPLATE_MAX_BYTES) {
    return { valid: false, message: "Le modèle dépasse la limite de 256 Ko." };
  }
  return { valid: true, template };
}
