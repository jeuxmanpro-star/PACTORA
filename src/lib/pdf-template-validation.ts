export const CUSTOM_TEMPLATE_MAX_BYTES = 256 * 1024;
export const CUSTOM_TEMPLATE_MAX_FIELDS = 300;
const CUSTOM_TEMPLATE_MAX_STATIC_FIELDS = 50;
const ALLOWED_SCHEMA_TYPES = new Set(["text", "image", "signature", "qrcode", "table", "line", "rectangle", "ellipse"]);
const FIELD_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/;

type ValidationResult = { valid: true } | { valid: false; message: string };

function validateField(field: unknown, pageSize?: { width: number; height: number }): ValidationResult {
  if (!field || typeof field !== "object" || Array.isArray(field)) {
    return { valid: false, message: "Un champ du modèle est invalide." };
  }
  const schema = field as Record<string, unknown>;
  const position = schema.position;
  if (typeof schema.name !== "string" || !FIELD_NAME_PATTERN.test(schema.name) ||
      typeof schema.type !== "string" || !ALLOWED_SCHEMA_TYPES.has(schema.type) ||
      !position || typeof position !== "object" || Array.isArray(position) ||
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
  if (pageSize && (coordinates.x + schema.width > pageSize.width + 0.001 ||
      coordinates.y + schema.height > pageSize.height + 0.001)) {
    return { valid: false, message: "Un champ dépasse les limites de la page PDF." };
  }
  return { valid: true };
}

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

  const base = typeof basePdf === "object" ? basePdf as Record<string, unknown> : null;
  let pageSize: { width: number; height: number } | undefined;
  if (base && (base.width !== undefined || base.height !== undefined)) {
    if (typeof base.width !== "number" || !Number.isFinite(base.width) || base.width <= 0 || base.width > 2000 ||
        typeof base.height !== "number" || !Number.isFinite(base.height) || base.height <= 0 || base.height > 2000) {
      return { valid: false, message: "Les dimensions du format PDF sont invalides." };
    }
    pageSize = { width: base.width, height: base.height };
  }
  if (base?.padding !== undefined) {
    if (!Array.isArray(base.padding) || base.padding.length !== 4 ||
        base.padding.some((item) => typeof item !== "number" || !Number.isFinite(item) || item < 0) ||
        (pageSize && ((base.padding[1] as number) + (base.padding[3] as number) >= pageSize.width ||
          (base.padding[0] as number) + (base.padding[2] as number) >= pageSize.height))) {
      return { valid: false, message: "Les marges du format PDF sont invalides." };
    }
  }

  let fields = 0;
  for (const page of template.schemas) {
    if (!Array.isArray(page) || page.length > CUSTOM_TEMPLATE_MAX_FIELDS) {
      return { valid: false, message: "Une page contient trop de champs." };
    }
    const pageNames = new Set<string>();
    for (const field of page) {
      if (field && typeof field === "object" && !Array.isArray(field)) {
        const name = (field as Record<string, unknown>).name;
        if (typeof name === "string" && pageNames.has(name)) {
          return { valid: false, message: "Une page ne peut pas contenir deux champs portant le même nom." };
        }
        if (typeof name === "string") pageNames.add(name);
      }
      const result = validateField(field, pageSize);
      if (!result.valid) return result;
    }
    fields += page.length;
  }
  if (fields > CUSTOM_TEMPLATE_MAX_FIELDS) {
    return { valid: false, message: "Le modèle dépasse 300 champs." };
  }

  // pdfme's staticSchema is rendered on every generated page and is stored inside basePdf.
  // It is intentionally validated separately from editable page schemas.
  if (base && base.staticSchema !== undefined) {
    if (!Array.isArray(base.staticSchema) || base.staticSchema.length > CUSTOM_TEMPLATE_MAX_STATIC_FIELDS) {
      return { valid: false, message: "L’en-tête et le pied de page dépassent la limite de 50 éléments." };
    }
    const staticNames = new Set<string>();
    for (const field of base.staticSchema) {
      if (field && typeof field === "object" && !Array.isArray(field)) {
        const name = (field as Record<string, unknown>).name;
        if (typeof name === "string" && staticNames.has(name)) {
          return { valid: false, message: "Les éléments fixes ne peuvent pas partager le même nom." };
        }
        if (typeof name === "string") staticNames.add(name);
      }
      const result = validateField(field, pageSize);
      if (!result.valid) return result;
    }
  }

  let serialized: string;
  try { serialized = JSON.stringify(template); }
  catch { return { valid: false, message: "Le modèle ne peut pas être sérialisé." }; }
  if (new TextEncoder().encode(serialized).byteLength > CUSTOM_TEMPLATE_MAX_BYTES) {
    return { valid: false, message: "Le modèle dépasse la limite de 256 Ko." };
  }
  return { valid: true, template };
}
