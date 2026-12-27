"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from "react";

const MAX_LOGO_ASSET_BYTES = 2 * 1024 * 1024;

const palettes = [
  { name: "PACTORA", colors: ["#111B38", "#4722D9", "#174FDC"] },
  { name: "Émeraude", colors: ["#123B35", "#20A486", "#D5F2E3"] },
  { name: "Minéral", colors: ["#242A35", "#6B7280", "#E7E8EC"] },
  { name: "Terre", colors: ["#442C25", "#C16B45", "#E9C9A6"] },
];
const marks = ["monogram", "orbit", "spark", "frame"] as const;

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character] || character);
}

type EditablePathPoint = { x: number; y: number };

function getEditablePathPoints(d: string): EditablePathPoint[] | null {
  // Keep the lightweight polyline editor for simple absolute M/L paths.
  if (/^[\sML0-9eE+.,-]+$/.test(d) && !/[Zz]/.test(d)) {
    const tokens = d.match(/[ML]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi);
    if (!tokens) return null;
    const points: EditablePathPoint[] = [];
    let cursor = 0;
    let command: "M" | "L" | null = null;
    while (cursor < tokens.length) {
      if (/^[ML]$/i.test(tokens[cursor])) command = tokens[cursor++].toUpperCase() as "M" | "L";
      if (!command || cursor + 1 >= tokens.length || /^[ML]$/i.test(tokens[cursor])) return null;
      const x = Number(tokens[cursor++]), y = Number(tokens[cursor++]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      points.push({ x, y });
      if (command === "M") command = "L";
    }
    return points.length >= 2 ? points : null;
  }

  // Normalize every SVG path command to absolute cubic Bézier anchors. This
  // makes imported Illustrator/Inkscape paths editable with one consistent model.
  if (d.length > 12000 || !/^[\s,0-9eE+\-.AaCcHhLlMmQqSsTtVvZz]+$/.test(d)) return null;
  const tokens = d.match(/[AaCcHhLlMmQqSsTtVvZz]|[-+]?(?:\d*\.?\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return null;
  const points: EditablePathPoint[] = [];
  let cursor = 0;
  let command = "";
  let x = 0, y = 0, startX = 0, startY = 0;
  let previousCubic: EditablePathPoint | null = null;
  let previousQuadratic: EditablePathPoint | null = null;
  let previousCommand = "";
  const isCommand = (token: string) => /^[AaCcHhLlMmQqSsTtVvZz]$/.test(token);
  const read = () => {
    const value = Number(tokens[cursor++]);
    if (!Number.isFinite(value)) throw new Error("Invalid SVG path number");
    return value;
  };
  const line = (nextX: number, nextY: number) => {
    const dx = nextX - x, dy = nextY - y;
    points.push({ x: x + dx / 3, y: y + dy / 3 }, { x: x + dx * 2 / 3, y: y + dy * 2 / 3 }, { x: nextX, y: nextY });
    x = nextX; y = nextY;
  };
  const cubic = (c1x: number, c1y: number, c2x: number, c2y: number, nextX: number, nextY: number) => {
    points.push({ x: c1x, y: c1y }, { x: c2x, y: c2y }, { x: nextX, y: nextY });
    x = nextX; y = nextY;
  };
  const arc = (rxInput: number, ryInput: number, rotation: number, largeArc: number, sweep: number, nextX: number, nextY: number) => {
    let rx = Math.abs(rxInput), ry = Math.abs(ryInput);
    if (!rx || !ry || (Math.abs(nextX - x) < 1e-9 && Math.abs(nextY - y) < 1e-9)) {
      if (Math.abs(nextX - x) >= 1e-9 || Math.abs(nextY - y) >= 1e-9) line(nextX, nextY);
      return;
    }
    const phi = rotation * Math.PI / 180, cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
    const dx = (x - nextX) / 2, dy = (y - nextY) / 2;
    const xp = cosPhi * dx + sinPhi * dy, yp = -sinPhi * dx + cosPhi * dy;
    const lambda = xp * xp / (rx * rx) + yp * yp / (ry * ry);
    if (lambda > 1) { const factor = Math.sqrt(lambda); rx *= factor; ry *= factor; }
    const numerator = Math.max(0, rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp);
    const denominator = rx * rx * yp * yp + ry * ry * xp * xp;
    const sign = largeArc === sweep ? -1 : 1;
    const coefficient = denominator ? sign * Math.sqrt(numerator / denominator) : 0;
    const cxp = coefficient * (rx * yp / ry), cyp = coefficient * (-ry * xp / rx);
    const cx = cosPhi * cxp - sinPhi * cyp + (x + nextX) / 2;
    const cy = sinPhi * cxp + cosPhi * cyp + (y + nextY) / 2;
    const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const ux = (xp - cxp) / rx, uy = (yp - cyp) / ry;
    const vx = (-xp - cxp) / rx, vy = (-yp - cyp) / ry;
    let theta = Math.atan2(uy, ux);
    let delta = angle(ux, uy, vx, vy);
    if (!sweep && delta > 0) delta -= Math.PI * 2;
    if (sweep && delta < 0) delta += Math.PI * 2;
    const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
    const step = delta / segments;
    const pointAt = (t: number) => ({ x: cx + rx * Math.cos(t) * cosPhi - ry * Math.sin(t) * sinPhi, y: cy + rx * Math.cos(t) * sinPhi + ry * Math.sin(t) * cosPhi });
    const tangentAt = (t: number) => ({ x: -rx * Math.sin(t) * cosPhi - ry * Math.cos(t) * sinPhi, y: -rx * Math.sin(t) * sinPhi + ry * Math.cos(t) * cosPhi });
    for (let index = 0; index < segments; index += 1) {
      const nextTheta = theta + step;
      const alpha = 4 / 3 * Math.tan(step / 4);
      const p1 = pointAt(theta), p2 = pointAt(nextTheta), t1 = tangentAt(theta), t2 = tangentAt(nextTheta);
      cubic(p1.x + alpha * t1.x, p1.y + alpha * t1.y, p2.x - alpha * t2.x, p2.y - alpha * t2.y, index === segments - 1 ? nextX : p2.x, index === segments - 1 ? nextY : p2.y);
      theta = nextTheta;
    }
  };

  try {
    while (cursor < tokens.length) {
      if (isCommand(tokens[cursor])) command = tokens[cursor++];
      if (!command) return null;
      const relative = command !== command.toUpperCase();
      const upper = command.toUpperCase();
      if (upper === "Z") {
        if (points.length > 1 && (Math.abs(x - startX) > 1e-9 || Math.abs(y - startY) > 1e-9)) line(startX, startY);
        x = startX; y = startY; previousCubic = null; previousQuadratic = null; previousCommand = "Z"; command = "";
        continue;
      }
      const baseX = x, baseY = y;
      if (upper === "M") {
        const nextX = read() + (relative ? baseX : 0), nextY = read() + (relative ? baseY : 0);
        if (points.length) return null; // Multiple subpaths need a compound-path model.
        points.push({ x: nextX, y: nextY }); x = startX = nextX; y = startY = nextY;
        command = relative ? "l" : "L"; previousCubic = null; previousQuadratic = null; previousCommand = "M";
        continue;
      }
      if (!points.length) return null;
      if (upper === "L") {
        const nx = read() + (relative ? baseX : 0), ny = read() + (relative ? baseY : 0); line(nx, ny);
      } else if (upper === "H") {
        const nx = read() + (relative ? baseX : 0); line(nx, y);
      } else if (upper === "V") {
        const ny = read() + (relative ? baseY : 0); line(x, ny);
      } else if (upper === "C") {
        const c1x = read() + (relative ? baseX : 0), c1y = read() + (relative ? baseY : 0);
        const c2x = read() + (relative ? baseX : 0), c2y = read() + (relative ? baseY : 0);
        const nx = read() + (relative ? baseX : 0), ny = read() + (relative ? baseY : 0);
        cubic(c1x,c1y,c2x,c2y,nx,ny); previousCubic = {x:c2x,y:c2y};
      } else if (upper === "S") {
        const c1 = previousCommand === "C" || previousCommand === "S" ? {x:2*baseX-(previousCubic?.x ?? baseX),y:2*baseY-(previousCubic?.y ?? baseY)} : {x:baseX,y:baseY};
        const c2x = read() + (relative ? baseX : 0), c2y = read() + (relative ? baseY : 0);
        const nx = read() + (relative ? baseX : 0), ny = read() + (relative ? baseY : 0);
        cubic(c1.x,c1.y,c2x,c2y,nx,ny); previousCubic = {x:c2x,y:c2y};
      } else if (upper === "Q") {
        const qx = read() + (relative ? baseX : 0), qy = read() + (relative ? baseY : 0);
        const nx = read() + (relative ? baseX : 0), ny = read() + (relative ? baseY : 0);
        cubic(baseX + 2/3*(qx-baseX),baseY + 2/3*(qy-baseY),nx + 2/3*(qx-nx),ny + 2/3*(qy-ny),nx,ny); previousQuadratic = {x:qx,y:qy};
      } else if (upper === "T") {
        const q: EditablePathPoint = previousCommand === "Q" || previousCommand === "T" ? {x:2*baseX-(previousQuadratic?.x ?? baseX),y:2*baseY-(previousQuadratic?.y ?? baseY)} : {x:baseX,y:baseY};
        const nx = read() + (relative ? baseX : 0), ny = read() + (relative ? baseY : 0);
        cubic(baseX + 2/3*(q.x-baseX),baseY + 2/3*(q.y-baseY),nx + 2/3*(q.x-nx),ny + 2/3*(q.y-ny),nx,ny); previousQuadratic = q;
      } else if (upper === "A") {
        const rx = read(), ry = read(), rotation = read(), largeArc = read(), sweep = read();
        const nx = read() + (relative ? baseX : 0), ny = read() + (relative ? baseY : 0);
        if (![0,1].includes(largeArc) || ![0,1].includes(sweep)) return null;
        arc(rx,ry,rotation,largeArc,sweep,nx,ny);
      } else return null;
      if (upper !== "C" && upper !== "S") previousCubic = null;
      if (upper !== "Q" && upper !== "T") previousQuadratic = null;
      previousCommand = upper;
      if (cursor < tokens.length && !isCommand(tokens[cursor]) && !/[MmLlHhVvCcSsQqTtAa]/.test(command)) return null;
    }
  } catch {
    return null;
  }
  if (points.length < 4 || (points.length - 1) % 3 !== 0) return null;
  return points;
}

function isClosedEditablePath(d: string) {
  return /[Zz]\s*$/.test(d.trim());
}

function isCubicEditablePath(d: string) {
  return !/^[\sML0-9eE+.,-]+$/.test(d) && !!getEditablePathPoints(d);
}
function serializeEditablePathPoints(points: EditablePathPoint[], cubic = false, closed = false) {
  if (cubic && points.length >= 4 && (points.length - 1) % 3 === 0) {
    let d = "M " + points[0].x.toFixed(2) + " " + points[0].y.toFixed(2);
    for (let index = 1; index < points.length; index += 3) {
      d += " C " + points[index].x.toFixed(2) + " " + points[index].y.toFixed(2)
        + " " + points[index + 1].x.toFixed(2) + " " + points[index + 1].y.toFixed(2)
        + " " + points[index + 2].x.toFixed(2) + " " + points[index + 2].y.toFixed(2);
    }
    return d + (closed ? " Z" : "");
  }
  return points.map((point, index) => (index === 0 ? "M " : "L ") + point.x.toFixed(2) + " " + point.y.toFixed(2)).join(" ") + (closed ? " Z" : "");
}

type ImportedSvgPath = { d: string; color: string; width: number; fillColor?: string; fillRule?: "nonzero" | "evenodd"; svgTransform?: string; opacity?: number; fillOpacity?: number; strokeOpacity?: number };
const SVG_NUMBER = "[-+]?(?:\\d*\\.)?\\d+(?:[eE][-+]?\\d+)?";
function safeSvgColor(value: string | null, fallback: string) {
  if (!value || value === "none") return value === "none" ? "none" : fallback;
  const color = value.trim().toLowerCase();
  const named: Record<string, string> = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080", navy: "#000080", teal: "#008080", lime: "#00ff00", maroon: "#800000", silver: "#c0c0c0" };
  if (named[color]) return named[color];
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) return "#" + color.slice(1).split("").map((part) => part + part).join("");
  return fallback;
}
function safeSvgTransform(value: string) {
  const source = value.trim();
  if (!source) return "";
  if (!/^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\(\s*[-+0-9.eE,\s]+\)\s*)+$/.test(source)) throw new Error("Transformation SVG non prise en charge ou non sûre.");
  const calls = source.match(/(matrix|translate|scale|rotate|skewX|skewY)\(([^)]*)\)/g) ?? [];
  if (!calls.length) throw new Error("Transformation SVG invalide.");
  for (const call of calls) {
    const name = call.slice(0, call.indexOf("("));
    const values = call.slice(call.indexOf("(") + 1, -1).trim().split(/[\s,]+/).map(Number);
    const expected = name === "matrix" ? [6] : name === "translate" || name === "scale" ? [1, 2] : name === "rotate" ? [1, 3] : [1];
    if (!expected.includes(values.length) || values.some((number) => !Number.isFinite(number) || Math.abs(number) > 100000)) throw new Error("Paramètres de transformation SVG invalides.");
  }
  return source;
}
function svgShapePath(element: Element): string | null {
  const attr = (name: string, fallback = 0) => { const raw = element.getAttribute(name); if (raw === null || raw.trim() === "") return fallback; const value = Number(raw); return Number.isFinite(value) ? value : fallback; };
  const tag = element.localName.toLowerCase();
  if (tag === "path") return element.getAttribute("d");
  if (tag === "line") return `M ${attr("x1")} ${attr("y1")} L ${attr("x2")} ${attr("y2")}`;
  if (tag === "rect") {
    const x=attr("x"), y=attr("y"), w=attr("width"), h=attr("height"), rx=Math.min(Math.max(0,attr("rx",attr("ry"))),w/2), ry=Math.min(Math.max(0,attr("ry",rx)),h/2);
    if (w <= 0 || h <= 0) return null;
    if (!rx || !ry) return `M ${x} ${y} H ${x+w} V ${y+h} H ${x} Z`;
    return `M ${x+rx} ${y} H ${x+w-rx} A ${rx} ${ry} 0 0 1 ${x+w} ${y+ry} V ${y+h-ry} A ${rx} ${ry} 0 0 1 ${x+w-rx} ${y+h} H ${x+rx} A ${rx} ${ry} 0 0 1 ${x} ${y+h-ry} V ${y+ry} A ${rx} ${ry} 0 0 1 ${x+rx} ${y} Z`;
  }
  if (tag === "circle" || tag === "ellipse") {
    const cx=attr("cx"), cy=attr("cy"), rx=tag === "circle" ? attr("r") : attr("rx"), ry=tag === "circle" ? rx : attr("ry");
    if (rx <= 0 || ry <= 0) return null;
    return `M ${cx-rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx+rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx-rx} ${cy} Z`;
  }
  if (tag === "polyline" || tag === "polygon") {
    const values=(element.getAttribute("points") ?? "").match(new RegExp(SVG_NUMBER,"g"))?.map(Number) ?? [];
    if (values.length < 4 || values.length % 2 || values.some((number)=>!Number.isFinite(number))) return null;
    return values.reduce((path, value, index) => path + (index % 2 ? " " + value : (index === 0 ? "M " : " L ") + value), "") + (tag === "polygon" ? " Z" : "");
  }
  return null;
}
function importSvgDocument(source: string): ImportedSvgPath[] {
  if (source.length > 5 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) throw new Error("SVG trop volumineux ou contenant une déclaration interdite.");
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  if (document.querySelector("parsererror")) throw new Error("Le fichier SVG est mal formé.");
  const root = document.documentElement;
  if (root.localName.toLowerCase() !== "svg") throw new Error("Le fichier doit avoir une racine SVG.");
  const forbidden = new Set(["script","foreignobject","iframe","object","embed","image","use","style","animate","animatemotion","animatetransform","set"]);
  if (Array.from(root.querySelectorAll("*")).some((node) => forbidden.has(node.localName.toLowerCase()) || Array.from(node.attributes).some((attribute) => /^on/i.test(attribute.name)))) throw new Error("Le SVG contient du contenu actif ou des ressources externes non autorisées.");
  const nodes = [root, ...Array.from(root.querySelectorAll("*"))];
  if (nodes.length > 1000) throw new Error("Le SVG dépasse la limite de 1 000 éléments.");
  const viewBox = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const width = Number(root.getAttribute("width")) || 900, height = Number(root.getAttribute("height")) || 300;
  const box = viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0 ? viewBox : [0,0,width,height];
  const scale = Math.min(900 / box[2], 300 / box[3]);
  const offsetX = (900 - box[2] * scale) / 2, offsetY = (300 - box[3] * scale) / 2;
  const rootTransform = scale === 1 && offsetX === 0 && offsetY === 0 && box[0] === 0 && box[1] === 0 ? "" : `translate(${offsetX} ${offsetY}) scale(${scale}) translate(${-box[0]} ${-box[1]})`;
  safeSvgTransform(rootTransform);
  const output: ImportedSvgPath[] = [];
  function walk(element: Element, inheritedTransform: string, inheritedFill: string, inheritedStroke: string, inheritedWidth: number, inheritedOpacity: number, inheritedFillOpacity: number, inheritedStrokeOpacity: number, inheritedFillRule: "nonzero" | "evenodd") {
    const tag=element.localName.toLowerCase();
    if (tag === "defs" || tag === "title" || tag === "desc" || tag === "metadata") return;
    const style = new Map<string, string>((element.getAttribute("style") ?? "").split(";").map((entry): [string, string] => { const separator = entry.indexOf(":"); return separator < 0 ? ["", ""] : [entry.slice(0, separator).trim().toLowerCase(), entry.slice(separator + 1).trim()]; }).filter(([key, value]) => !!key && !!value));
    const property = (name: string) => style.get(name) ?? element.getAttribute(name);
    const localTransform=safeSvgTransform(element.getAttribute("transform") ?? "");
    const transform=[inheritedTransform,localTransform].filter(Boolean).join(" ");
    if (transform.length > 1000) throw new Error("La hiérarchie de transformations SVG est trop profonde.");
    const fill=safeSvgColor(property("fill"),inheritedFill);
    const stroke=safeSvgColor(property("stroke"),inheritedStroke);
    const widthValue=Number(property("stroke-width"));
    const strokeWidth=property("stroke-width") !== null && Number.isFinite(widthValue) ? Math.max(0,Math.min(24,widthValue)) : inheritedWidth;
    const opacityValue=Number(property("opacity"));
    const opacity=property("opacity") !== null && Number.isFinite(opacityValue) ? inheritedOpacity * Math.max(0,Math.min(1,opacityValue)) : inheritedOpacity;
    const fillOpacityValue=Number(property("fill-opacity")), strokeOpacityValue=Number(property("stroke-opacity"));
    const fillOpacity=property("fill-opacity") !== null && Number.isFinite(fillOpacityValue) ? Math.max(0,Math.min(1,fillOpacityValue)) : inheritedFillOpacity;
    const strokeOpacity=property("stroke-opacity") !== null && Number.isFinite(strokeOpacityValue) ? Math.max(0,Math.min(1,strokeOpacityValue)) : inheritedStrokeOpacity;
    const fillRule=property("fill-rule") === "evenodd" ? "evenodd" : inheritedFillRule;
    if (["path","rect","circle","ellipse","line","polyline","polygon"].includes(tag)) {
      const d=svgShapePath(element);
      if (!d || d.length > 12000 || !/^[MmLlHhVvAaCcSsQqTtZz0-9eE.,+\-\s]+$/.test(d)) return;
      if (fill === "none" && stroke === "none") return;
      output.push({ d, color: stroke !== "none" ? stroke : "#111827", width: stroke === "none" ? 0 : strokeWidth, ...(fill !== "none" ? {fillColor:fill} : {}), fillRule, ...(transform ? {svgTransform:transform} : {}), opacity, fillOpacity, strokeOpacity });
      return;
    }
    for (const child of Array.from(element.children)) walk(child,transform,fill,stroke,strokeWidth,opacity,fillOpacity,strokeOpacity,fillRule);
  }
  walk(root,rootTransform,"#000000","none",1,1,1,1,"nonzero");
  if (!output.length) throw new Error("Aucune forme vectorielle exploitable trouvée dans ce SVG.");
  if (output.length > 300) throw new Error("Le SVG contient plus de 300 tracés. Simplifiez-le avant import.");
  return output;
}

