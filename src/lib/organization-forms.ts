export const FORM_FIELD_TYPES = ["text", "email", "number", "textarea", "single_choice", "multiple_choice"] as const;
export type FormFieldType = typeof FORM_FIELD_TYPES[number];

export type FormField = {
  id: string;
  type: FormFieldType;
  label: string;
  required: boolean;
  options?: string[];
  placeholder?: string;
};

export type OrganizationFormSchema = { version: 1; fields: FormField[] };

const idPattern = /^[a-zA-Z0-9_-]{1,48}$/;

export function validateOrganizationFormSchema(value: unknown): OrganizationFormSchema | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const schema = value as { version?: unknown; fields?: unknown };
  if (schema.version !== 1 || !Array.isArray(schema.fields) || schema.fields.length > 50) return null;
  const ids = new Set<string>();
  const fields: FormField[] = [];
  for (const candidate of schema.fields) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
    const field = candidate as Record<string, unknown>;
    if (typeof field.id !== "string" || !idPattern.test(field.id) || ids.has(field.id)) return null;
    if (typeof field.type !== "string" || !FORM_FIELD_TYPES.includes(field.type as FormFieldType)) return null;
    if (typeof field.label !== "string" || !field.label.trim() || field.label.length > 160) return null;
    if (typeof field.required !== "boolean") return null;
    const normalized: FormField = {
      id: field.id,
      type: field.type as FormFieldType,
      label: field.label.trim(),
      required: field.required,
    };
    if (field.placeholder !== undefined) {
      if (typeof field.placeholder !== "string" || field.placeholder.length > 240) return null;
      normalized.placeholder = field.placeholder;
    }
    if (normalized.type === "single_choice" || normalized.type === "multiple_choice") {
      if (!Array.isArray(field.options) || field.options.length < 2 || field.options.length > 30 ||
          field.options.some((option) => typeof option !== "string" || !option.trim() || option.length > 120)) return null;
      normalized.options = field.options.map((option) => (option as string).trim());
    } else if (field.options !== undefined) return null;
    ids.add(normalized.id);
    fields.push(normalized);
  }
  return { version: 1, fields };
}

export function validateOrganizationFormAnswers(schema: OrganizationFormSchema, answers: unknown): Record<string, string | string[]> | null {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
  const input = answers as Record<string, unknown>;
  const allowed = new Set(schema.fields.map((field) => field.id));
  if (Object.keys(input).some((key) => !allowed.has(key))) return null;
  const output: Record<string, string | string[]> = {};
  for (const field of schema.fields) {
    const value = input[field.id];
    if (value === undefined || value === null || value === "") {
      if (field.required) return null;
      continue;
    }
    if (field.type === "multiple_choice") {
      if (!Array.isArray(value) || (field.required && value.length === 0) || value.some((item) => typeof item !== "string" || !field.options?.includes(item))) return null;
      output[field.id] = value as string[];
      continue;
    }
    if (typeof value !== "string" || value.length > 10000) return null;
    if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
    if (field.type === "number" && (value.trim() === "" || !Number.isFinite(Number(value)))) return null;
    if (field.type === "single_choice" && !field.options?.includes(value)) return null;
    output[field.id] = value;
  }
  return output;
}

export function createPublicFormSlug(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
