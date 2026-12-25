import type { PactManifest } from "@/lib/pact-package";

export type PactChangeCategory = "content" | "layout" | "style" | "structure" | "metadata";
export type PactElementChange = {
  elementId: string;
  category: PactChangeCategory;
  fields: string[];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};
export type PactPageChange = {
  pageId: string;
  type: "added" | "removed" | "modified";
  fields: string[];
};
export type PactVersionComparison = {
  fromDocumentId: string;
  toDocumentId: string;
  titleChanged: boolean;
  title: { before: string; after: string } | null;
  pages: PactPageChange[];
  elements: PactElementChange[];
  summary: {
    pagesAdded: number;
    pagesRemoved: number;
    pagesModified: number;
    elementsAdded: number;
    elementsRemoved: number;
    elementsModified: number;
  };
};

type PlainRecord = Record<string, unknown>;
const LAYOUT_FIELDS = new Set(["pageId", "x", "y", "width", "height", "rotation", "zIndex"]);
const STYLE_FIELDS = new Set([
  "fontSize", "fontFamily", "fontWeight", "fontStyle", "color", "fill", "stroke",
  "strokeWidth", "opacity", "textAlign", "verticalAlign", "lineHeight", "border",
  "background", "fit", "radius",
]);
const CONTENT_FIELDS = new Set(["text", "rows", "label", "alt", "value"]);
const OMITTED_FIELDS = new Set(["id"]);

function isRecord(value: unknown): value is PlainRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (isRecord(value)) {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? String(value);
}

function fieldsChanged(before: PlainRecord, after: PlainRecord): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => !OMITTED_FIELDS.has(key) && stable(before[key]) !== stable(after[key])).sort();
}

function categoryFor(fields: string[]): PactChangeCategory {
  if (fields.some((field) => CONTENT_FIELDS.has(field))) return "content";
  if (fields.some((field) => LAYOUT_FIELDS.has(field))) return "layout";
  if (fields.some((field) => STYLE_FIELDS.has(field))) return "style";
  if (fields.some((field) => field === "kind" || field === "assetPath")) return "structure";
  return "metadata";
}

/**
 * Compare two validated native PACT manifests by stable page/element IDs.
 * This is a read-only semantic diff; it never mutates either manifest or asset data.
 */
export function comparePactManifests(
  before: Pick<PactManifest, "document">,
  after: Pick<PactManifest, "document">,
): PactVersionComparison {
  const oldDocument = before.document as unknown as PlainRecord;
  const newDocument = after.document as unknown as PlainRecord;
  const oldPages = Array.isArray(oldDocument.pages) ? oldDocument.pages.filter(isRecord) : [];
  const newPages = Array.isArray(newDocument.pages) ? newDocument.pages.filter(isRecord) : [];
  const oldElements = Array.isArray(oldDocument.elements) ? oldDocument.elements.filter(isRecord) : [];
  const newElements = Array.isArray(newDocument.elements) ? newDocument.elements.filter(isRecord) : [];

  const oldPageMap = new Map(oldPages.filter((item) => typeof item.id === "string").map((item) => [item.id as string, item]));
  const newPageMap = new Map(newPages.filter((item) => typeof item.id === "string").map((item) => [item.id as string, item]));
  const pages: PactPageChange[] = [];
  for (const [pageId, page] of oldPageMap) {
    const next = newPageMap.get(pageId);
    if (!next) pages.push({ pageId, type: "removed", fields: [] });
    else {
      const fields = fieldsChanged(page, next);
      if (fields.length) pages.push({ pageId, type: "modified", fields });
    }
  }
  for (const pageId of newPageMap.keys()) {
    if (!oldPageMap.has(pageId)) pages.push({ pageId, type: "added", fields: [] });
  }

  const oldElementMap = new Map(oldElements.filter((item) => typeof item.id === "string").map((item) => [item.id as string, item]));
  const newElementMap = new Map(newElements.filter((item) => typeof item.id === "string").map((item) => [item.id as string, item]));
  const elements: PactElementChange[] = [];
  for (const [elementId, element] of oldElementMap) {
    const next = newElementMap.get(elementId);
    if (!next) {
      elements.push({ elementId, category: "structure", fields: [], before: { ...element }, after: null });
      continue;
    }
    const fields = fieldsChanged(element, next);
    if (fields.length) elements.push({
      elementId,
      category: categoryFor(fields),
      fields,
      before: { ...element },
      after: { ...next },
    });
  }
  for (const [elementId, element] of newElementMap) {
    if (!oldElementMap.has(elementId)) {
      elements.push({ elementId, category: "structure", fields: [], before: null, after: { ...element } });
    }
  }

  const pagesAdded = pages.filter((item) => item.type === "added").length;
  const pagesRemoved = pages.filter((item) => item.type === "removed").length;
  const pagesModified = pages.filter((item) => item.type === "modified").length;
  const elementsAdded = elements.filter((item) => item.before === null).length;
  const elementsRemoved = elements.filter((item) => item.after === null).length;
  const elementsModified = elements.filter((item) => item.before !== null && item.after !== null).length;
  const oldTitle = typeof oldDocument.title === "string" ? oldDocument.title : "";
  const newTitle = typeof newDocument.title === "string" ? newDocument.title : "";

  return {
    fromDocumentId: typeof oldDocument.id === "string" ? oldDocument.id : "",
    toDocumentId: typeof newDocument.id === "string" ? newDocument.id : "",
    titleChanged: oldTitle !== newTitle,
    title: oldTitle !== newTitle ? { before: oldTitle, after: newTitle } : null,
    pages,
    elements,
    summary: { pagesAdded, pagesRemoved, pagesModified, elementsAdded, elementsRemoved, elementsModified },
  };
}
