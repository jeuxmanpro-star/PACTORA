import { z } from "zod";

export const documentFolderSchema = z.string().trim().max(80).transform((value) => value || null);
export const documentReferenceSchema = z.string().trim().max(64).transform((value) => value || null);

export const documentTagsSchema = z.array(z.string().trim().min(1).max(32)).max(12).transform((values) => {
  const unique = new Map<string, string>();
  for (const value of values) {
    const key = value.toLocaleLowerCase("fr");
    if (!unique.has(key)) unique.set(key, value);
  }
  return [...unique.values()];
});

export function parseDocumentTags(value: string): string[] {
  return documentTagsSchema.parse(value.split(",").map((tag) => tag.trim()).filter(Boolean));
}

export function documentMatchesSearch(input: {
  title: string;
  documentType: string;
  folderName: string | null;
  referenceCode: string | null;
  tags: string[];
}, query: string): boolean {
  const normalized = query.trim().toLocaleLowerCase("fr");
  if (!normalized) return true;
  const haystack = [
    input.title,
    input.documentType.replaceAll("_", " "),
    input.folderName ?? "",
    input.referenceCode ?? "",
    ...input.tags,
  ].join(" ").toLocaleLowerCase("fr");
  return haystack.includes(normalized);
}
