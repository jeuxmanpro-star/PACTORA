export const DOCUMENT_ASSET_MAX_BYTES = 8 * 1024 * 1024;
export const DOCUMENT_ASSET_PDF_BRAND_MAX_BYTES = 2 * 1024 * 1024;
export const DOCUMENT_ASSET_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "application/json",
] as const;
export const DOCUMENT_ASSET_CATEGORIES = ["logo", "signature", "stamp", "background", "other", "project", "logo_project"] as const;

export type DocumentAssetMime = (typeof DOCUMENT_ASSET_MIME_TYPES)[number];
export type DocumentAssetCategory = (typeof DOCUMENT_ASSET_CATEGORIES)[number];

export function detectDocumentAssetMime(bytes: Uint8Array): DocumentAssetMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return "application/pdf";
  return null;
}

/** Accept only versioned editor scenes whose embedded images are self-contained data URLs. */
export function isValidImageStudioProject(bytes: Uint8Array): boolean {
  if (bytes.length < 2 || bytes.length > DOCUMENT_ASSET_MAX_BYTES) return false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const project = value as Record<string, unknown>;
    if (project.version !== 1 || !project.snapshot || typeof project.snapshot !== "object") return false;
    const snapshot = project.snapshot as Record<string, unknown>;
    if (!snapshot.json || typeof snapshot.json !== "object" || Array.isArray(snapshot.json) || !Array.isArray((snapshot.json as Record<string, unknown>).objects)) return false;
    if ((snapshot.json as { objects: unknown[] }).objects.length > 1000) return false;
    if (typeof snapshot.rotation !== "number" || !Number.isFinite(snapshot.rotation) ||
        typeof snapshot.straighten !== "number" || !Number.isFinite(snapshot.straighten) ||
        !snapshot.adjustments || typeof snapshot.adjustments !== "object" || Array.isArray(snapshot.adjustments) ||
        !Array.isArray(snapshot.looks) || typeof snapshot.frame !== "string") return false;
    const artboard = project.artboard;
    if (artboard !== null && artboard !== undefined) {
      if (!artboard || typeof artboard !== "object") return false;
      const dimensions = artboard as Record<string, unknown>;
      if (typeof dimensions.width !== "number" || typeof dimensions.height !== "number" ||
          !Number.isFinite(dimensions.width) || !Number.isFinite(dimensions.height) ||
          dimensions.width < 1 || dimensions.height < 1 || dimensions.width > 8192 || dimensions.height > 8192) return false;
    }
    const visit = (node: unknown, depth: number): boolean => {
      if (depth > 40) return false;
      if (Array.isArray(node)) return node.length <= 5000 && node.every((item) => visit(item, depth + 1));
      if (!node || typeof node !== "object") return true;
      for (const [key, child] of Object.entries(node)) {
        if (key === "src" && (typeof child !== "string" ||
            !/^data:image\/(?:png|jpeg|webp);base64,(?:[a-z0-9+/]{4})*(?:[a-z0-9+/]{2}==|[a-z0-9+/]{3}=|[a-z0-9+/]{4})$/i.test(child))) return false;
        if (!visit(child, depth + 1)) return false;
      }
      return true;
    };
    return visit(snapshot.json, 0);
  } catch {
    return false;
  }
}

