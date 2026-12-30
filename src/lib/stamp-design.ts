import { z } from "zod";

/**
 * Stamp design model for the Stamp Studio.
 *
 * A design is a canvas plus an ordered list of free elements (frames, straight
 * text, curved text, images, ornaments). Every element is drawn around its own
 * origin and then placed with translate/rotate/scale, so moving, rotating and
 * resizing work the same way for all element types.
 *
 * This module is pure (no DOM): it validates designs and renders them to an SVG
 * string. Everything a user types is escaped, and images are restricted to
 * base64 PNG/JPEG/WebP data URLs, so a rendered or imported design can never
 * carry script, external references or markup.
 */

export const STAMP_DESIGN_VERSION = 1;
export const STAMP_MAX_ELEMENTS = 60;
export const STAMP_MAX_IMAGE_DATA_URL_LENGTH = 3_000_000;
export const STAMP_MAX_DESIGN_JSON_LENGTH = 12_000_000;

export const stampFonts = {
  sans: { label: "Sans-serif moderne", css: "Arial, Helvetica, sans-serif" },
  serif: { label: "Sérif classique", css: "Georgia, 'Times New Roman', serif" },
  mono: { label: "Machine à écrire", css: "'Courier New', Courier, monospace" },
  humanist: { label: "Humaniste", css: "'Trebuchet MS', Verdana, sans-serif" },
  display: { label: "Titre compact", css: "Impact, 'Arial Black', sans-serif" },
  script: { label: "Manuscrite", css: "'Brush Script MT', 'Segoe Script', cursive" },
} as const;
export type StampFontKey = keyof typeof stampFonts;
const fontKeys = Object.keys(stampFonts) as [StampFontKey, ...StampFontKey[]];

export const stampFrameShapes = {
  circle: "Rond", ellipse: "Ovale", rectangle: "Rectangle", rounded: "Rectangle arrondi",
  hexagon: "Hexagone", octagon: "Octogone", diamond: "Losange", shield: "Écusson", scalloped: "Sceau dentelé",
} as const;
export type StampFrameShape = keyof typeof stampFrameShapes;

export const stampBorderStyles = {
  solid: "Trait simple", double: "Double trait", thickthin: "Épais + fin",
  triple: "Triple trait", dashed: "Tirets", dotted: "Pointillés",
} as const;
export type StampBorderStyle = keyof typeof stampBorderStyles;

export const stampOrnaments = {
  star: "Étoile", line: "Ligne", doubleLine: "Double ligne", dots: "Trois points", check: "Coche",
  cross: "Croix", diamond: "Losange plein", ring: "Anneau", laurel: "Lauriers",
} as const;
export type StampOrnamentKind = keyof typeof stampOrnaments;

export const stampInkPalette = [
  { name: "Bleu marine", hex: "#18284b" }, { name: "Bleu administratif", hex: "#1d4ed8" },
  { name: "Violet", hex: "#5b21b6" }, { name: "Noir", hex: "#242424" },
  { name: "Gris anthracite", hex: "#4b5563" }, { name: "Rouge", hex: "#9c3434" },
  { name: "Rouge vif", hex: "#d11a2a" }, { name: "Rose", hex: "#c2337a" },
  { name: "Vert", hex: "#24664d" }, { name: "Vert vif", hex: "#15803d" },
  { name: "Orange", hex: "#c2410c" }, { name: "Or", hex: "#a16207" },
] as const;

export const stampCanvasFormats = [
  { id: "square", label: "Carré (rond, sceau)", width: 1000, height: 1000 },
  { id: "landscape", label: "Paysage (ovale, rectangle)", width: 1200, height: 800 },
  { id: "banner", label: "Bandeau (mention, dateur)", width: 1400, height: 600 },
  { id: "portrait", label: "Portrait (écusson)", width: 800, height: 1000 },
] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const imageHref = z.string().max(STAMP_MAX_IMAGE_DATA_URL_LENGTH)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/);

