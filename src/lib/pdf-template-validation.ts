export const CUSTOM_TEMPLATE_MAX_BYTES = 256 * 1024;
export const CUSTOM_TEMPLATE_MAX_FIELDS = 300;

export function validateCustomPdfTemplate(value: unknown):
  | { valid: true; template: Record<string, unknown> }
  | { valid: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, message: "Modèle PDF invalide." };
  }
  const template = value as Record<string, unknown>;
  const basePdf = template.basePdf;
  const validBasePdf = typeof basePdf === "string"
    ? basePdf.length > 0
    : !!basePdf && typeof basePdf === "object" && !Array.isArray(basePdf);
  if (!validBasePdf || !Array.isArray(template.schemas) ||
      template.schemas.length < 1 || template.schemas.length > 100) {
    return { valid: false, message: "Le modèle doit contenir un format PDF et entre 1 et 100 pages." };
  }
  let fields = 0;
  for (const page of template.schemas) {
    if (!Array.isArray(page) || page.length > CUSTOM_TEMPLATE_MAX_FIELDS) {
      return { valid: false, message: "Une page contient trop de champs." };
    }
    for (const field of page) {
      if (!field || typeof field !== "object" || Array.isArray(field)) {
        return { valid: false, message: "Un champ du modèle est invalide." };
      }
      const schema = field as Record<string, unknown>;
      const position = schema.position;
      if (typeof schema.name !== "string" || schema.name.trim().length === 0 ||
          typeof schema.type !== "string" || !position || typeof position !== "object" || Array.isArray(position) ||
          typeof schema.width !== "number" || !Number.isFinite(schema.width) || schema.width <= 0 ||
          typeof schema.height !== "number" || !Number.isFinite(schema.height) || schema.height <= 0) {
        return { valid: false, message: "Un champ doit avoir un nom, un type, une position et des dimensions valides." };
      }
      const coordinates = position as Record<string, unknown>;
      if (typeof coordinates.x !== "number" || !Number.isFinite(coordinates.x) ||
          typeof coordinates.y !== "number" || !Number.isFinite(coordinates.y) ||
          coordinates.x < 0 || coordinates.y < 0 || schema.width > 1000 || schema.height > 1000) {
        return { valid: false, message: "La position ou les dimensions d’un champ sont invalides." };
      }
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