/** Validate native Logo Studio projects before storing them in the private organization vault. */
export function isValidLogoStudioProject(bytes: Uint8Array): boolean {
  if (bytes.length < 2 || bytes.length > DOCUMENT_ASSET_MAX_BYTES) return false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const project = value as Record<string, unknown>;
    if (project.format !== "pactora-logo-project" || project.version !== 1) return false;
    if (typeof project.name !== "string" || project.name.length > 40 ||
        typeof project.tagline !== "string" || project.tagline.length > 80 ||
        !["monogram", "orbit", "spark", "frame"].includes(String(project.mark)) ||
        !Number.isInteger(project.palette) || (project.palette as number) < 0 || (project.palette as number) > 3 ||
        !["Manrope", "Arial", "Georgia", "Trebuchet MS"].includes(String(project.font)) ||
        !["rounded", "circle", "square"].includes(String(project.shape))) return false;
    if (!Array.isArray(project.vectorPaths) || project.vectorPaths.length > 300 ||
        !Array.isArray(project.textLayers) || project.textLayers.length > 100 ||
        !Array.isArray(project.imageLayers) || project.imageLayers.length > 30) return false;
    const safeColor = (candidate: unknown) => typeof candidate === "string" && /^#[0-9a-f]{6}$/i.test(candidate);
    const safeNumber = (candidate: unknown, min: number, max: number) =>
      typeof candidate === "number" && Number.isFinite(candidate) && candidate >= min && candidate <= max;
    for (const entry of project.vectorPaths) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const item = entry as Record<string, unknown>;
      if (typeof item.d !== "string" || item.d.length > 12000 ||
          !/^[MmLlHhVvAaCcSsQqTtZz0-9eE.,+\-\s]+$/.test(item.d) ||
          !safeColor(item.color) || !safeNumber(item.width, 0, 24) ||
          (item.fillColor !== undefined && !safeColor(item.fillColor)) ||
          (item.fillRule !== undefined && item.fillRule !== "nonzero" && item.fillRule !== "evenodd") ||
          (item.x !== undefined && !safeNumber(item.x, -900, 900)) ||
          (item.y !== undefined && !safeNumber(item.y, -300, 300)) ||
          (item.rotation !== undefined && !safeNumber(item.rotation, -180, 180)) ||
          (item.scale !== undefined && !safeNumber(item.scale, 0.1, 4)) ||
          (item.opacity !== undefined && !safeNumber(item.opacity, 0, 1)) ||
          (item.fillOpacity !== undefined && !safeNumber(item.fillOpacity, 0, 1)) ||
          (item.strokeOpacity !== undefined && !safeNumber(item.strokeOpacity, 0, 1))) return false;
      if (item.groupId !== undefined && (typeof item.groupId !== "string" || item.groupId.length > 80 || !/^grp-[A-Za-z0-9-]+$/.test(item.groupId))) return false;
      if (item.svgTransform !== undefined) {
        if (typeof item.svgTransform !== "string" || item.svgTransform.length > 1000 ||
            !/^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\(\s*[-+0-9.eE,\s]+\)\s*)+$/.test(item.svgTransform)) return false;
        const calls = item.svgTransform.match(/(matrix|translate|scale|rotate|skewX|skewY)\(([^)]*)\)/g) ?? [];
        if (!calls.length || calls.some((call) => {
          const name = call.slice(0, call.indexOf("("));
          const values = call.slice(call.indexOf("(") + 1, -1).trim().split(/[\s,]+/).map(Number);
          const expected = name === "matrix" ? [6] : name === "translate" || name === "scale" ? [1, 2] : name === "rotate" ? [1, 3] : [1];
          return !expected.includes(values.length) || values.some((number) => !Number.isFinite(number) || Math.abs(number) > 100000);
        })) return false;
      }
    }
    for (const entry of project.textLayers) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const item = entry as Record<string, unknown>;
      if (typeof item.text !== "string" || item.text.length > 160 ||
          !safeNumber(item.x, 0, 900) || !safeNumber(item.y, 0, 300) ||
          !safeNumber(item.size, 8, 160) || !safeNumber(item.opacity, 0, 1) ||
          !safeNumber(item.weight, 100, 900) || !safeColor(item.color)) return false;
    }
    for (const entry of project.imageLayers) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const item = entry as Record<string, unknown>;
      if (typeof item.name !== "string" || item.name.length > 120 ||
          typeof item.dataUrl !== "string" || item.dataUrl.length > 3 * 1024 * 1024 ||
          !/^data:image\/(?:png|jpeg|webp);base64,(?:[a-z0-9+/]{4})*(?:[a-z0-9+/]{2}==|[a-z0-9+/]{3}=|[a-z0-9+/]{4})$/i.test(item.dataUrl) ||
          !safeNumber(item.x, 0, 900) || !safeNumber(item.y, 0, 300) ||
          !safeNumber(item.width, 1, 900) || !safeNumber(item.height, 1, 300) ||
          !safeNumber(item.opacity, 0, 1)) return false;
    }
    if (!project.gradient || typeof project.gradient !== "object" || Array.isArray(project.gradient)) return false;
    const gradient = project.gradient as Record<string, unknown>;
    return typeof gradient.enabled === "boolean" && safeColor(gradient.start) && safeColor(gradient.end);
  } catch {
    return false;
  }
}

export function isDocumentAssetCategoryCompatible(category: string, mime: string): boolean {
  if (!DOCUMENT_ASSET_CATEGORIES.includes(category as DocumentAssetCategory)) return false;
  if (!DOCUMENT_ASSET_MIME_TYPES.includes(mime as DocumentAssetMime)) return false;
  if (category === "project" || category === "logo_project") return mime === "application/json";
  if (mime === "application/json") return false;
  return category === "background" ? true : mime !== "application/pdf";
}

export function documentAssetExtension(mime: DocumentAssetMime): string {
  return mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" :
    mime === "application/pdf" ? "pdf" : "json";
}

export function isDocumentAssetPdfBrandCompatible(category: string, mime: string, sizeBytes: number): boolean {
  return (category === "logo" || category === "stamp") &&
    (mime === "image/png" || mime === "image/jpeg") &&
    Number.isSafeInteger(sizeBytes) && sizeBytes > 0 && sizeBytes <= DOCUMENT_ASSET_PDF_BRAND_MAX_BYTES;
}