const base = {
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  x: z.number().finite().min(-3000).max(6000),
  y: z.number().finite().min(-3000).max(6000),
  rotation: z.number().finite().min(-360).max(360).default(0),
  scale: z.number().finite().min(0.05).max(12).default(1),
  opacity: z.number().finite().min(0.05).max(1).default(1),
  color: hex.optional(),
  hidden: z.boolean().default(false),
};
const fontSize = z.number().finite().min(6).max(500);
const text = z.string().max(160);

const frameSchema = z.object({
  ...base, type: z.literal("frame"),
  shape: z.enum(Object.keys(stampFrameShapes) as [StampFrameShape, ...StampFrameShape[]]),
  width: z.number().finite().min(10).max(4000), height: z.number().finite().min(10).max(4000),
  strokeWidth: z.number().finite().min(1).max(90),
  border: z.enum(Object.keys(stampBorderStyles) as [StampBorderStyle, ...StampBorderStyle[]]).default("solid"),
  filled: z.boolean().default(false),
});
const textSchema = z.object({
  ...base, type: z.literal("text"), text, fontSize, font: z.enum(fontKeys).default("sans"),
  bold: z.boolean().default(true), italic: z.boolean().default(false),
  uppercase: z.boolean().default(false), letterSpacing: z.number().finite().min(0).max(80).default(0),
});
const arcSchema = z.object({
  ...base, type: z.literal("arc"), text, fontSize, font: z.enum(fontKeys).default("sans"),
  bold: z.boolean().default(true), italic: z.boolean().default(false),
  uppercase: z.boolean().default(true), letterSpacing: z.number().finite().min(0).max(80).default(0),
  radius: z.number().finite().min(30).max(2000), side: z.enum(["top", "bottom"]).default("top"),
});
const imageSchema = z.object({
  ...base, type: z.literal("image"), href: imageHref,
  width: z.number().finite().min(8).max(4000), height: z.number().finite().min(8).max(4000),
  mono: z.boolean().default(false),
});
const ornamentSchema = z.object({
  ...base, type: z.literal("ornament"),
  kind: z.enum(Object.keys(stampOrnaments) as [StampOrnamentKind, ...StampOrnamentKind[]]),
  size: z.number().finite().min(6).max(3000), strokeWidth: z.number().finite().min(1).max(60).default(6),
});

export const stampElementSchema = z.discriminatedUnion("type", [frameSchema, textSchema, arcSchema, imageSchema, ornamentSchema]);
export const stampDesignSchema = z.object({
  version: z.literal(STAMP_DESIGN_VERSION),
  name: z.string().trim().min(1).max(120),
  width: z.number().int().min(200).max(3000),
  height: z.number().int().min(200).max(3000),
  ink: hex,
  opacity: z.number().finite().min(0.2).max(1).default(1),
  tilt: z.number().finite().min(-45).max(45).default(0),
  distress: z.number().finite().min(0).max(1).default(0),
  elements: z.array(stampElementSchema).max(STAMP_MAX_ELEMENTS),
}).superRefine((design, context) => {
  const seen = new Set<string>();
  for (const element of design.elements) {
    if (seen.has(element.id)) context.addIssue({ code: "custom", message: `Identifiant d’élément dupliqué : ${element.id}` });
    seen.add(element.id);
  }
});

export type StampElement = z.infer<typeof stampElementSchema>;
export type StampDesign = z.infer<typeof stampDesignSchema>;
export type StampElementType = StampElement["type"];
export type StampFrameElement = z.infer<typeof frameSchema>;
export type StampTextElement = z.infer<typeof textSchema>;
export type StampArcElement = z.infer<typeof arcSchema>;
export type StampImageElement = z.infer<typeof imageSchema>;
export type StampOrnamentElement = z.infer<typeof ornamentSchema>;

export type ParsedStampDesign = { ok: true; design: StampDesign } | { ok: false; error: string };

/** Parses an exported design file (or any untrusted JSON) into a safe design. */
export function parseStampDesign(source: string): ParsedStampDesign {
  if (source.length > STAMP_MAX_DESIGN_JSON_LENGTH) return { ok: false, error: "Ce fichier de modèle est trop volumineux." };
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { return { ok: false, error: "Ce fichier n’est pas un modèle de tampon Pactora valide." }; }
  const candidate = raw && typeof raw === "object" && "design" in raw ? (raw as { design: unknown }).design : raw;
  const result = stampDesignSchema.safeParse(candidate);
  if (!result.success) return { ok: false, error: "Ce modèle de tampon est incomplet ou contient des valeurs non autorisées." };
  return { ok: true, design: result.data };
}