export function LogoStudio({ initialName = "PACTORA", organizationId }: { initialName?: string; organizationId: string }) {
  const [name, setName] = useState(initialName);
  const [tagline, setTagline] = useState("L’activité, en toute maîtrise.");
  const [mark, setMark] = useState<(typeof marks)[number]>("orbit");
  const [palette, setPalette] = useState(0);
  const [font, setFont] = useState("Manrope");
  const [shape, setShape] = useState("rounded");
  const [vectorPaths, setVectorPaths] = useState<Array<{ d: string; color: string; width: number; x?: number; y?: number; rotation?: number; scale?: number; groupId?: string; fillColor?: string; fillRule?: "nonzero" | "evenodd"; svgTransform?: string; opacity?: number; fillOpacity?: number; strokeOpacity?: number }>>([]);
  const [selectedPathIndices, setSelectedPathIndices] = useState<number[]>([]);
  const [textLayers, setTextLayers] = useState<Array<{ text: string; x: number; y: number; size: number; color: string; opacity: number; weight: number }>>([]);
  const [imageLayers, setImageLayers] = useState<Array<{ name: string; dataUrl: string; x: number; y: number; width: number; height: number; opacity: number }>>([]);
  const [libraryAssets, setLibraryAssets] = useState<Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; url: string | null }>>([]);
  const [logoProjects, setLogoProjects] = useState<Array<{ id: string; name: string; sizeBytes: number; createdAt: string; url: string | null }>>([]);
  const [logoProjectActionId, setLogoProjectActionId] = useState<string | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);
  const [draftText, setDraftText] = useState("Votre texte");
  const [textColor, setTextColor] = useState("#111B38");
  const [textSize, setTextSize] = useState(32);
  const [selectedTextIndex, setSelectedTextIndex] = useState<number | null>(null);
  const [gradientEnabled, setGradientEnabled] = useState(false);
  const [gradientStart, setGradientStart] = useState("#4722D9");
  const [gradientEnd, setGradientEnd] = useState("#20A486");
  const [penColor, setPenColor] = useState("#4722D9");
  const [penWidth, setPenWidth] = useState(8);
  const [activePath, setActivePath] = useState<{ d: string; color: string; width: number } | null>(null);
  const [selectedPathIndex, setSelectedPathIndex] = useState<number | null>(null);
  const [selectedPathPointIndex, setSelectedPathPointIndex] = useState<number | null>(null);
  const drawingPointer = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const colors = palettes[palette].colors;
  const initials = (name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("") || "P").toUpperCase();
  const svg = useMemo(() => {
    const [dark, accent, light] = colors;
    const outer = shape === "circle" ? '<circle cx="80" cy="80" r="68" fill="' + dark + '"/>' : shape === "square" ? '<rect x="12" y="12" width="136" height="136" fill="' + dark + '"/>' : '<rect x="12" y="12" width="136" height="136" rx="38" fill="' + dark + '"/>';
    const glyph = mark === "monogram" ? '<text x="80" y="101" text-anchor="middle" font-size="62" font-weight="800" fill="' + light + '">' + escapeXml(initials) + '</text>' : mark === "orbit" ? '<circle cx="80" cy="80" r="39" fill="none" stroke="' + light + '" stroke-width="8"/><ellipse cx="80" cy="80" rx="58" ry="22" transform="rotate(-34 80 80)" fill="none" stroke="' + accent + '" stroke-width="9"/><circle cx="119" cy="47" r="8" fill="' + light + '"/>' : mark === "spark" ? '<path d="M80 24 94 65 136 80 94 95 80 136 66 95 24 80 66 65Z" fill="' + light + '"/><circle cx="119" cy="43" r="8" fill="' + accent + '"/>' : '<path d="M43 48h74v64H43z" fill="none" stroke="' + light + '" stroke-width="9"/><path d="M57 94 77 74l15 14 19-25" fill="none" stroke="' + accent + '" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>';
    const customPaths = vectorPaths.map((item) => '<path d="' + escapeXml(item.d) + '" transform="translate(' + (item.x ?? 0) + ' ' + (item.y ?? 0) + ') translate(450 150) rotate(' + (item.rotation ?? 0) + ') scale(' + (item.scale ?? 1) + ') translate(-450 -150) ' + escapeXml(item.svgTransform ?? "") + '" fill="' + (item.fillColor ?? "none") + '" fill-rule="' + (item.fillRule ?? "nonzero") + '" fill-opacity="' + (item.opacity ?? 1) * (item.fillOpacity ?? 1) + '" stroke="' + (item.width > 0 ? (gradientEnabled ? "url(#logo-gradient)" : item.color) : "none") + '" stroke-width="' + item.width + '" stroke-opacity="' + (item.opacity ?? 1) * (item.strokeOpacity ?? 1) + '" stroke-linecap="round" stroke-linejoin="round"/>').join("");
    const customImages = imageLayers.map((item) => '<image href="' + item.dataUrl + '" x="' + item.x + '" y="' + item.y + '" width="' + item.width + '" height="' + item.height + '" opacity="' + item.opacity + '" preserveAspectRatio="xMidYMid meet"/>').join("");
    const customTexts = textLayers.map((item) => '<text x="' + item.x + '" y="' + item.y + '" font-family="' + font + ',Arial,sans-serif" font-size="' + item.size + '" font-weight="' + item.weight + '" fill="' + item.color + '" opacity="' + item.opacity + '">' + escapeXml(item.text) + '</text>').join("");
    const gradient = '<defs><linearGradient id="logo-gradient" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="' + gradientStart + '"/><stop offset="100%" stop-color="' + gradientEnd + '"/></linearGradient></defs>';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300" viewBox="0 0 900 300">' + gradient + '<rect width="900" height="300" rx="28" fill="#fff"/><g transform="translate(42 70)">' + outer + glyph + '</g><text x="225" y="157" font-family="' + font + ',Arial,sans-serif" font-size="68" font-weight="800" letter-spacing="-2" fill="' + dark + '">' + escapeXml(name || "Votre marque") + '</text><text x="229" y="205" font-family="' + font + ',Arial,sans-serif" font-size="24" fill="' + accent + '">' + escapeXml(tagline) + '</text><g>' + customPaths + customImages + customTexts + '</g></svg>';
  }, [colors, font, gradientEnabled, gradientEnd, gradientStart, imageLayers, initials, mark, name, shape, tagline, textLayers, vectorPaths]);

  const loadLibraryAssets = useCallback(async () => {
    setLibraryLoading(true); setLibraryError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json() as { error?: string; assets?: Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; createdAt: string; url: string | null }> };
      if (!response.ok) throw new Error(result.error || "Impossible de charger la bibliothèque.");
      const assets = result.assets ?? [];
      setLibraryAssets(assets.filter((asset) => ["image/png", "image/jpeg", "image/webp"].includes(asset.mimeType) && asset.category !== "logo_project" && asset.url));
      setLogoProjects(assets.filter((asset) => asset.category === "logo_project" && asset.mimeType === "application/json").map((asset) => ({ id: asset.id, name: asset.name, sizeBytes: asset.sizeBytes, createdAt: asset.createdAt, url: asset.url })));
    } catch (cause) { setLibraryError(cause instanceof Error ? cause.message : "Chargement impossible."); }
    finally { setLibraryLoading(false); }
  }, [organizationId]);

  useEffect(() => { void loadLibraryAssets(); }, [loadLibraryAssets]);

  async function insertLibraryAsset(asset: (typeof libraryAssets)[number]) {
    if (!asset.url) return;
    if (imageLayers.length >= 30) { setLibraryError("Un projet peut contenir au maximum 30 calques image."); return; }
    if (asset.sizeBytes > MAX_LOGO_ASSET_BYTES) { setLibraryError("Cette ressource dépasse 2 Mo. Réduisez-la avant insertion."); return; }
    try {
      const response = await fetch(asset.url, { credentials: "same-origin" });
      if (!response.ok) throw new Error("Téléchargement de la ressource impossible.");
      const blob = await response.blob();
      if (blob.size < 1 || blob.size > MAX_LOGO_ASSET_BYTES || !["image/png", "image/jpeg", "image/webp"].includes(blob.type)) throw new Error("Format ou taille non autorisé.");
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture impossible.")); reader.onerror = () => reject(new Error("Lecture impossible.")); reader.readAsDataURL(blob); });
      const currentImageBytes = imageLayers.reduce((total, item) => total + item.dataUrl.length, 0);
      if (currentImageBytes + dataUrl.length > 9 * 1024 * 1024) throw new Error("Le projet approche la limite de 10 Mo. Retirez un calque ou utilisez une image plus légère.");
      const image = new Image(); image.src = dataUrl; await image.decode();
      const scale = Math.min(1, 260 / image.naturalWidth, 220 / image.naturalHeight);
      setImageLayers((items) => [...items, { name: asset.name, dataUrl, x: 320, y: 40 + (items.length % 3) * 12, width: Math.max(1, Math.round(image.naturalWidth * scale)), height: Math.max(1, Math.round(image.naturalHeight * scale)), opacity: 1 }]);
      setSelectedImageIndex(imageLayers.length);
      setLibraryError(""); setMessage(`« ${asset.name} » inséré comme calque image et intégré aux exports.`);
    } catch (cause) { setLibraryError(cause instanceof Error ? cause.message : "Insertion impossible."); }
  }

  function selectPathLayer(index: number, additive = false) {
    const item = vectorPaths[index]; if (!item) return;
    const members = item.groupId ? vectorPaths.map((path, i) => path.groupId === item.groupId ? i : -1).filter((i) => i >= 0) : [index];
    const allSelected = members.every((member) => selectedPathIndices.includes(member));
    const next = !additive ? members : allSelected ? selectedPathIndices.filter((member) => !members.includes(member)) : [...new Set([...selectedPathIndices, ...members])].sort((a, b) => a - b);
    setSelectedPathIndices(next);
    setSelectedPathIndex(next.includes(index) ? index : next[next.length - 1] ?? null);
    setSelectedPathPointIndex(null); setSelectedImageIndex(null); setSelectedTextIndex(null);
  }
  function getPathBounds(item: (typeof vectorPaths)[number]) {
    if (item.svgTransform) return null;
    const points = getEditablePathPoints(item.d); if (!points?.length) return null;
    const angle = (item.rotation ?? 0) * Math.PI / 180, scale = item.scale ?? 1;
    const p = points.map((point) => { const x = (point.x - 450) * scale, y = (point.y - 150) * scale; return { x: (item.x ?? 0) + 450 + x * Math.cos(angle) - y * Math.sin(angle), y: (item.y ?? 0) + 150 + x * Math.sin(angle) + y * Math.cos(angle) }; });
    return { left: Math.min(...p.map(v => v.x)), right: Math.max(...p.map(v => v.x)), top: Math.min(...p.map(v => v.y)), bottom: Math.max(...p.map(v => v.y)) };
  }
  function groupSelectedPaths() {
    const indices = selectedPathIndices.length ? selectedPathIndices : selectedPathIndex === null ? [] : [selectedPathIndex]; if (indices.length < 2) return;
    const groupId = `grp-${crypto.randomUUID()}`;
    setVectorPaths(items => items.map((item, index) => indices.includes(index) ? { ...item, groupId } : item)); setSelectedPathIndices(indices); setMessage(`${indices.length} tracés regroupés. Leurs positions relatives sont conservées.`);
  }
  function ungroupSelectedPaths() {
    const indices = selectedPathIndices.length ? selectedPathIndices : selectedPathIndex === null ? [] : [selectedPathIndex];
    const groups = new Set(indices.map(index => vectorPaths[index]?.groupId).filter((id): id is string => !!id)); if (!groups.size) return;
    setVectorPaths(items => items.map(item => item.groupId && groups.has(item.groupId) ? (({ groupId: _groupId, ...rest }) => rest)(item) : item)); setMessage("Groupe dissocié. Les tracés restent à leur place.");
  }
  function alignSelectedPaths(mode: "left" | "center-x" | "right" | "top" | "center-y" | "bottom" | "distribute-x" | "distribute-y") {
    const selected = selectedPathIndices.length ? selectedPathIndices : selectedPathIndex === null ? [] : [selectedPathIndex];
    const units = new Map<string, { indices: number[]; bounds: { left: number; right: number; top: number; bottom: number }; invalid: boolean }>();
    for (const index of selected) {
      const item = vectorPaths[index];
      if (!item) continue;
      const key = item.groupId ?? `path:${index}`;
      const bounds = getPathBounds(item);
      const current = units.get(key);
      if (!current) {
        units.set(key, bounds ? { indices: [index], bounds: { ...bounds }, invalid: false } : { indices: [index], bounds: { left: 0, right: 0, top: 0, bottom: 0 }, invalid: true });
      } else {
        current.indices.push(index);
        if (!bounds) current.invalid = true;
        else {
          current.bounds.left = Math.min(current.bounds.left, bounds.left);
          current.bounds.right = Math.max(current.bounds.right, bounds.right);
          current.bounds.top = Math.min(current.bounds.top, bounds.top);
          current.bounds.bottom = Math.max(current.bounds.bottom, bounds.bottom);
        }
      }
    }
    const entries = [...units.entries()].filter(([, unit]) => !unit.invalid);
    if (entries.length < (mode.startsWith("distribute") ? 3 : 2)) return;
    const left = Math.min(...entries.map(([, unit]) => unit.bounds.left)), right = Math.max(...entries.map(([, unit]) => unit.bounds.right));
    const top = Math.min(...entries.map(([, unit]) => unit.bounds.top)), bottom = Math.max(...entries.map(([, unit]) => unit.bounds.bottom));
    const shifts = new Map<string, { x: number; y: number }>();
    if (mode === "left" || mode === "center-x" || mode === "right") {
      const target = mode === "left" ? left : mode === "right" ? right : (left + right) / 2;
      entries.forEach(([key, unit]) => shifts.set(key, { x: mode === "left" ? target - unit.bounds.left : mode === "right" ? target - unit.bounds.right : target - (unit.bounds.left + unit.bounds.right) / 2, y: 0 }));
    } else if (mode === "top" || mode === "center-y" || mode === "bottom") {
      const target = mode === "top" ? top : mode === "bottom" ? bottom : (top + bottom) / 2;
      entries.forEach(([key, unit]) => shifts.set(key, { x: 0, y: mode === "top" ? target - unit.bounds.top : mode === "bottom" ? target - unit.bounds.bottom : target - (unit.bounds.top + unit.bounds.bottom) / 2 }));
    } else {
      const horizontal = mode === "distribute-x";
      const ordered = [...entries].sort((a, b) => horizontal ? a[1].bounds.left - b[1].bounds.left : a[1].bounds.top - b[1].bounds.top);
      const start = horizontal ? ordered[0][1].bounds.left : ordered[0][1].bounds.top;
      const end = horizontal ? ordered[ordered.length - 1][1].bounds.right : ordered[ordered.length - 1][1].bounds.bottom;
      const totalSize = ordered.reduce((sum, [, unit]) => sum + (horizontal ? unit.bounds.right - unit.bounds.left : unit.bounds.bottom - unit.bounds.top), 0);
      const gap = (end - start - totalSize) / (ordered.length - 1);
      let cursor = start;
      ordered.forEach(([key, unit]) => {
        const first = horizontal ? unit.bounds.left : unit.bounds.top;
        const last = horizontal ? unit.bounds.right : unit.bounds.bottom;
        const shift = cursor - first;
        shifts.set(key, horizontal ? { x: shift, y: 0 } : { x: 0, y: shift });
        cursor += last - first + gap;
      });
    }
    setVectorPaths((items) => items.map((item, index) => {
      const shift = shifts.get(item.groupId ?? `path:${index}`);
      return shift ? { ...item, x: Math.max(-900, Math.min(900, (item.x ?? 0) + shift.x)), y: Math.max(-300, Math.min(300, (item.y ?? 0) + shift.y)) } : item;
    }));
    setMessage("Alignement appliqué aux tracés et groupes sélectionnés.");
  }

  function updateImageLayer(index: number, patch: Partial<{ x: number; y: number; width: number; height: number; opacity: number }>) { setImageLayers((items) => items.map((item, i) => i === index ? { ...item, ...patch } : item)); }
  function updatePathLayer(index: number, patch: Partial<{ x: number; y: number }>) { setVectorPaths((items) => items.map((item, i) => i === index ? { ...item, ...patch } : item)); }

  function moveImageLayer(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= imageLayers.length) return;
    setImageLayers((items) => { const next = [...items]; [next[index], next[target]] = [next[target], next[index]]; return next; });
    setSelectedImageIndex(target);
  }

  function addTextLayer() {
    const text = draftText.trim().slice(0, 160);
    if (!text) return;
    setTextLayers((items) => [...items, { text, x: 450, y: 150 + items.length * 12, size: textSize, color: textColor, opacity: 1, weight: 700 }]);
    setSelectedTextIndex(textLayers.length);
  }

  function updateSelectedText(patch: Partial<{ text: string; x: number; y: number; size: number; color: string; opacity: number; weight: number }>) {
    if (selectedTextIndex === null) return;
    setTextLayers((items) => items.map((item, index) => index === selectedTextIndex ? { ...item, ...patch } : item));
  }

  function addVectorShape(shape: "circle" | "rectangle" | "triangle" | "line" | "bezier" | "bezier-chain") {
    const paths = {
      circle: "M 450 70 A 80 80 0 1 1 449.9 70",
      rectangle: "M 350 85 H 550 V 215 H 350 Z",
      triangle: "M 450 65 L 560 220 H 340 Z",
      line: "M 340 150 H 560",
      bezier: "M 300 180 C 380 35 520 265 610 115",
      "bezier-chain": "M 280 170 C 330 40 430 40 450 150 C 470 260 570 260 630 110",
    };
    setVectorPaths((items) => [...items, { d: paths[shape], color: penColor, width: penWidth, x: 0, y: 0 }]);
  }

  function updateSelectedPath(patch: Partial<{ d: string; color: string; width: number; x: number; y: number; rotation: number; scale: number }>) {
    if (selectedPathIndex === null) return;
    setVectorPaths((items) => items.map((item, index) => index === selectedPathIndex ? { ...item, ...patch } : item));
  }

  function insertSelectedPathPoint() {
    if (selectedPathIndex === null || selectedPathPointIndex === null) return;
    const item = vectorPaths[selectedPathIndex];
    const points = item ? getEditablePathPoints(item.d) : null;
    if (!item || !points || points.length >= 197) return;
    const cubic = isCubicEditablePath(item.d);
    let next: EditablePathPoint[];
    let insertedIndex: number;
    if (cubic) {
      const anchorIndex = Math.floor(selectedPathPointIndex / 3) * 3;
      if (selectedPathPointIndex !== anchorIndex || anchorIndex + 3 >= points.length) return;
      const [p0, p1, p2, p3] = points.slice(anchorIndex, anchorIndex + 4);
      const mid = (u: EditablePathPoint, v: EditablePathPoint) => ({ x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 });
      const p01 = mid(p0, p1), p12 = mid(p1, p2), p23 = mid(p2, p3);
      const p012 = mid(p01, p12), p123 = mid(p12, p23), p0123 = mid(p012, p123);
      next = [...points.slice(0, anchorIndex), p0, p01, p012, p0123, p123, p23, p3, ...points.slice(anchorIndex + 4)];
      insertedIndex = anchorIndex + 3;
    } else {
      const leftIndex = Math.min(selectedPathPointIndex, points.length - 2);
      const rightIndex = leftIndex + 1;
      const left = points[leftIndex], right = points[rightIndex];
      next = [...points];
      next.splice(rightIndex, 0, { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 });
      insertedIndex = rightIndex;
    }
    setVectorPaths((items) => items.map((path, index) => index === selectedPathIndex ? { ...path, d: serializeEditablePathPoints(next, cubic, isClosedEditablePath(path.d)) } : path));
    setSelectedPathPointIndex(insertedIndex);
  }

  function deleteSelectedPathPoint() {
    if (selectedPathIndex === null || selectedPathPointIndex === null) return;
    const item = vectorPaths[selectedPathIndex];
    const points = item ? getEditablePathPoints(item.d) : null;
    if (!item || !points) return;
    const cubic = isCubicEditablePath(item.d);
    let next: EditablePathPoint[];
    let selectedAfter: number;
    if (cubic) {
      const anchorIndex = Math.floor(selectedPathPointIndex / 3) * 3;
      if (selectedPathPointIndex !== anchorIndex || anchorIndex === 0 || points.length <= 4) return;
      if (anchorIndex === points.length - 1) {
        next = points.slice(0, anchorIndex - 2);
        selectedAfter = next.length - 1;
      } else {
        const previous = points[anchorIndex - 3], following = points[anchorIndex + 3];
        const control1 = { x: previous.x + (following.x - previous.x) / 3, y: previous.y + (following.y - previous.y) / 3 };
        const control2 = { x: previous.x + 2 * (following.x - previous.x) / 3, y: previous.y + 2 * (following.y - previous.y) / 3 };
        next = [...points.slice(0, anchorIndex - 3), previous, control1, control2, following, ...points.slice(anchorIndex + 4)];
        selectedAfter = anchorIndex - 3;
      }
    } else {
      if (points.length <= 2) return;
      next = points.filter((_, index) => index !== selectedPathPointIndex);
      selectedAfter = Math.max(0, selectedPathPointIndex - 1);
    }
    setVectorPaths((items) => items.map((path, index) => index === selectedPathIndex ? { ...path, d: serializeEditablePathPoints(next, cubic, isClosedEditablePath(path.d)) } : path));
    setSelectedPathPointIndex(selectedAfter);
  }

  function convertSelectedPathToCurves() {
    if (selectedPathIndex === null) return;
    const item = vectorPaths[selectedPathIndex];
    const points = item ? getEditablePathPoints(item.d) : null;
    if (!item || !points || isCubicEditablePath(item.d) || points.length < 2 || points.length > 65) return;
    const next: EditablePathPoint[] = [points[0]];
    for (let index = 0; index < points.length - 1; index += 1) {
      const previous = points[Math.max(0, index - 1)];
      const start = points[index];
      const end = points[index + 1];
      const following = points[Math.min(points.length - 1, index + 2)];
      next.push(
        { x: start.x + (end.x - previous.x) / 6, y: start.y + (end.y - previous.y) / 6 },
        { x: end.x - (following.x - start.x) / 6, y: end.y - (following.y - start.y) / 6 },
        end,
      );
    }
    setVectorPaths((items) => items.map((path, index) => index === selectedPathIndex ? { ...path, d: serializeEditablePathPoints(next, true, isClosedEditablePath(path.d)) } : path));
    setSelectedPathPointIndex(0);
  }

  function convertSelectedPathToLines() {
    if (selectedPathIndex === null) return;
    const item = vectorPaths[selectedPathIndex];
    const points = item ? getEditablePathPoints(item.d) : null;
    if (!item || !points || !isCubicEditablePath(item.d)) return;
    const anchors = points.filter((_, index) => index % 3 === 0);
    setVectorPaths((items) => items.map((path, index) => index === selectedPathIndex ? { ...path, d: serializeEditablePathPoints(anchors, true, isClosedEditablePath(path.d)) } : path));
    setSelectedPathPointIndex(0);
  }

  function removeSelectedPath() {
    if (selectedPathIndex === null) return;
    const removing = new Set(selectedPathIndices.length ? selectedPathIndices : [selectedPathIndex]);
    setVectorPaths(items => items.filter((_,index)=>!removing.has(index)));
    setSelectedPathIndex(null); setSelectedPathIndices([]);
  }

  function moveSelectedPath(direction: -1 | 1) {
    if (selectedPathIndex === null) return;
    const target = selectedPathIndex + direction;
    if (target < 0 || target >= vectorPaths.length) return;
    setVectorPaths((items) => {
      const next = [...items];
      [next[selectedPathIndex], next[target]] = [next[target], next[selectedPathIndex]];
      return next;
    });
    setSelectedPathIndex(target); setSelectedPathIndices([target]);
  }

  function exportProject() {
    const project = { format: "pactora-logo-project", version: 1, name, tagline, mark, palette, font, shape, vectorPaths, textLayers, imageLayers, gradient: { enabled: gradientEnabled, start: gradientStart, end: gradientEnd } };
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = (name.trim() || "logo").toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".pactora-logo.json"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Projet vectoriel modifiable exporté. Réimportez ce fichier pour reprendre le travail.");
  }
  async function importProjectFile(file: File) {
    if (file.size > 10 * 1024 * 1024) { setError("Le projet dépasse la limite de 10 Mo."); return; }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object") throw new Error("Fichier de projet invalide.");
      const data = parsed as Record<string, unknown>;
      if (data.format !== "pactora-logo-project" || data.version !== 1 || !Array.isArray(data.vectorPaths) || data.vectorPaths.length > 300) throw new Error("Ce fichier n’est pas un projet logo PACTORA compatible.");
      const importedPaths = data.vectorPaths.map((entry) => {
        if (!entry || typeof entry !== "object") throw new Error("Tracé invalide.");
        const item = entry as Record<string, unknown>;
        if (typeof item.d !== "string" || item.d.length > 12000 || !/^[MmLlHhVvAaCcSsQqTtZz0-9eE.,+\-\s]+$/.test(item.d) || typeof item.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(item.color) || typeof item.width !== "number" || !Number.isFinite(item.width) || item.width < 0 || item.width > 24 || (item.fillColor !== undefined && (typeof item.fillColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(item.fillColor))) || (item.svgTransform !== undefined && (typeof item.svgTransform !== "string" || item.svgTransform.length > 1000 || safeSvgTransform(item.svgTransform) !== item.svgTransform)) || (item.opacity !== undefined && (typeof item.opacity !== "number" || !Number.isFinite(item.opacity) || item.opacity < 0 || item.opacity > 1)) || (item.fillOpacity !== undefined && (typeof item.fillOpacity !== "number" || !Number.isFinite(item.fillOpacity) || item.fillOpacity < 0 || item.fillOpacity > 1)) || (item.strokeOpacity !== undefined && (typeof item.strokeOpacity !== "number" || !Number.isFinite(item.strokeOpacity) || item.strokeOpacity < 0 || item.strokeOpacity > 1)) || (item.x !== undefined && (typeof item.x !== "number" || !Number.isFinite(item.x) || Math.abs(item.x) > 900)) || (item.y !== undefined && (typeof item.y !== "number" || !Number.isFinite(item.y) || Math.abs(item.y) > 300)) || (item.rotation !== undefined && (typeof item.rotation !== "number" || !Number.isFinite(item.rotation) || item.rotation < -180 || item.rotation > 180)) || (item.scale !== undefined && (typeof item.scale !== "number" || !Number.isFinite(item.scale) || item.scale < 0.1 || item.scale > 4))) throw new Error("Un tracé contient des données non autorisées.");
        if (item.groupId !== undefined && (typeof item.groupId !== "string" || item.groupId.length > 80 || !/^grp-[A-Za-z0-9-]+$/.test(item.groupId))) throw new Error("Identifiant de groupe invalide.");
        return { d: item.d, color: item.color, width: item.width, x: typeof item.x === "number" ? item.x : 0, y: typeof item.y === "number" ? item.y : 0, rotation: typeof item.rotation === "number" ? item.rotation : 0, scale: typeof item.scale === "number" ? item.scale : 1, ...(typeof item.groupId === "string" ? { groupId: item.groupId } : {}), ...(typeof item.fillColor === "string" ? { fillColor: item.fillColor } : {}), ...(item.fillRule === "evenodd" ? { fillRule: "evenodd" as const } : {}), ...(typeof item.svgTransform === "string" ? { svgTransform: item.svgTransform } : {}), ...(typeof item.opacity === "number" ? { opacity: item.opacity } : {}), ...(typeof item.fillOpacity === "number" ? { fillOpacity: item.fillOpacity } : {}), ...(typeof item.strokeOpacity === "number" ? { strokeOpacity: item.strokeOpacity } : {}) };
      });
      const importedTexts = Array.isArray(data.textLayers) ? data.textLayers.slice(0, 100).map((entry) => {
        if (!entry || typeof entry !== "object") throw new Error("Calque texte invalide.");
        const item = entry as Record<string, unknown>;
        if (typeof item.text !== "string" || item.text.length > 160 || ![item.x, item.y, item.size, item.opacity, item.weight].every((value) => typeof value === "number" && Number.isFinite(value)) || typeof item.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(item.color) || (item.x as number) < 0 || (item.x as number) > 900 || (item.y as number) < 0 || (item.y as number) > 300 || (item.size as number) < 8 || (item.size as number) > 160 || (item.opacity as number) < 0 || (item.opacity as number) > 1 || (item.weight as number) < 100 || (item.weight as number) > 900) throw new Error("Un calque texte contient des données non autorisées.");
        return { text: item.text, x: item.x as number, y: item.y as number, size: item.size as number, color: item.color, opacity: item.opacity as number, weight: item.weight as number };
      }) : [];
      const importedImages = Array.isArray(data.imageLayers) ? data.imageLayers.slice(0, 30).map((entry) => {
        if (!entry || typeof entry !== "object") throw new Error("Calque image invalide.");
        const item = entry as Record<string, unknown>;
        if (typeof item.name !== "string" || item.name.length > 120 || typeof item.dataUrl !== "string" || item.dataUrl.length > 3 * 1024 * 1024 || !/^data:image\/(?:png|jpeg|webp);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$/i.test(item.dataUrl) || ![item.x, item.y, item.width, item.height, item.opacity].every((value) => typeof value === "number" && Number.isFinite(value)) || (item.x as number) < 0 || (item.x as number) > 900 || (item.y as number) < 0 || (item.y as number) > 300 || (item.width as number) < 1 || (item.width as number) > 900 || (item.height as number) < 1 || (item.height as number) > 300 || (item.opacity as number) < 0 || (item.opacity as number) > 1) throw new Error("Calque image non autorisé.");
        return { name: item.name, dataUrl: item.dataUrl, x: item.x as number, y: item.y as number, width: item.width as number, height: item.height as number, opacity: item.opacity as number };
      }) : [];
      setVectorPaths(importedPaths); setSelectedPathIndices([]); setSelectedPathIndex(null); setSelectedPathPointIndex(null);
      setTextLayers(importedTexts);
      setImageLayers(importedImages);
      setSelectedImageIndex(null); setSelectedTextIndex(null);
      if (data.gradient && typeof data.gradient === "object") {
        const gradient = data.gradient as Record<string, unknown>;
        if (typeof gradient.enabled === "boolean") setGradientEnabled(gradient.enabled);
        if (typeof gradient.start === "string" && /^#[0-9a-fA-F]{6}$/.test(gradient.start)) setGradientStart(gradient.start);
        if (typeof gradient.end === "string" && /^#[0-9a-fA-F]{6}$/.test(gradient.end)) setGradientEnd(gradient.end);
      }
      if (typeof data.name === "string") setName(data.name.slice(0, 40));
      if (typeof data.tagline === "string") setTagline(data.tagline.slice(0, 80));
      if (typeof data.mark === "string" && marks.includes(data.mark as (typeof marks)[number])) setMark(data.mark as (typeof marks)[number]);
      if (typeof data.palette === "number" && Number.isInteger(data.palette) && data.palette >= 0 && data.palette < palettes.length) setPalette(data.palette);
      if (typeof data.font === "string" && ["Manrope", "Arial", "Georgia", "Trebuchet MS"].includes(data.font)) setFont(data.font);
      if (typeof data.shape === "string" && ["rounded", "circle", "square"].includes(data.shape)) setShape(data.shape);
      setError(""); setMessage("Projet chargé. Vous pouvez modifier les tracés et continuer la création.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Impossible de lire ce projet."); setMessage(""); }
  }

  function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) void importProjectFile(file);
  }

  async function importSvgFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (!file) return;
    if (file.size < 1 || file.size > 5 * 1024 * 1024 || (!/image\/svg\+xml/i.test(file.type) && !file.name.toLowerCase().endsWith(".svg"))) { setError("Choisissez un fichier SVG valide de 5 Mo maximum."); return; }
    try {
      const imported = importSvgDocument(await file.text());
      if (vectorPaths.length + imported.length > 300) throw new Error("Le projet dépasserait la limite de 300 tracés.");
      setVectorPaths((items) => [...items, ...imported]); setSelectedPathIndices(imported.map((_, index) => vectorPaths.length + index)); setSelectedPathIndex(vectorPaths.length); setSelectedPathPointIndex(null); setSelectedImageIndex(null); setSelectedTextIndex(null);
      setError(""); setMessage(`${imported.length} tracé(s) SVG importé(s). Les formes compatibles restent vectorielles et modifiables.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Import SVG impossible."); }
  }

  type ObjectDrag = {
    pointerId: number;
    kind: "image" | "text" | "path";
    mode: "move" | "resize" | "point";
    index: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    originWidth?: number;
    originHeight?: number;
    originSize?: number;
    pointIndex?: number;
    originPoints?: EditablePathPoint[];
    originPath?: string;
    originRotation?: number;
    originScale?: number;
    originPositions?: Array<{ index: number; x: number; y: number }>;
  };
  const objectDrag = useRef<ObjectDrag | null>(null);

  function pointerPoint(event: PointerEvent<SVGGraphicsElement>) {
    const svgElement = event.currentTarget instanceof SVGSVGElement
      ? event.currentTarget
      : event.currentTarget.ownerSVGElement;
    if (!svgElement) return { x: 0, y: 0 };
    const rect = svgElement.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(900, (event.clientX - rect.left) / rect.width * 900)),
      y: Math.max(0, Math.min(300, (event.clientY - rect.top) / rect.height * 300)),
    };
  }

  function beginObjectDrag(event: PointerEvent<SVGGraphicsElement>, kind: "image" | "text" | "path", index: number, mode: "move" | "resize" = "move") {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const svgElement = event.currentTarget instanceof SVGSVGElement
      ? event.currentTarget
      : event.currentTarget.ownerSVGElement;
    if (!svgElement) return;
    svgElement.setPointerCapture(event.pointerId);
    const point = pointerPoint(event);
    if (kind === "image") {
      const item = imageLayers[index];
      if (!item) return;
      setSelectedImageIndex(index);
      setSelectedTextIndex(null);
      objectDrag.current = {
        pointerId: event.pointerId, kind, mode, index,
        startX: point.x, startY: point.y, originX: item.x, originY: item.y,
        originWidth: item.width, originHeight: item.height,
      };
    } else if (kind === "path") {
      const item = vectorPaths[index];
      if (!item) return;
      const selected = selectedPathIndices.includes(index) ? selectedPathIndices : item.groupId ? vectorPaths.map((path, pathIndex) => path.groupId === item.groupId ? pathIndex : -1).filter((pathIndex) => pathIndex >= 0) : [index];
      setSelectedPathIndices(selected); setSelectedPathIndex(index); setSelectedPathPointIndex(null); setSelectedImageIndex(null); setSelectedTextIndex(null);
      objectDrag.current = { pointerId: event.pointerId, kind, mode, index, startX: point.x, startY: point.y, originX: item.x ?? 0, originY: item.y ?? 0, originPositions: selected.map(selectedIndex => ({ index: selectedIndex, x: vectorPaths[selectedIndex]?.x ?? 0, y: vectorPaths[selectedIndex]?.y ?? 0 })) };
    } else {
      const item = textLayers[index];
      if (!item) return;
      setSelectedTextIndex(index);
      setSelectedImageIndex(null);
      objectDrag.current = {
        pointerId: event.pointerId, kind, mode, index,
        startX: point.x, startY: point.y, originX: item.x, originY: item.y,
        originSize: item.size,
      };
    }
  }

  function beginPathPointDrag(event: PointerEvent<SVGGraphicsElement>, index: number, pointIndex: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const item = vectorPaths[index];
    const points = item ? getEditablePathPoints(item.d) : null;
    const svgElement = event.currentTarget instanceof SVGSVGElement ? event.currentTarget : event.currentTarget.ownerSVGElement;
    if (!item || !points || !points[pointIndex] || !svgElement) return;
    svgElement.setPointerCapture(event.pointerId);
    setSelectedPathIndex(index);
    setSelectedPathPointIndex(pointIndex);
    setSelectedImageIndex(null);
    setSelectedTextIndex(null);
    const point = pointerPoint(event);
    objectDrag.current = {
      pointerId: event.pointerId, kind: "path", mode: "point", index,
      startX: point.x, startY: point.y,
      originX: item.x ?? 0, originY: item.y ?? 0,
      pointIndex, originPoints: points, originPath: item.d,
      originRotation: item.rotation ?? 0, originScale: item.scale ?? 1,
    };
  }

  function beginPath(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingPointer.current = event.pointerId;
    const point = pointerPoint(event);
    setActivePath({ d: 'M ' + point.x.toFixed(1) + ' ' + point.y.toFixed(1), color: penColor, width: penWidth });
  }

  function extendPath(event: PointerEvent<SVGSVGElement>) {
    const drag = objectDrag.current;
    if (drag?.pointerId === event.pointerId) {
      const point = pointerPoint(event);
      const deltaX = point.x - drag.startX;
      const deltaY = point.y - drag.startY;
      if (drag.kind === "image") {
        if (drag.mode === "resize") {
          updateImageLayer(drag.index, {
            width: Math.max(12, Math.min(900 - drag.originX, (drag.originWidth ?? 12) + deltaX)),
            height: Math.max(12, Math.min(300 - drag.originY, (drag.originHeight ?? 12) + deltaY)),
          });
        } else {
          updateImageLayer(drag.index, {
            x: Math.max(0, Math.min(900 - (drag.originWidth ?? 1), drag.originX + deltaX)),
            y: Math.max(0, Math.min(300 - (drag.originHeight ?? 1), drag.originY + deltaY)),
          });
        }
      } else if (drag.kind === "path" && drag.mode === "point") {
        const points = drag.originPoints ?? [];
        const pointIndex = drag.pointIndex;
        if (pointIndex !== undefined && points[pointIndex]) {
          const dx = point.x - drag.originX - 450;
          const dy = point.y - drag.originY - 150;
          const angle = -(drag.originRotation ?? 0) * Math.PI / 180;
          const rotatedX = dx * Math.cos(angle) - dy * Math.sin(angle);
          const rotatedY = dx * Math.sin(angle) + dy * Math.cos(angle);
          const scale = Math.max(0.1, drag.originScale ?? 1);
          const localPoint = { x: 450 + rotatedX / scale, y: 150 + rotatedY / scale };
          const next = points.map((item, index) => index === pointIndex ? {
            x: Math.max(0, Math.min(900, localPoint.x)),
            y: Math.max(0, Math.min(300, localPoint.y)),
          } : item);
          setVectorPaths((items) => items.map((item, index) => index === drag.index ? { ...item, d: serializeEditablePathPoints(next, isCubicEditablePath(drag.originPath ?? ""), isClosedEditablePath(item.d)) } : item));
        }
      } else if (drag.kind === "path") {
        const origins = drag.originPositions ?? [{ index: drag.index, x: drag.originX, y: drag.originY }];
        setVectorPaths(items => items.map((item,index) => { const origin=origins.find(entry=>entry.index===index); return origin?{...item,x:Math.max(-900,Math.min(900,origin.x+deltaX)),y:Math.max(-300,Math.min(300,origin.y+deltaY))}:item; }));
      } else if (drag.mode === "resize") {
        setTextLayers((items) => items.map((item, index) => index === drag.index ? {
          ...item,
          size: Math.max(8, Math.min(160, (drag.originSize ?? item.size) + deltaY)),
        } : item));
      } else {
        setTextLayers((items) => items.map((item, index) => index === drag.index ? {
          ...item,
          x: Math.max(0, Math.min(900, drag.originX + deltaX)),
          y: Math.max(0, Math.min(300, drag.originY + deltaY)),
        } : item));
      }
      return;
    }
    if (drawingPointer.current !== event.pointerId || !activePath) return;
    const point = pointerPoint(event);
    setActivePath({ ...activePath, d: activePath.d + ' L ' + point.x.toFixed(1) + ' ' + point.y.toFixed(1) });
  }

  function endPath(event: PointerEvent<SVGSVGElement>) {
    if (objectDrag.current?.pointerId === event.pointerId) {
      objectDrag.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    if (drawingPointer.current !== event.pointerId) return;
    drawingPointer.current = null;
    if (activePath) setVectorPaths((items) => [...items, activePath]);
    setActivePath(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function downloadIconSvg() {
    const symbol = svg.match(/<g transform="translate\(42 70\)">[\s\S]*?<\/g>/)?.[0];
    if (!symbol) { setError("Impossible de préparer le symbole."); return; }
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="42 58 166 166">' + symbol + '</svg>';
    const url = URL.createObjectURL(new Blob([icon], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "logo-symbole.svg"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Symbole seul exporté en SVG carré.");
    setError("");
  }

  async function downloadAppIcon() {
    const symbol = svg.match(/<g transform="translate\(42 70\)">[\s\S]*?<\/g>/)?.[0];
    if (!symbol) { setError("Impossible de préparer le symbole."); return; }
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="42 58 166 166">' + symbol + '</svg>';
    const url = URL.createObjectURL(new Blob([icon], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = 1024;
      const context = canvas.getContext("2d"); if (!context) throw new Error("Canvas indisponible.");
      context.clearRect(0, 0, 1024, 1024); context.drawImage(image, 0, 0, 1024, 1024);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Export PNG impossible.")), "image/png"));
      const pngUrl = URL.createObjectURL(png); const anchor = document.createElement("a");
      anchor.href = pngUrl; anchor.download = "app-icon-1024.png"; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
      setMessage("Icône d’application carrée exportée en PNG 1024 × 1024, fond transparent.");
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Export de l’icône impossible."); }
    finally { URL.revokeObjectURL(url); }
  }

  function downloadSvg() {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "pactora-logo.svg"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function renderPng(): Promise<Blob> {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = 1800; canvas.height = 600;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponible.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob((png) => png ? resolve(png) : reject(new Error("Export PNG impossible.")), "image/png"));
    } finally { URL.revokeObjectURL(url); }
  }

  async function downloadPng() {
    try {
      const png = await renderPng();
      const pngUrl = URL.createObjectURL(png);
      const anchor = document.createElement("a"); anchor.href = pngUrl; anchor.download = "pactora-logo.png"; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
      setMessage("Logo PNG haute définition exporté.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Export PNG impossible.");
    }
  }

  async function downloadPrintPdf() {
    try {
      const png = await renderPng();
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.create();
      pdf.setTitle((name.trim() || "Logo") + " — PACTORA");
      pdf.setSubject("Planche logo prête à imprimer");
      pdf.setCreator("PACTORA Logo Studio");
      const page = pdf.addPage([842, 595]);
      const image = await pdf.embedPng(await png.arrayBuffer());
      const fitted = image.scaleToFit(760, 250);
      page.drawImage(image, {
        x: (842 - fitted.width) / 2,
        y: (595 - fitted.height) / 2,
        width: fitted.width,
        height: fitted.height,
      });
      const bytes = await pdf.save();
      // pdf-lib exposes Uint8Array<ArrayBufferLike>; copy into a concrete ArrayBuffer for BlobPart.
      const pdfBuffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(pdfBuffer).set(bytes);
      const blob = new Blob([pdfBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = (name.trim() || "logo").toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-impression.pdf";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Planche logo PDF A4 paysage exportée, prête pour impression ou partage.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Export PDF impossible.");
    }
  }

  function downloadFavicon() {
    const symbol = svg.match(/<g transform="translate\(42 70\)">[\s\S]*?<\/g>/)?.[0];
    if (!symbol) { setError("Impossible de préparer le favicon."); return; }
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="42 58 166 166">' + symbol + '</svg>';
    const url = URL.createObjectURL(new Blob([icon], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "favicon.svg";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Favicon vectoriel SVG exporté.");
    setError("");
  }

  async function saveProjectToVault() {
    setSaving(true); setError(""); setMessage("Validation et enregistrement du projet vectoriel dans le coffre privé…");
    try {
      const project = { format: "pactora-logo-project", version: 1, name, tagline, mark, palette, font, shape, vectorPaths, textLayers, imageLayers, gradient: { enabled: gradientEnabled, start: gradientStart, end: gradientEnd } };
      const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
      if (blob.size < 1 || blob.size > 8 * 1024 * 1024) throw new Error("Le projet dépasse la limite de 8 Mo du coffre.");
      const file = new File([blob], (name.trim() || "logo").toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".pactora-logo.json", { type: "application/json" });
      const form = new FormData();
      form.set("file", file);
      form.set("category", "logo_project");
      form.set("name", ((name.trim() || "Logo") + " — projet vectoriel").slice(0, 120));
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, { method: "POST", body: form, credentials: "same-origin" });
      const result = await response.json() as { error?: string; asset?: { id: string; name: string; sizeBytes: number; createdAt: string; url: string | null } };
      if (!response.ok || !result.asset) throw new Error(result.error || "Le projet n’a pas pu être enregistré.");
      setLogoProjects((current) => [{ id: result.asset!.id, name: result.asset!.name, sizeBytes: result.asset!.sizeBytes, createdAt: result.asset!.createdAt, url: result.asset!.url }, ...current.filter((item) => item.id !== result.asset!.id)]);
      setMessage("Projet vectoriel enregistré dans le coffre privé. Vous pourrez le rouvrir depuis n’importe quel appareil autorisé de cette organisation.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer ce projet.");
      setMessage("");
    } finally { setSaving(false); }
  }

  async function openLogoProject(project: (typeof logoProjects)[number]) {
    if (!project.url || logoProjectActionId) return;
    setLogoProjectActionId(project.id); setError(""); setMessage("Téléchargement et validation du projet vectoriel…");
    try {
      const response = await fetch(project.url, { credentials: "omit", cache: "no-store" });
      if (!response.ok) throw new Error("Le projet n’est plus accessible dans le coffre.");
      const blob = await response.blob();
      if (blob.type !== "application/json" || blob.size < 1 || blob.size > 8 * 1024 * 1024) throw new Error("Le fichier récupéré n’est pas un projet JSON valide.");
      const file = new File([blob], project.name + ".json", { type: "application/json" });
      await importProjectFile(file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’ouvrir ce projet.");
      setMessage("");
    } finally { setLogoProjectActionId(null); }
  }

  async function renameLogoProject(project: (typeof logoProjects)[number]) {
    const nextName = window.prompt("Nouveau nom du projet vectoriel", project.name)?.trim();
    if (!nextName || nextName === project.name) return;
    if (nextName.length > 120) { setError("Le nom ne peut pas dépasser 120 caractères."); return; }
    setLogoProjectActionId(project.id); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: project.id, name: nextName, category: "logo_project" }),
      });
      const result = await response.json() as { error?: string; asset?: { id: string; name: string; sizeBytes: number; createdAt: string; url: string | null } };
      if (!response.ok || !result.asset) throw new Error(result.error || "Le renommage a échoué.");
      setLogoProjects((items) => items.map((item) => item.id === project.id ? { ...item, name: result.asset!.name, sizeBytes: result.asset!.sizeBytes, createdAt: result.asset!.createdAt, url: result.asset!.url } : item));
      setMessage("Projet renommé dans le coffre privé.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Impossible de renommer le projet."); }
    finally { setLogoProjectActionId(null); }
  }

  async function deleteLogoProject(project: (typeof logoProjects)[number]) {
    if (!window.confirm(`Supprimer définitivement « ${project.name} » du coffre de cette organisation ?`)) return;
    setLogoProjectActionId(project.id); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "DELETE", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: project.id }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok && response.status !== 202) throw new Error(result.error || "La suppression a échoué.");
      setLogoProjects((items) => items.filter((item) => item.id !== project.id));
      setMessage(response.status === 202 ? "Projet retiré de la bibliothèque ; le fichier privé nécessite un nettoyage serveur." : "Projet supprimé du coffre privé.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Impossible de supprimer le projet."); }
    finally { setLogoProjectActionId(null); }
  }

  async function saveToLibrary() {
    setSaving(true); setError(""); setMessage("Enregistrement du logo dans la bibliothèque privée…");
    try {
      const png = await renderPng();
      if (png.size > MAX_LOGO_ASSET_BYTES) throw new Error("Le logo dépasse la limite de 2 Mo pour l’insertion automatique dans les PDF.");
      const file = new File([png], "logo-organisation.png", { type: "image/png" });
      const form = new FormData();
      form.set("file", file);
      form.set("category", "logo");
      form.set("name", (name.trim() || "Logo de l’organisation").slice(0, 120));
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "POST", body: form, credentials: "same-origin",
      });
      const result = await response.json() as { error?: string; asset?: { id: string } };
      if (!response.ok) throw new Error(result.error || "La bibliothèque a refusé cet enregistrement.");
      setMessage("Logo enregistré dans la bibliothèque privée. Il est désormais disponible comme ressource de marque pour les documents PDF.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer ce logo.");
      setMessage("");
    } finally { setSaving(false); }
  }

  return <section className="workspace-section grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,.95fr)]">
    <div className="file-card space-y-4 p-5">
      <div><h2 className="font-semibold">Identité de marque</h2><p className="mt-1 text-sm text-[var(--muted)]">Composez un symbole, une signature typographique et une palette exportable.</p></div>
      <label className="block text-sm">Nom de la marque<input className="mt-1 w-full" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-sm">Signature<input className="mt-1 w-full" maxLength={80} value={tagline} onChange={(e) => setTagline(e.target.value)} /></label>
      <div><p className="mb-2 text-sm font-medium">Symbole</p><div className="grid grid-cols-4 gap-2">{marks.map((item) => <button key={item} type="button" onClick={() => setMark(item)} className={mark === item ? "button-primary" : "quiet-button"}>{item === "monogram" ? "Initiales" : item === "orbit" ? "Orbite" : item === "spark" ? "Éclat" : "Cadre"}</button>)}</div></div>
      <label className="block text-sm">Silhouette du symbole<select className="mt-1 w-full" value={shape} onChange={(e) => setShape(e.target.value)}><option value="rounded">Carré arrondi</option><option value="circle">Cercle</option><option value="square">Carré</option></select></label>
      <label className="block text-sm">Typographie<select className="mt-1 w-full" value={font} onChange={(e) => setFont(e.target.value)}><option>Manrope</option><option>Arial</option><option>Georgia</option><option>Trebuchet MS</option></select></label>
      <div><p className="mb-2 text-sm font-medium">Palettes</p><div className="grid grid-cols-2 gap-2">{palettes.map((item, index) => <button key={item.name} type="button" onClick={() => setPalette(index)} className={palette === index ? "rounded-xl border-2 border-[var(--accent)] p-3 text-left" : "rounded-xl border border-[var(--line)] p-3 text-left"}><span className="flex gap-1">{item.colors.map((color) => <i key={color} className="h-5 flex-1 rounded" style={{ backgroundColor: color }} />)}</span><span className="mt-2 block text-xs">{item.name}</span></button>)}</div></div>
      <section className="space-y-3 rounded-xl border border-[var(--line)] p-3" aria-label="Bibliothèque de ressources partagées">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-sm">Bibliothèque commune</strong><p className="text-xs text-[var(--muted)]">Réutilisez directement les logos, signatures, cachets et images de votre organisation.</p></div><button type="button" className="quiet-button" disabled={libraryLoading} onClick={loadLibraryAssets}>{libraryLoading ? "Chargement…" : "Charger mes ressources"}</button></div>
        {libraryError ? <p className="text-xs text-red-600" role="alert">{libraryError}</p> : null}
        {libraryAssets.length ? <div className="grid gap-2 sm:grid-cols-2">{libraryAssets.map((asset) => <div key={asset.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--line)] p-2">{asset.url ? <img src={asset.url} alt="" className="h-12 w-12 shrink-0 rounded bg-white object-contain" /> : null}<div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{asset.name}</p><p className="text-[11px] text-[var(--muted)]">{asset.category} · {(asset.sizeBytes / 1024).toFixed(0)} Ko</p></div><button type="button" className="quiet-button" onClick={() => void insertLibraryAsset(asset)}>Insérer</button></div>)}</div> : <p className="text-xs text-[var(--muted)]">Chargez les ressources disponibles pour les insérer comme calques image.</p>}
        {imageLayers.length ? <div className="space-y-2 border-t border-[var(--line)] pt-3"><strong className="text-xs">Calques image · {imageLayers.length}</strong>{imageLayers.map((item, index) => <div key={index} onClick={() => setSelectedImageIndex(index)} className={`grid gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(0,1fr)_65px_65px_65px_65px_100px_auto] ${selectedImageIndex === index ? "border-[var(--accent)] bg-[var(--surface)]" : "border-[var(--line)]"}`}><span className="truncate self-center text-xs">{item.name}</span><label className="text-[11px]">X<input aria-label={`Position X de ${item.name}`} className="mt-1 w-full" type="number" min="0" max="900" value={item.x} onChange={(event) => updateImageLayer(index, { x: Math.max(0, Math.min(900, Number(event.target.value) || 0)) })} /></label><label className="text-[11px]">Y<input aria-label={`Position Y de ${item.name}`} className="mt-1 w-full" type="number" min="0" max="300" value={item.y} onChange={(event) => updateImageLayer(index, { y: Math.max(0, Math.min(300, Number(event.target.value) || 0)) })} /></label><label className="text-[11px]">Largeur<input aria-label={`Largeur de ${item.name}`} className="mt-1 w-full" type="number" min="1" max="900" value={item.width} onChange={(event) => updateImageLayer(index, { width: Math.max(1, Math.min(900, Number(event.target.value) || 1)) })} /></label><label className="text-[11px]">Hauteur<input aria-label={`Hauteur de ${item.name}`} className="mt-1 w-full" type="number" min="1" max="300" value={item.height} onChange={(event) => updateImageLayer(index, { height: Math.max(1, Math.min(300, Number(event.target.value) || 1)) })} /></label><label className="text-[11px]">Opacité<input aria-label={`Opacité de ${item.name}`} className="mt-1 w-full" type="range" min="0" max="1" step="0.05" value={item.opacity} onChange={(event) => updateImageLayer(index, { opacity: Number(event.target.value) })} /></label><div className="flex flex-wrap gap-1"><button type="button" className="quiet-button" aria-label="Monter le calque" disabled={index === 0} onClick={() => moveImageLayer(index, -1)}>↑</button><button type="button" className="quiet-button" aria-label="Descendre le calque" disabled={index === imageLayers.length - 1} onClick={() => moveImageLayer(index, 1)}>↓</button><button type="button" className="quiet-button" onClick={() => { setImageLayers((items) => items.filter((_, i) => i !== index)); setSelectedImageIndex(null); }}>Retirer</button></div></div>)}</div> : null}
      </section>

      <section className="file-card space-y-3 p-4" aria-labelledby="logo-project-vault-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 id="logo-project-vault-title" className="font-semibold">Projets vectoriels enregistrés</h3><p className="text-xs text-[var(--muted)]">Vos calques, tracés Bézier, textes, images et réglages sont conservés dans le coffre privé.</p></div>
          <button type="button" className="quiet-button" onClick={loadLibraryAssets} disabled={libraryLoading}>{libraryLoading ? "Chargement…" : "Actualiser"}</button>
        </div>
        {logoProjects.length ? <ul className="space-y-2">{logoProjects.map((project) => <li key={project.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line)] p-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{project.name}</p><p className="text-xs text-[var(--muted)]">{Math.ceil(project.sizeBytes / 1024)} Ko · {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(project.createdAt))}</p></div><div className="flex flex-wrap gap-2"><button type="button" className="button-primary" onClick={() => void openLogoProject(project)} disabled={!project.url || logoProjectActionId !== null}>{logoProjectActionId === project.id ? "Traitement…" : "Ouvrir"}</button><button type="button" className="quiet-button" onClick={() => void renameLogoProject(project)} disabled={logoProjectActionId !== null}>Renommer</button><button type="button" className="quiet-button" onClick={() => void deleteLogoProject(project)} disabled={logoProjectActionId !== null}>Supprimer</button></div></li>)}</ul> : <p className="text-sm text-[var(--muted)]">Aucun projet vectoriel enregistré. Utilisez « Enregistrer le projet dans le coffre » après votre création.</p>}
      </section>
      <div className="flex flex-wrap gap-2"><button className="button-primary" type="button" onClick={downloadSvg}>Exporter logo SVG</button><button className="quiet-button" type="button" onClick={downloadIconSvg}>Symbole seul SVG</button><button className="quiet-button" type="button" onClick={downloadAppIcon}>Icône app PNG 1024</button><button className="quiet-button" type="button" onClick={exportProject}>Exporter le projet modifiable</button><button className="quiet-button" type="button" onClick={saveProjectToVault} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer le projet dans le coffre"}</button><label className="quiet-button cursor-pointer">Ouvrir un projet<input className="sr-only" type="file" accept="application/json,.json" onChange={importProject} /></label><button className="quiet-button" type="button" onClick={downloadPng}>Exporter PNG HD</button><button className="quiet-button" type="button" onClick={downloadPrintPdf}>Exporter PDF impression</button><button className="quiet-button" type="button" onClick={downloadFavicon}>Exporter favicon SVG</button><button className="quiet-button" type="button" onClick={saveToLibrary} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer dans la bibliothèque"}</button></div>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      {message ? <p className="text-sm" role="status" aria-live="polite">{message}</p> : null}
    </div>
    <div className="file-card flex min-h-[420px] flex-col gap-4 p-5">
      <p className="eyebrow">APERÇU EN DIRECT</p>
      <div className="w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-white" dangerouslySetInnerHTML={{ __html: svg }} />
      <section className="space-y-3 rounded-xl border border-[var(--line)] p-3" aria-label="Atelier vectoriel libre">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">Dessin vectoriel libre</strong><span className="text-xs text-[var(--muted)]">{vectorPaths.length} tracé(s)</span></div>
        <p className="text-xs text-[var(--muted)]">Dessinez directement dans la zone. Les tracés seront intégrés aux exports SVG et PNG.</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs">Couleur <input aria-label="Couleur du stylo" type="color" value={penColor} onChange={(event) => setPenColor(event.target.value)} /></label>
          <label className="flex items-center gap-2 text-xs">Épaisseur <input aria-label="Épaisseur du stylo" type="range" min="1" max="24" value={penWidth} onChange={(event) => setPenWidth(Number(event.target.value))} /><span>{penWidth}px</span></label>
          <label className="quiet-button cursor-pointer">Importer SVG<input className="sr-only" type="file" accept=".svg,image/svg+xml" onChange={importSvgFile} /></label><button type="button" className="quiet-button" onClick={() => addVectorShape("circle")}>+ Cercle</button><button type="button" className="quiet-button" onClick={() => addVectorShape("rectangle")}>+ Rectangle</button><button type="button" className="quiet-button" onClick={() => addVectorShape("triangle")}>+ Triangle</button><button type="button" className="quiet-button" onClick={() => addVectorShape("line")}>+ Ligne</button><button type="button" className="quiet-button" onClick={() => addVectorShape("bezier")}>+ Courbe Bézier</button><button type="button" className="quiet-button" onClick={() => addVectorShape("bezier-chain")}>+ Courbe multi-segments</button><button type="button" className="quiet-button" disabled={!vectorPaths.length} onClick={() => { setVectorPaths((items) => items.slice(0, -1)); setSelectedPathIndex(null); }}>Annuler le tracé</button>
          <button type="button" className="quiet-button" disabled={!vectorPaths.length} onClick={() => { setVectorPaths([]); setSelectedPathIndex(null); }}>Tout effacer</button>
        </div>
        <svg viewBox="0 0 900 300" role="img" aria-label="Zone de création vectorielle. Déplacez les images et les textes directement dans la zone." className="w-full touch-none rounded-lg border border-dashed border-[var(--line)] bg-white" style={{ aspectRatio: "3 / 1", cursor: objectDrag.current ? "grabbing" : "crosshair" }} onPointerDown={beginPath} onPointerMove={extendPath} onPointerUp={endPath} onPointerCancel={endPath}>
          <rect width="900" height="300" fill="transparent" />
          {vectorPaths.map((item, index) => <g key={index} transform={`translate(${item.x ?? 0} ${item.y ?? 0}) translate(450 150) rotate(${item.rotation ?? 0}) scale(${item.scale ?? 1}) translate(-450 -150)`}>
            <path d={item.d} transform={item.svgTransform} fill={item.fillColor ?? "none"} fillRule={item.fillRule ?? "nonzero"} fillOpacity={(item.opacity ?? 1) * (item.fillOpacity ?? 1)} stroke={item.width > 0 || selectedPathIndices.includes(index)||selectedPathIndex===index ? (selectedPathIndices.includes(index)||selectedPathIndex===index ? "#16A36A" : item.color) : "none"} strokeWidth={item.width + (selectedPathIndices.includes(index)||selectedPathIndex===index ? 2 : 0)} strokeOpacity={(item.opacity ?? 1) * (item.strokeOpacity ?? 1)} strokeLinecap="round" strokeLinejoin="round" style={{ cursor: "move" }} onPointerDown={(event) => { if(event.shiftKey){event.preventDefault();event.stopPropagation();selectPathLayer(index,true);}else beginObjectDrag(event,"path",index); }} />
            {selectedPathIndex === index && !item.svgTransform && isCubicEditablePath(item.d) ? <g pointerEvents="none" stroke="#D97706" strokeWidth="1.5" strokeDasharray="4 4">{(getEditablePathPoints(item.d) ?? []).map((point, pointIndex, points) => pointIndex % 3 === 1 ? <line key={pointIndex} x1={points[pointIndex - 1].x} y1={points[pointIndex - 1].y} x2={point.x} y2={point.y} /> : pointIndex % 3 === 2 ? <line key={pointIndex} x1={points[pointIndex + 1].x} y1={points[pointIndex + 1].y} x2={point.x} y2={point.y} /> : null)}</g> : null}
            {selectedPathIndex === index && !item.svgTransform ? (getEditablePathPoints(item.d) ?? []).map((point, pointIndex, points) => {
              const anchor = isCubicEditablePath(item.d) ? pointIndex % 3 === 0 : pointIndex === 0 || pointIndex === points.length - 1;
              return <circle key={pointIndex} cx={point.x} cy={point.y} r={anchor ? 6 : 4.5} fill={anchor ? "#fff" : "#F59E0B"} stroke={anchor ? "#16A36A" : "#B45309"} strokeWidth="2.5" style={{ cursor: "grab" }} onPointerDown={(event) => beginPathPointDrag(event, index, pointIndex)} />;
            }) : null}
          </g>)}
          {imageLayers.map((item, index) => <g key={"image-" + index}>
            <image href={item.dataUrl} x={item.x} y={item.y} width={item.width} height={item.height} opacity={item.opacity} preserveAspectRatio="xMidYMid meet" style={{ cursor: "move" }} onPointerDown={(event) => beginObjectDrag(event, "image", index)} />
            {selectedImageIndex === index ? <>
              <rect x={item.x} y={item.y} width={item.width} height={item.height} fill="none" stroke="#16A36A" strokeWidth="2" strokeDasharray="7 5" pointerEvents="none" />
              <rect x={item.x + item.width - 9} y={item.y + item.height - 9} width="18" height="18" rx="3" fill="#16A36A" stroke="#fff" strokeWidth="2" style={{ cursor: "nwse-resize" }} onPointerDown={(event) => beginObjectDrag(event, "image", index, "resize")} />
            </> : null}
          </g>)}
          {textLayers.map((item, index) => <g key={"text-" + index}>
            <text x={item.x} y={item.y} fontFamily={font + ",Arial,sans-serif"} fontSize={item.size} fontWeight={item.weight} fill={item.color} opacity={item.opacity} style={{ cursor: "move", userSelect: "none" }} onPointerDown={(event) => beginObjectDrag(event, "text", index)}>{item.text}</text>
            {selectedTextIndex === index ? <>
              <rect x={item.x - 4} y={item.y - item.size} width={Math.max(24, item.text.length * item.size * 0.62 + 8)} height={item.size * 1.3} fill="none" stroke="#16A36A" strokeWidth="2" strokeDasharray="7 5" pointerEvents="none" />
              <rect x={item.x + Math.max(24, item.text.length * item.size * 0.62) - 6} y={item.y - item.size} width="12" height="12" rx="2" fill="#16A36A" stroke="#fff" strokeWidth="2" style={{ cursor: "nwse-resize" }} onPointerDown={(event) => beginObjectDrag(event, "text", index, "resize")} />
            </> : null}
          </g>)}
          {activePath ? <path d={activePath.d} fill="none" stroke={activePath.color} strokeWidth={activePath.width} strokeLinecap="round" strokeLinejoin="round" /> : null}
        </svg>
        <p className="text-[11px] text-[var(--muted)]">Astuce : déplacez les calques directement. Pour un tracé composé uniquement de segments M/L (dessin libre et certaines formes), sélectionnez-le puis faites glisser ses points verts pour modifier sa géométrie. Les courbes Bézier exposent chaque ancre verte et chaque poignée orange ; ajoutez, déplacez ou supprimez les segments depuis les points d’ancrage. Les tracés complexes non reconnus restent déplaçables sans altération.</p>
        <section className="space-y-3 rounded-xl border border-[var(--line)] p-3" aria-label="Outil texte vectoriel">
          <div className="flex items-center justify-between gap-2"><strong className="text-sm">Texte vectoriel</strong><span className="text-xs text-[var(--muted)]">{textLayers.length} calque(s)</span></div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <label className="text-xs">Contenu<input className="mt-1 w-full" maxLength={160} value={draftText} onChange={(event) => setDraftText(event.target.value)} /></label>
            <label className="text-xs">Taille<input className="mt-1 w-20" type="number" min="8" max="160" value={textSize} onChange={(event) => setTextSize(Math.max(8, Math.min(160, Number(event.target.value) || 8)))} /></label>
            <label className="text-xs">Couleur<input className="mt-1 block h-9 w-12" type="color" value={textColor} onChange={(event) => setTextColor(event.target.value)} /></label>
          </div>
          <button type="button" className="quiet-button" onClick={addTextLayer}>+ Ajouter un texte au logo</button>
          {textLayers.length ? <div className="space-y-2">
            <div className="flex flex-wrap gap-1">{textLayers.map((item, index) => <button key={index} type="button" aria-pressed={selectedTextIndex === index} className={selectedTextIndex === index ? "button-primary" : "quiet-button"} onClick={() => setSelectedTextIndex(index)}>{item.text.slice(0, 22) || "Texte"} · {index + 1}</button>)}</div>
            {selectedTextIndex !== null && textLayers[selectedTextIndex] ? <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs">Modifier le texte<input className="mt-1 w-full" maxLength={160} value={textLayers[selectedTextIndex].text} onChange={(event) => updateSelectedText({ text: event.target.value })} /></label>
              <label className="text-xs">Opacité<input className="mt-1 w-full" type="range" min="0" max="1" step="0.05" value={textLayers[selectedTextIndex].opacity} onChange={(event) => updateSelectedText({ opacity: Number(event.target.value) })} /></label>
              <label className="text-xs">Position X<input className="mt-1 w-full" type="number" min="0" max="900" value={textLayers[selectedTextIndex].x} onChange={(event) => updateSelectedText({ x: Math.max(0, Math.min(900, Number(event.target.value) || 0)) })} /></label>
              <label className="text-xs">Position Y<input className="mt-1 w-full" type="number" min="0" max="300" value={textLayers[selectedTextIndex].y} onChange={(event) => updateSelectedText({ y: Math.max(0, Math.min(300, Number(event.target.value) || 0)) })} /></label>
              <label className="text-xs">Graisse<input className="mt-1 w-full" type="range" min="100" max="900" step="100" value={textLayers[selectedTextIndex].weight} onChange={(event) => updateSelectedText({ weight: Number(event.target.value) })} /></label>
              <label className="text-xs">Couleur<input className="mt-1 block h-9 w-12" type="color" value={textLayers[selectedTextIndex].color} onChange={(event) => updateSelectedText({ color: event.target.value })} /></label>
              <button type="button" className="quiet-button sm:col-span-2" onClick={() => { setTextLayers((items) => items.filter((_, index) => index !== selectedTextIndex)); setSelectedTextIndex(null); }}>Supprimer le texte sélectionné</button>
            </div> : null}
          </div> : <p className="text-xs text-[var(--muted)]">Ajoutez un texte, puis réglez sa position, sa taille, sa graisse, sa couleur et son opacité.</p>}
        </section>
        <section className="space-y-2 rounded-xl border border-[var(--line)] p-3" aria-label="Dégradé vectoriel">
          <strong className="text-sm">Dégradé des tracés</strong>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={gradientEnabled} onChange={(event) => setGradientEnabled(event.target.checked)} />Appliquer le dégradé aux tracés libres et aux formes</label>
          <div className="flex flex-wrap items-center gap-4"><label className="text-xs">Départ <input className="ml-2 h-8 w-10 align-middle" type="color" value={gradientStart} onChange={(event) => setGradientStart(event.target.value)} /></label><label className="text-xs">Arrivée <input className="ml-2 h-8 w-10 align-middle" type="color" value={gradientEnd} onChange={(event) => setGradientEnd(event.target.value)} /></label></div>
        </section>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(220px,.8fr)]">
          <div className="space-y-2">
            <strong className="text-xs">Calques de tracés · {vectorPaths.length}</strong>
            {vectorPaths.length ? <div className="max-h-40 space-y-1 overflow-y-auto">{vectorPaths.map((item, index) => <button key={index} type="button" aria-pressed={selectedPathIndices.includes(index)||selectedPathIndex===index} onClick={(event) => selectPathLayer(index,event.shiftKey)} className={selectedPathIndices.includes(index)||selectedPathIndex===index ? "button-primary w-full text-left" : "quiet-button w-full text-left"}>Tracé {index + 1} · {item.width}px{item.groupId ? " · Groupe" : ""}</button>)}</div> : <p className="text-xs text-[var(--muted)]">Dessinez ou ajoutez une forme pour créer votre premier calque.</p>}
          </div>
          <div className="space-y-2">
            <strong className="text-xs">Sélection multiple · {selectedPathIndices.length || (selectedPathIndex === null ? 0 : 1)}</strong>
            <p className="text-[11px] text-[var(--muted)]">Maintenez Maj en cliquant sur les tracés ou leur nom pour ajouter/retirer des éléments.</p>
            <div className="flex flex-wrap gap-1"><button type="button" className="quiet-button" disabled={(selectedPathIndices.length || (selectedPathIndex === null ? 0 : 1)) < 2} onClick={groupSelectedPaths}>Grouper</button><button type="button" className="quiet-button" disabled={!selectedPathIndices.some(index=>!!vectorPaths[index]?.groupId)} onClick={ungroupSelectedPaths}>Dissocier</button></div>
            <div className="grid grid-cols-3 gap-1">
              <button type="button" className="quiet-button" onClick={()=>alignSelectedPaths("left")}>Aligner gauche</button><button type="button" className="quiet-button" onClick={()=>alignSelectedPaths("center-x")}>Centrer X</button><button type="button" className="quiet-button" onClick={()=>alignSelectedPaths("right")}>Aligner droite</button>
              <button type="button" className="quiet-button" onClick={()=>alignSelectedPaths("top")}>Aligner haut</button><button type="button" className="quiet-button" onClick={()=>alignSelectedPaths("center-y")}>Centrer Y</button><button type="button" className="quiet-button" onClick={()=>alignSelectedPaths("bottom")}>Aligner bas</button>
              <button type="button" className="quiet-button col-span-3" onClick={()=>alignSelectedPaths("distribute-x")}>Distribuer horizontalement (3+)</button><button type="button" className="quiet-button col-span-3" onClick={()=>alignSelectedPaths("distribute-y")}>Distribuer verticalement (3+)</button>
            </div>
            <strong className="text-xs">Modifier le calque sélectionné</strong>
            {selectedPathIndex !== null && vectorPaths[selectedPathIndex] ? <>
              <label className="block text-xs">Couleur <input aria-label="Couleur du tracé sélectionné" type="color" value={vectorPaths[selectedPathIndex].color} onChange={(event) => updateSelectedPath({ color: event.target.value })} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs">Décalage X<input className="mt-1 w-full" type="number" min="-900" max="900" value={vectorPaths[selectedPathIndex].x ?? 0} onChange={(event) => updateSelectedPath({ x: Math.max(-900, Math.min(900, Number(event.target.value) || 0)) })} /></label>
                <label className="text-xs">Décalage Y<input className="mt-1 w-full" type="number" min="-300" max="300" value={vectorPaths[selectedPathIndex].y ?? 0} onChange={(event) => updateSelectedPath({ y: Math.max(-300, Math.min(300, Number(event.target.value) || 0)) })} /></label>
              </div>
              <label className="block text-xs">Épaisseur <input aria-label="Épaisseur du tracé sélectionné" type="range" min="1" max="24" value={vectorPaths[selectedPathIndex].width} onChange={(event) => updateSelectedPath({ width: Number(event.target.value) })} /></label>
              <label className="block text-xs">Rotation · {(vectorPaths[selectedPathIndex].rotation ?? 0)}° <input aria-label="Rotation du tracé sélectionné" type="range" min="-180" max="180" step="1" value={vectorPaths[selectedPathIndex].rotation ?? 0} onChange={(event) => updateSelectedPath({ rotation: Number(event.target.value) })} /></label>
              <label className="block text-xs">Échelle · {(vectorPaths[selectedPathIndex].scale ?? 1).toFixed(2)}× <input aria-label="Échelle du tracé sélectionné" type="range" min="0.1" max="4" step="0.05" value={vectorPaths[selectedPathIndex].scale ?? 1} onChange={(event) => updateSelectedPath({ scale: Number(event.target.value) })} /></label>
              <button type="button" className="quiet-button" onClick={() => updateSelectedPath({ rotation: 0, scale: 1 })}>Réinitialiser rotation et échelle</button>
              {!vectorPaths[selectedPathIndex].svgTransform && getEditablePathPoints(vectorPaths[selectedPathIndex].d) ? <div className="flex flex-wrap gap-1">
                <button type="button" className="quiet-button" disabled={selectedPathPointIndex === null || getEditablePathPoints(vectorPaths[selectedPathIndex].d)!.length >= 197 || (isCubicEditablePath(vectorPaths[selectedPathIndex].d) && (selectedPathPointIndex % 3 !== 0 || selectedPathPointIndex + 3 >= getEditablePathPoints(vectorPaths[selectedPathIndex].d)!.length))} onClick={insertSelectedPathPoint}>Ajouter un point après sélection</button>
                <button type="button" className="quiet-button" disabled={selectedPathPointIndex === null || (isCubicEditablePath(vectorPaths[selectedPathIndex].d) ? selectedPathPointIndex % 3 !== 0 || selectedPathPointIndex === 0 || getEditablePathPoints(vectorPaths[selectedPathIndex].d)!.length <= 4 : getEditablePathPoints(vectorPaths[selectedPathIndex].d)!.length <= 2)} onClick={deleteSelectedPathPoint}>Supprimer le point sélectionné</button>
              </div> : null}
              <div className="flex flex-wrap gap-1">
                {!isCubicEditablePath(vectorPaths[selectedPathIndex].d) && getEditablePathPoints(vectorPaths[selectedPathIndex].d) ? <button type="button" className="quiet-button" disabled={(getEditablePathPoints(vectorPaths[selectedPathIndex].d)?.length ?? 0) > 65} onClick={convertSelectedPathToCurves}>Lisser en courbes Bézier</button> : null}
                {isCubicEditablePath(vectorPaths[selectedPathIndex].d) ? <button type="button" className="quiet-button" onClick={convertSelectedPathToLines}>Convertir en segments droits</button> : null}
              </div>
              <div className="flex flex-wrap gap-1">
                <button type="button" className="quiet-button" disabled={selectedPathIndex === 0} onClick={() => moveSelectedPath(-1)}>Monter</button>
                <button type="button" className="quiet-button" disabled={selectedPathIndex === vectorPaths.length - 1} onClick={() => moveSelectedPath(1)}>Descendre</button>
                <button type="button" className="quiet-button" onClick={removeSelectedPath}>Supprimer</button>
              </div>
            </> : <p className="text-xs text-[var(--muted)]">Sélectionnez un calque pour modifier sa couleur, son épaisseur ou son ordre.</p>}
          </div>
        </div>
      </section>
      <p className="text-xs text-[var(--muted)]">Le SVG reste net à toutes les tailles. Les tracés libres sont conservés dans les exports.</p>
    </div>
  </section>;
}
