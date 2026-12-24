export const FORM_FIELD_TYPES = ["text", "email", "phone", "url", "date", "number", "rating", "textarea", "single_choice", "multiple_choice"] as const;
export type FormFieldType = typeof FORM_FIELD_TYPES[number];
export type FormCondition = { fieldId: string; operator: "equals" | "not_equals" | "contains" | "answered"; value?: string };
export type FormPage = { id: string; title: string; description?: string; visibleWhen?: FormCondition };
export type FormField = { id: string; type: FormFieldType; label: string; required: boolean; options?: string[]; placeholder?: string; ratingMax?: number; pageId?: string; visibleWhen?: FormCondition };
export type OrganizationFormSchema = { version: 1; fields: FormField[]; pages?: FormPage[]; publicResults?: boolean };
const idPattern = /^[a-zA-Z0-9_-]{1,48}$/;
function validateCondition(value: unknown, ids: Set<string>): FormCondition | undefined | null {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const condition = value as Record<string, unknown>;
  if (typeof condition.fieldId !== "string" || !ids.has(condition.fieldId)) return null;
  if (!["equals", "not_equals", "contains", "answered"].includes(String(condition.operator))) return null;
  if (condition.operator !== "answered" && (typeof condition.value !== "string" || condition.value.length > 240)) return null;
  return { fieldId: condition.fieldId, operator: condition.operator as FormCondition["operator"], ...(typeof condition.value === "string" ? { value: condition.value } : {}) };
}
export function evaluateFormCondition(condition: FormCondition | undefined, answers: Record<string, string | string[]>): boolean {
  if (!condition) return true;
  const actual = answers[condition.fieldId];
  if (condition.operator === "answered") return Array.isArray(actual) ? actual.length > 0 : typeof actual === "string" && Boolean(actual.trim());
  if (Array.isArray(actual)) { if (condition.operator === "contains") return actual.includes(condition.value || ""); return condition.operator === "equals" ? actual.includes(condition.value || "") : !actual.includes(condition.value || ""); }
  const value = typeof actual === "string" ? actual : "";
  if (condition.operator === "equals") return value === condition.value;
  if (condition.operator === "not_equals") return value !== condition.value;
  return value.toLowerCase().includes((condition.value || "").toLowerCase());
}
export function getVisibleFormFields(schema: OrganizationFormSchema, answers: Record<string, string | string[]>) {
  const pages = schema.pages || [], visiblePages = new Set(pages.filter((page) => evaluateFormCondition(page.visibleWhen, answers)).map((page) => page.id));
  return schema.fields.filter((field) => (!field.pageId || visiblePages.has(field.pageId)) && evaluateFormCondition(field.visibleWhen, answers));
}
export function validateOrganizationFormSchema(value: unknown): OrganizationFormSchema | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const schema = value as { version?: unknown; fields?: unknown; pages?: unknown; publicResults?: unknown };
  if (schema.version !== 1 || !Array.isArray(schema.fields) || schema.fields.length > 50) return null;
  if (schema.pages !== undefined && (!Array.isArray(schema.pages) || schema.pages.length < 1 || schema.pages.length > 12)) return null;
  if (schema.publicResults !== undefined && typeof schema.publicResults !== "boolean") return null;
  const pageIds = new Set<string>(), pages: FormPage[] = [];
  for (const candidate of (schema.pages || []) as unknown[]) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
    const page = candidate as Record<string, unknown>;
    if (typeof page.id !== "string" || !idPattern.test(page.id) || pageIds.has(page.id)) return null;
    if (typeof page.title !== "string" || !page.title.trim() || page.title.length > 100) return null;
    if (page.description !== undefined && (typeof page.description !== "string" || page.description.length > 500)) return null;
    pageIds.add(page.id); pages.push({ id: page.id, title: page.title.trim(), ...(typeof page.description === "string" ? { description: page.description } : {}) });
  }
  const ids = new Set<string>(), fields: FormField[] = [];
  for (const candidate of schema.fields) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
    const field = candidate as Record<string, unknown>;
    if (typeof field.id !== "string" || !idPattern.test(field.id) || ids.has(field.id)) return null;
    if (typeof field.type !== "string" || !FORM_FIELD_TYPES.includes(field.type as FormFieldType)) return null;
    if (typeof field.label !== "string" || !field.label.trim() || field.label.length > 160 || typeof field.required !== "boolean") return null;
    if (field.pageId !== undefined && (typeof field.pageId !== "string" || !pageIds.has(field.pageId))) return null;
    const normalized: FormField = { id: field.id, type: field.type as FormFieldType, label: field.label.trim(), required: field.required };
    if (field.type === "rating") {
      const ratingMax = field.ratingMax === undefined ? 5 : field.ratingMax;
      if (!Number.isInteger(ratingMax) || Number(ratingMax) < 3 || Number(ratingMax) > 10) return null;
      normalized.ratingMax = Number(ratingMax);
    } else if (field.ratingMax !== undefined) return null;
    if (field.placeholder !== undefined) { if (typeof field.placeholder !== "string" || field.placeholder.length > 240) return null; normalized.placeholder = field.placeholder; }
    if (field.type === "single_choice" || field.type === "multiple_choice") {
      if (!Array.isArray(field.options) || field.options.length < 2 || field.options.length > 30 || field.options.some((option) => typeof option !== "string" || !option.trim() || option.length > 120)) return null;
      normalized.options = field.options.map((option) => (option as string).trim());
    } else if (field.options !== undefined) return null;
    if (typeof field.pageId === "string") normalized.pageId = field.pageId;
    ids.add(normalized.id); fields.push(normalized);
  }
  const seen = new Set<string>();
  for (const field of fields) {
    const condition = validateCondition((schema.fields as Record<string, unknown>[]).find((item) => item.id === field.id)?.visibleWhen, seen);
    if (condition === null) return null; if (condition) field.visibleWhen = condition; seen.add(field.id);
  }
  const normalizedPages = pages.map((page) => {
    const source = (schema.pages as Record<string, unknown>[] | undefined)?.find((item) => item.id === page.id), condition = validateCondition(source?.visibleWhen, seen);
    if (condition === null) return null; return condition ? { ...page, visibleWhen: condition } : page;
  });
  if (normalizedPages.some((page) => page === null)) return null;
  return { version: 1, fields, ...(pages.length ? { pages: normalizedPages as FormPage[] } : {}), ...(schema.publicResults === true ? { publicResults: true } : {}) };
}
export function validateOrganizationFormAnswers(schema: OrganizationFormSchema, answers: unknown): Record<string, string | string[]> | null {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
  const input = answers as Record<string, unknown>, allowed = new Set(schema.fields.map((field) => field.id));
  if (Object.keys(input).some((key) => !allowed.has(key))) return null;
  const visible = new Set(getVisibleFormFields(schema, input as Record<string, string | string[]>).map((field) => field.id)), output: Record<string, string | string[]> = {};
  for (const field of schema.fields) {
    if (!visible.has(field.id)) continue;
    const value = input[field.id];
    if (value === undefined || value === null || value === "") { if (field.required) return null; continue; }
    if (field.type === "multiple_choice") {
      if (!Array.isArray(value) || (field.required && value.length === 0) || value.some((item) => typeof item !== "string" || !field.options?.includes(item))) return null;
      output[field.id] = value as string[]; continue;
    }
    if (typeof value !== "string" || value.length > 10000) return null;
    if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
    if (field.type === "phone" && (!/^[+0-9().\\-\\s]{6,32}$/.test(value) || value.replace(/\\D/g, "").length < 6)) return null;
    if (field.type === "url") {
      try { const url = new URL(value); if (url.protocol !== "https:" && url.protocol !== "http:") return null; }
      catch { return null; }
    }
    if (field.type === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) return null;
    if (field.type === "rating" && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > (field.ratingMax || 5))) return null;
    if (field.type === "number" && (value.trim() === "" || !Number.isFinite(Number(value)))) return null;
    if (field.type === "single_choice" && !field.options?.includes(value)) return null;
    output[field.id] = value;
  }
  return output;
}
export function createPublicFormSlug(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