/** Serialises a design as a portable, re-importable template file. */
export function serializeStampDesign(design: StampDesign): string {
  return JSON.stringify({ format: "pactora-stamp", design: stampDesignSchema.parse(design) }, null, 2);
}

export function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[char] as string))
    // Control characters are not allowed in XML 1.0 and would break the export.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
}

const n = (value: number) => String(Math.round(value * 100) / 100);

function polygon(points: Array<[number, number]>): string {
  return points.map(([x, y]) => `${n(x)},${n(y)}`).join(" ");
}

function regularPolygon(sides: number, w: number, h: number, offset: number): Array<[number, number]> {
  return Array.from({ length: sides }, (_, index) => {
    const angle = offset + (index * 2 * Math.PI) / sides;
    return [Math.cos(angle) * w / 2, Math.sin(angle) * h / 2] as [number, number];
  });
}

/** Outline of a frame shape centred on the origin, as an SVG element without paint attributes. */
function shapeMarkup(shape: StampFrameShape, w: number, h: number, paint: string): string {
  if (w <= 0 || h <= 0) return "";
  switch (shape) {
    case "circle":
    case "ellipse":
      return `<ellipse rx="${n(w / 2)}" ry="${n(h / 2)}" ${paint}/>`;
    case "rectangle":
      return `<rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" ${paint}/>`;
    case "rounded":
      return `<rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" rx="${n(Math.min(w, h) * 0.16)}" ${paint}/>`;
    case "hexagon":
      return `<polygon points="${polygon(regularPolygon(6, w, h, 0))}" ${paint}/>`;
    case "octagon":
      return `<polygon points="${polygon(regularPolygon(8, w * 1.0824, h * 1.0824, Math.PI / 8))}" ${paint}/>`;
    case "diamond":
      return `<polygon points="${polygon([[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]])}" ${paint}/>`;
    case "shield":
      return `<path d="M ${n(-w / 2)} ${n(-h / 2)} H ${n(w / 2)} V ${n(h * 0.08)} C ${n(w / 2)} ${n(h * 0.32)} ${n(w * 0.2)} ${n(h * 0.44)} 0 ${n(h / 2)} C ${n(-w * 0.2)} ${n(h * 0.44)} ${n(-w / 2)} ${n(h * 0.32)} ${n(-w / 2)} ${n(h * 0.08)} Z" ${paint}/>`;
    case "scalloped": {
      const bumps = 32;
      const points = regularPolygon(bumps, w, h, -Math.PI / 2);
      const bump = (Math.PI * Math.min(w, h)) / bumps / 2;
      const d = points.map(([x, y], index) => index === 0 ? `M ${n(x)} ${n(y)}` : `A ${n(bump)} ${n(bump)} 0 0 1 ${n(x)} ${n(y)}`).join(" ");
      return `<path d="${d} A ${n(bump)} ${n(bump)} 0 0 1 ${n(points[0][0])} ${n(points[0][1])} Z" ${paint}/>`;
    }
  }
}

function renderFrame(el: StampFrameElement, ink: string): string {
  const sw = el.strokeWidth;
  const stroke = (width: number, extra = "") => `fill="none" stroke="${ink}" stroke-width="${n(width)}" stroke-linejoin="round"${extra}`;
  const inset = (amount: number) => [el.width - amount * 2, el.height - amount * 2] as const;
  if (el.filled) return shapeMarkup(el.shape, el.width, el.height, `fill="${ink}" stroke="${ink}" stroke-width="${n(sw)}" stroke-linejoin="round"`);
  switch (el.border) {
    case "solid": return shapeMarkup(el.shape, el.width, el.height, stroke(sw));
    case "dashed": return shapeMarkup(el.shape, el.width, el.height, stroke(sw, ` stroke-dasharray="${n(sw * 2.6)} ${n(sw * 1.6)}"`));
    case "dotted": return shapeMarkup(el.shape, el.width, el.height, stroke(sw, ` stroke-dasharray="0.1 ${n(sw * 2)}" stroke-linecap="round"`));
    case "double": {
      const thin = Math.max(1, sw * 0.5);
      return shapeMarkup(el.shape, el.width, el.height, stroke(thin)) + shapeMarkup(el.shape, ...inset(sw * 1.6), stroke(thin));
    }
    case "thickthin": {
      return shapeMarkup(el.shape, el.width, el.height, stroke(sw)) + shapeMarkup(el.shape, ...inset(sw * 1.9), stroke(Math.max(1, sw * 0.3)));
    }
    case "triple": {
      const thin = Math.max(1, sw * 0.3);
      return shapeMarkup(el.shape, el.width, el.height, stroke(thin))
        + shapeMarkup(el.shape, ...inset(sw * 1.3), stroke(sw))
        + shapeMarkup(el.shape, ...inset(sw * 2.6), stroke(thin));
    }
  }
}

