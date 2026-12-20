import type { PactManifest } from "@/lib/pact-package";
import { PACT_FORMAT_VERSION } from "@/lib/pact-format";

export type PactValidationIssue = {
  code: string;
  path: string;
  message: string;
  severity: "error" | "warning";
};

export type PactValidationReport = {
  valid: boolean;
  issues: PactValidationIssue[];
};

const kinds = new Set(["invoice", "receipt", "quote", "purchase_order", "delivery_note", "deposit_slip", "voucher", "coupon", "letter", "certificate", "report", "template", "custom"]);
const elementKinds = new Set(["text", "image", "shape", "stamp", "table"]);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Collects actionable, path-addressed diagnostics without mutating the source.
 * The package importer/exporter remains the final authority for ZIP and asset
 * integrity; this report focuses on manifest structure and document geometry.
 */
export function inspectPactManifest(input: unknown): PactValidationReport {
  const issues: PactValidationIssue[] = [];
  const add = (code: string, path: string, message: string, severity: "error" | "warning" = "error") => {
    issues.push({ code, path, message, severity });
  };

  if (!isRecord(input)) {
    add("MANIFEST_OBJECT_REQUIRED", "$", "Le manifeste doit être un objet JSON.");
    return { valid: false, issues };
  }
  if (input.format !== "pactora.document") add("FORMAT_ID_INVALID", "$.format", "Identifiant de format .PACT invalide.");
  if (input.formatVersion !== PACT_FORMAT_VERSION) add("FORMAT_VERSION_UNSUPPORTED", "$.formatVersion", "Cette version du format n’est pas prise en charge.");

  if (typeof input.createdAt !== "string" || !Number.isFinite(Date.parse(input.createdAt))) {
    add("CREATED_AT_INVALID", "$.createdAt", "Date de création absente ou invalide.");
  }
  if (!isRecord(input.producer) || input.producer.name !== "PACTORA" || typeof input.producer.version !== "string" || !input.producer.version.trim()) {
    add("PRODUCER_INVALID", "$.producer", "Informations du logiciel créateur invalides.");
  }

  if (!isRecord(input.document)) {
    add("DOCUMENT_REQUIRED", "$.document", "Le document est absent ou invalide.");
  } else {
    const doc = input.document;
    if (typeof doc.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(doc.id)) {
      add("DOCUMENT_ID_INVALID", "$.document.id", "Identifiant de document invalide.");
    }
    if (typeof doc.title !== "string" || !doc.title.trim() || doc.title.length > 240) {
      add("DOCUMENT_TITLE_INVALID", "$.document.title", "Le titre doit contenir entre 1 et 240 caractères.");
    }
    if (typeof doc.kind !== "string" || !kinds.has(doc.kind)) add("DOCUMENT_KIND_INVALID", "$.document.kind", "Type de document non pris en charge.");
    if (typeof doc.locale !== "string" || doc.locale.length < 2 || doc.locale.length > 35) add("DOCUMENT_LOCALE_INVALID", "$.document.locale", "Paramètre régional invalide.");

    const pages = Array.isArray(doc.pages) ? doc.pages : [];
    if (!Array.isArray(doc.pages) || pages.length < 1 || pages.length > 100) add("PAGES_COUNT_INVALID", "$.document.pages", "Le document doit contenir entre 1 et 100 pages.");
    const pageById = new Map<string, Record<string, unknown>>();
    pages.forEach((page, index) => {
      const path = "$.document.pages[" + index + "]";
      if (!isRecord(page)) { add("PAGE_INVALID", path, "La page doit être un objet."); return; }
      if (typeof page.id !== "string" || !page.id.trim()) add("PAGE_ID_INVALID", path + ".id", "Identifiant de page manquant.");
      else if (pageById.has(page.id)) add("PAGE_ID_DUPLICATE", path + ".id", "Cet identifiant de page est déjà utilisé.");
      else pageById.set(page.id, page);
      const width = page.widthPt, height = page.heightPt;
      if (typeof width !== "number" || !Number.isFinite(width) || width <= 0 || width > 14400) add("PAGE_WIDTH_INVALID", path + ".widthPt", "Largeur de page invalide.");
      if (typeof height !== "number" || !Number.isFinite(height) || height <= 0 || height > 14400) add("PAGE_HEIGHT_INVALID", path + ".heightPt", "Hauteur de page invalide.");
      if (page.orientation !== "portrait" && page.orientation !== "landscape") add("PAGE_ORIENTATION_INVALID", path + ".orientation", "Orientation non reconnue.");
      else if (typeof width === "number" && typeof height === "number" && ((page.orientation === "portrait" && width > height) || (page.orientation === "landscape" && height > width))) {
        add("PAGE_ORIENTATION_MISMATCH", path + ".orientation", "L’orientation ne correspond pas aux dimensions de la page.");
      }
      if (page.background !== undefined && (typeof page.background !== "string" || !/^#[0-9a-f]{6}$/i.test(page.background))) add("PAGE_BACKGROUND_INVALID", path + ".background", "La couleur doit être au format hexadécimal #RRGGBB.");
    });

    const elements = Array.isArray(doc.elements) ? doc.elements : [];
    if (!Array.isArray(doc.elements) || elements.length > 5000) add("ELEMENTS_COUNT_INVALID", "$.document.elements", "Nombre d’éléments invalide (maximum 5 000).");
    const elementIds = new Set<string>();
    elements.forEach((element, index) => {
      const path = "$.document.elements[" + index + "]";
      if (!isRecord(element)) { add("ELEMENT_INVALID", path, "L’élément doit être un objet."); return; }
      if (typeof element.id !== "string" || !element.id.trim()) add("ELEMENT_ID_INVALID", path + ".id", "Identifiant d’élément manquant.");
      else if (elementIds.has(element.id)) add("ELEMENT_ID_DUPLICATE", path + ".id", "Cet identifiant d’élément est déjà utilisé.");
      else elementIds.add(element.id);
      if (typeof element.pageId !== "string" || !pageById.has(element.pageId)) add("ELEMENT_PAGE_UNKNOWN", path + ".pageId", "La page référencée n’existe pas.");
      if (typeof element.kind !== "string" || !elementKinds.has(element.kind)) add("ELEMENT_KIND_UNSUPPORTED", path + ".kind", "Type d’élément non pris en charge.");
      for (const key of ["x", "y", "width", "height", "rotation", "zIndex"]) {
        if (typeof element[key] !== "number" || !Number.isFinite(element[key] as number)) add("ELEMENT_NUMBER_INVALID", path + "." + key, "Cette valeur doit être un nombre fini.");
      }
      if (typeof element.x === "number" && element.x < 0) add("ELEMENT_POSITION_NEGATIVE", path + ".x", "La position horizontale ne peut pas être négative.");
      if (typeof element.y === "number" && element.y < 0) add("ELEMENT_POSITION_NEGATIVE", path + ".y", "La position verticale ne peut pas être négative.");
      if (typeof element.width === "number" && element.width <= 0) add("ELEMENT_SIZE_INVALID", path + ".width", "La largeur doit être positive.");
      if (typeof element.height === "number" && element.height <= 0) add("ELEMENT_SIZE_INVALID", path + ".height", "La hauteur doit être positive.");
      if (typeof element.rotation === "number" && Math.abs(element.rotation) > 36000) add("ELEMENT_ROTATION_INVALID", path + ".rotation", "Rotation hors limites.");
      const page = typeof element.pageId === "string" ? pageById.get(element.pageId) : undefined;
      if (page && typeof element.x === "number" && typeof element.y === "number" && typeof element.width === "number" && typeof element.height === "number" && typeof page.widthPt === "number" && typeof page.heightPt === "number") {
        if (element.x + element.width > page.widthPt) add("ELEMENT_OUT_OF_BOUNDS_X", path, "L’élément dépasse le bord droit de la page.");
        if (element.y + element.height > page.heightPt) add("ELEMENT_OUT_OF_BOUNDS_Y", path, "L’élément dépasse le bord inférieur de la page.");
      }
      if (element.kind === "text" && typeof element.text !== "string") add("TEXT_CONTENT_REQUIRED", path + ".text", "Le contenu texte est manquant.");
      if (element.kind === "text" && typeof element.text === "string" && element.text.length > 100000) add("TEXT_TOO_LARGE", path + ".text", "Le texte dépasse la limite autorisée.");
      if ((element.kind === "image" || element.kind === "stamp") && typeof element.assetPath !== "string") add("ASSET_REFERENCE_REQUIRED", path + ".assetPath", "Référence de ressource manquante.");
      if (element.kind === "shape" && !["rectangle", "ellipse", "line"].includes(String(element.shape))) add("SHAPE_TYPE_INVALID", path + ".shape", "Forme non prise en charge.");
      if (element.kind === "table" && !Array.isArray(element.rows)) add("TABLE_ROWS_REQUIRED", path + ".rows", "Les lignes du tableau sont absentes.");
      if (element.kind === "table" && Array.isArray(element.rows) && element.rows.length > 1000) add("TABLE_TOO_LARGE", path + ".rows", "Le tableau dépasse 1 000 lignes.");
    });
  }

  if (!Array.isArray(input.assets) || input.assets.length > 200) add("ASSETS_INVALID", "$.assets", "Liste de ressources invalide (maximum 200).");
  else {
    const paths = new Set<string>();
    input.assets.forEach((asset, index) => {
      const path = "$.assets[" + index + "]";
      if (!isRecord(asset)) { add("ASSET_INVALID", path, "La ressource doit être un objet."); return; }
      if (typeof asset.path !== "string" || !asset.path.startsWith("assets/") || asset.path.includes("..") || asset.path.includes("\\") || paths.has(asset.path)) {
        add("ASSET_PATH_INVALID", path + ".path", "Chemin de ressource invalide ou dupliqué.");
      } else paths.add(asset.path);
      if (!["image/png", "image/jpeg", "image/webp"].includes(String(asset.mediaType))) add("ASSET_MEDIA_TYPE_INVALID", path + ".mediaType", "Type de média non autorisé.");
      if (!Number.isInteger(asset.sizeBytes) || (asset.sizeBytes as number) < 1 || (asset.sizeBytes as number) > 10 * 1024 * 1024) add("ASSET_SIZE_INVALID", path + ".sizeBytes", "Taille de ressource invalide.");
      if (typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(asset.sha256)) add("ASSET_HASH_INVALID", path + ".sha256", "Empreinte SHA-256 invalide.");
    });
  }

  const declaredAssetPaths = new Set(
    (Array.isArray(input.assets) ? input.assets : [])
      .filter(isRecord)
      .map((asset) => asset.path)
      .filter((path): path is string => typeof path === "string"),
  );
  if (isRecord(input.document) && Array.isArray(input.document.elements)) {
    input.document.elements.forEach((element, index) => {
      if (!isRecord(element) || (element.kind !== "image" && element.kind !== "stamp")) return;
      if (typeof element.assetPath === "string" && !declaredAssetPaths.has(element.assetPath)) {
        add("ASSET_REFERENCE_UNDECLARED", "$.document.elements[" + index + "].assetPath", "La ressource référencée n’est pas déclarée dans le manifeste.");
      }
    });
  }

  return { valid: issues.every((issue) => issue.severity !== "error"), issues };
}