function fontAttributes(el: StampTextElement | StampArcElement, ink: string): string {
  return `fill="${ink}" font-family="${escapeXml(stampFonts[el.font].css)}" font-size="${n(el.fontSize)}" font-weight="${el.bold ? 700 : 400}"`
    + (el.italic ? ` font-style="italic"` : "") + (el.letterSpacing ? ` letter-spacing="${n(el.letterSpacing)}"` : "");
}

function displayText(el: StampTextElement | StampArcElement): string {
  return el.uppercase ? el.text.toLocaleUpperCase("fr-FR") : el.text;
}

function renderText(el: StampTextElement, ink: string): string {
  const lines = displayText(el).split("\n").slice(0, 6);
  const lineHeight = el.fontSize * 1.15;
  const first = -((lines.length - 1) * lineHeight) / 2;
  const spans = lines.map((line, index) => `<tspan x="0" y="${n(first + index * lineHeight)}">${escapeXml(line) || " "}</tspan>`).join("");
  return `<text text-anchor="middle" dominant-baseline="central" ${fontAttributes(el, ink)}>${spans}</text>`;
}

function renderArc(el: StampArcElement, ink: string, idPrefix: string): string {
  const r = n(el.radius);
  const pathId = `${idPrefix}arc-${el.id}`;
  // Top text runs clockwise over the top; bottom text runs counter-clockwise so it stays readable.
  const d = `M -${r} 0 A ${r} ${r} 0 0 ${el.side === "top" ? 1 : 0} ${r} 0`;
  return `<path id="${pathId}" d="${d}" fill="none" stroke="none"/>`
    + `<text text-anchor="middle" ${fontAttributes(el, ink)}><textPath href="#${pathId}" startOffset="50%">${escapeXml(displayText(el).replace(/\n/g, " "))}</textPath></text>`;
}

function renderImage(el: StampImageElement, ink: string, idPrefix: string): string {
  const filter = el.mono ? ` filter="url(#${idPrefix}mono-${ink.slice(1).toLowerCase()})"` : "";
  return `<image href="${el.href}" x="${n(-el.width / 2)}" y="${n(-el.height / 2)}" width="${n(el.width)}" height="${n(el.height)}" preserveAspectRatio="xMidYMid meet"${filter}/>`;
}

function renderOrnament(el: StampOrnamentElement, ink: string): string {
  const s = el.size;
  const half = s / 2;
  const stroke = `fill="none" stroke="${ink}" stroke-width="${n(el.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"`;
  switch (el.kind) {
    case "star": {
      const points = Array.from({ length: 10 }, (_, index) => {
        const radius = index % 2 === 0 ? half : half * 0.4;
        const angle = -Math.PI / 2 + (index * Math.PI) / 5;
        return [Math.cos(angle) * radius, Math.sin(angle) * radius] as [number, number];
      });
      return `<polygon points="${polygon(points)}" fill="${ink}"/>`;
    }
    case "line": return `<path d="M ${n(-half)} 0 H ${n(half)}" ${stroke}/>`;
    case "doubleLine": {
      const gap = el.strokeWidth * 1.5;
      return `<path d="M ${n(-half)} ${n(-gap)} H ${n(half)} M ${n(-half)} ${n(gap)} H ${n(half)}" ${stroke}/>`;
    }
    case "dots": return [-1, 0, 1].map((k) => `<circle cx="${n(k * s * 0.36)}" cy="0" r="${n(s * 0.09)}" fill="${ink}"/>`).join("");
    case "check": return `<path d="M ${n(-half)} ${n(s * 0.02)} L ${n(-s * 0.14)} ${n(s * 0.36)} L ${n(half)} ${n(-s * 0.38)}" ${stroke}/>`;
    case "cross": return `<path d="M ${n(-half)} ${n(-half)} L ${n(half)} ${n(half)} M ${n(half)} ${n(-half)} L ${n(-half)} ${n(half)}" ${stroke}/>`;
    case "diamond": return `<polygon points="${polygon([[0, -half], [half * 0.7, 0], [0, half], [-half * 0.7, 0]])}" fill="${ink}"/>`;
    case "ring": return `<circle r="${n(half)}" ${stroke}/>`;
    case "laurel": {
      const leaves: string[] = [];
      for (const side of [-1, 1]) {
        for (let index = 0; index < 8; index += 1) {
          const angle = Math.PI / 2 + side * (0.25 + index * 0.3);
          const x = Math.cos(angle) * half;
          const y = Math.sin(angle) * half;
          const tilt = (angle * 180) / Math.PI + 90 + side * 35;
          leaves.push(`<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(s * 0.085)}" ry="${n(s * 0.032)}" transform="rotate(${n(tilt)} ${n(x)} ${n(y)})" fill="${ink}"/>`);
        }
      }
      return leaves.join("");
    }
  }
}

export interface RenderStampOptions {
  /** Prefix for internal ids so several stamps can live in one HTML document. */
  idPrefix?: string;
  /** Adds data-el-id attributes used by the editor for selection. */
  interactive?: boolean;
  /** Output pixel width; height follows the canvas ratio. */
  pixelWidth?: number;
}

export function renderStampElement(el: StampElement, designInk: string, idPrefix = ""): string {
  const ink = el.color ?? designInk;
  switch (el.type) {
    case "frame": return renderFrame(el, ink);
    case "text": return renderText(el, ink);
    case "arc": return renderArc(el, ink, idPrefix);
    case "image": return renderImage(el, ink, idPrefix);
    case "ornament": return renderOrnament(el, ink);
  }
}

/** Renders a design to a standalone, transparent-background SVG document. */
export function renderStampSvg(input: StampDesign, options: RenderStampOptions = {}): string {
  const design = stampDesignSchema.parse(input);
  const prefix = (options.idPrefix ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  const defs: string[] = [];
  const monoInks = new Set(design.elements.filter((el) => el.type === "image" && el.mono && !el.hidden).map((el) => (el.color ?? design.ink).toLowerCase()));
  for (const ink of monoInks) {
    const [r, g, b] = [1, 3, 5].map((start) => n(parseInt(ink.slice(start, start + 2), 16) / 255));
    // Turns any image into a one-ink print: dark pixels take the ink, light pixels become transparent.
    defs.push(`<filter id="${prefix}mono-${ink.slice(1)}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} -0.2126 -0.7152 -0.0722 1 0"/></filter>`);
  }
  if (design.distress > 0) {
    const offset = n(-(1 + design.distress * 1.4));
    defs.push(`<filter id="${prefix}worn" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">`
      + `<feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="11" result="noise"/>`
      + `<feColorMatrix in="noise" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 6 0 0 0 ${offset}" result="mask"/>`
      + `<feComposite in="SourceGraphic" in2="mask" operator="in"/></filter>`);
  }
  const body = design.elements.filter((el) => !el.hidden).map((el) => {
    const transform = `translate(${n(el.x)} ${n(el.y)})${el.rotation ? ` rotate(${n(el.rotation)})` : ""}${el.scale !== 1 ? ` scale(${n(el.scale)})` : ""}`;
    const data = options.interactive ? ` data-el-id="${el.id}"` : "";
    return `<g${data} transform="${transform}"${el.opacity < 1 ? ` opacity="${n(el.opacity)}"` : ""}>${renderStampElement(el, design.ink, prefix)}</g>`;
  }).join("");
  const pixelWidth = Math.min(8000, Math.max(16, Math.round(options.pixelWidth ?? design.width)));
  const pixelHeight = Math.round((pixelWidth * design.height) / design.width);
  const tilt = design.tilt ? ` transform="rotate(${n(design.tilt)} ${n(design.width / 2)} ${n(design.height / 2)})"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelWidth}" height="${pixelHeight}" viewBox="0 0 ${design.width} ${design.height}" role="img" aria-label="${escapeXml(design.name)}">`
    + (defs.length ? `<defs>${defs.join("")}</defs>` : "")
    + `<g${tilt}${design.opacity < 1 ? ` opacity="${n(design.opacity)}"` : ""}${design.distress > 0 ? ` filter="url(#${prefix}worn)"` : ""}>${body}</g></svg>`;
}

/** File-system safe base name for exports. */
export function stampFileName(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "pactora-tampon";
}

/** Largest font size (capped) at which `value` fits in `maxWidth` design units. */
export function fitFontSize(value: string, maxSize: number, maxWidth: number): number {
  const longest = Math.max(1, ...value.split("\n").map((line) => line.length));
  return Math.max(12, Math.round(Math.min(maxSize, maxWidth / (longest * 0.64))));
}

export function createStampElementId(existing: Iterable<string>): string {
  const used = new Set(existing);
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const id = `el-${Math.random().toString(36).slice(2, 10)}`;
    if (!used.has(id)) return id;
  }
  throw new Error("Unable to allocate a stamp element id");
}

type NewElement = { id: string; x: number; y: number; rotation: 0; scale: 1; opacity: 1; hidden: false };

/** Default element of each kind, centred on the canvas. */
export function createStampElement(design: StampDesign, kind: "frame" | "text" | "arc" | "ornament", variant?: string): StampElement {
  const common: NewElement = { id: createStampElementId(design.elements.map((el) => el.id)), x: design.width / 2, y: design.height / 2, rotation: 0, scale: 1, opacity: 1, hidden: false };
  const short = Math.min(design.width, design.height);
  if (kind === "frame") {
    const shape = (variant && variant in stampFrameShapes ? variant : "circle") as StampFrameShape;
    const square = shape === "circle" || shape === "scalloped" || shape === "hexagon" || shape === "octagon";
    return { ...common, type: "frame", shape, width: square ? short * 0.8 : design.width * 0.8, height: square ? short * 0.8 : design.height * 0.7, strokeWidth: 12, border: "solid", filled: false };
  }
  if (kind === "text") return { ...common, type: "text", text: "VOTRE TEXTE", fontSize: Math.round(short * 0.08), font: "sans", bold: true, italic: false, uppercase: false, letterSpacing: 2 };
  if (kind === "arc") return { ...common, type: "arc", text: "TEXTE COURBÉ", fontSize: Math.round(short * 0.055), font: "sans", bold: true, italic: false, uppercase: true, letterSpacing: 4, radius: short * 0.34, side: variant === "bottom" ? "bottom" : "top" };
  const ornament = (variant && variant in stampOrnaments ? variant : "star") as StampOrnamentKind;
  const wide = ornament === "line" || ornament === "doubleLine";
  return { ...common, type: "ornament", kind: ornament, size: wide ? design.width * 0.5 : short * 0.08, strokeWidth: 6 };
}

export interface StampPresetInput {
  id: string; name: string; shape: "circle" | "oval" | "rectangle";
  color: "navy" | "black" | "green" | "red"; topLine: string; centerText: string; bottomLine: string;
}

const presetInk: Record<StampPresetInput["color"], string> = { navy: "#18284b", black: "#242424", green: "#24664d", red: "#9c3434" };

/** Builds an editable design from a catalogue preset and the organisation name. */
export function designFromPreset(preset: StampPresetInput, organizationName: string): StampDesign {
  const organization = (organizationName.trim() || "VOTRE ORGANISATION").slice(0, 48);
  const el = { rotation: 0, scale: 1, opacity: 1, hidden: false } as const;
  const font = { font: "sans", bold: true, italic: false } as const;
  const ink = presetInk[preset.color];
  if (preset.shape === "circle") {
    return stampDesignSchema.parse({
      version: 1, name: preset.name, width: 1000, height: 1000, ink, opacity: 1, tilt: 0, distress: 0,
      elements: [
        { ...el, id: "frame-outer", type: "frame", shape: "circle", x: 500, y: 500, width: 900, height: 900, strokeWidth: 16, border: "thickthin", filled: false },
        { ...el, id: "frame-inner", type: "frame", shape: "circle", x: 500, y: 500, width: 580, height: 580, strokeWidth: 5, border: "solid", filled: false },
        { ...el, ...font, id: "organization", type: "arc", x: 500, y: 500, text: organization, fontSize: Math.min(58, fitFontSize(organization, 58, 1000)), uppercase: true, letterSpacing: 5, radius: 322, side: "top" },
        { ...el, ...font, id: "bottom-line", type: "arc", x: 500, y: 500, text: preset.bottomLine, fontSize: Math.min(40, fitFontSize(preset.bottomLine, 40, 760)), uppercase: true, letterSpacing: 4, radius: 372, side: "bottom" },
        { ...el, id: "star-left", type: "ornament", kind: "star", x: 146, y: 500, size: 40, strokeWidth: 6 },
        { ...el, id: "star-right", type: "ornament", kind: "star", x: 854, y: 500, size: 40, strokeWidth: 6 },
        { ...el, ...font, id: "top-line", type: "text", x: 500, y: 395, text: preset.topLine, fontSize: fitFontSize(preset.topLine, 36, 440), uppercase: true, letterSpacing: 1 },
        { ...el, id: "rule", type: "ornament", kind: "line", x: 500, y: 438, size: 360, strokeWidth: 4 },
        { ...el, ...font, id: "center", type: "text", x: 500, y: 520, text: preset.centerText, fontSize: fitFontSize(preset.centerText, 96, 470), uppercase: true, letterSpacing: 1 },
        { ...el, id: "dots", type: "ornament", kind: "dots", x: 500, y: 620, size: 90, strokeWidth: 6 },
      ],
    });
  }
  const oval = preset.shape === "oval";
  const inner = oval ? 760 : 940;
  return stampDesignSchema.parse({
    version: 1, name: preset.name, width: 1200, height: 800, ink, opacity: 1, tilt: 0, distress: 0,
    elements: [
      { ...el, id: "frame-outer", type: "frame", shape: oval ? "ellipse" : "rounded", x: 600, y: 400, width: 1120, height: oval ? 720 : 560, strokeWidth: 16, border: "thickthin", filled: false },
      { ...el, ...font, id: "organization", type: "text", x: 600, y: oval ? 235 : 225, text: organization, fontSize: fitFontSize(organization, 50, oval ? 620 : inner), uppercase: true, letterSpacing: 2 },
      { ...el, id: "rule", type: "ornament", kind: "line", x: 600, y: oval ? 285 : 275, size: oval ? 700 : 880, strokeWidth: 5 },
      { ...el, ...font, id: "center", type: "text", x: 600, y: 390, text: preset.centerText, fontSize: fitFontSize(preset.centerText, 120, inner), uppercase: true, letterSpacing: 3 },
      { ...el, id: "rule-bottom", type: "ornament", kind: "line", x: 600, y: oval ? 490 : 495, size: oval ? 700 : 880, strokeWidth: 5 },
      { ...el, ...font, id: "top-line", type: "text", x: 600, y: oval ? 540 : 548, text: preset.topLine, fontSize: fitFontSize(preset.topLine, 38, oval ? 600 : inner), uppercase: true, letterSpacing: 2 },
      { ...el, ...font, id: "bottom-line", type: "text", x: 600, y: oval ? 598 : 606, text: preset.bottomLine, fontSize: fitFontSize(preset.bottomLine, 28, oval ? 480 : inner), bold: false, uppercase: true, letterSpacing: 3 },
    ],
  });
}

/** Empty canvas for a design started from scratch. */
export function createBlankStampDesign(name: string, width = 1000, height = 1000): StampDesign {
  return stampDesignSchema.parse({ version: 1, name: name.trim().slice(0, 120) || "Tampon sans nom", width, height, ink: "#18284b", opacity: 1, tilt: 0, distress: 0, elements: [] });
}
