export type LogoPathPoint = { x: number; y: number };
export type EditableLogoPath = {
  start: LogoPathPoint;
  segments: Array<
    | { type: "line"; end: LogoPathPoint }
    | { type: "cubic"; control1: LogoPathPoint; control2: LogoPathPoint; end: LogoPathPoint }
  >;
};
export type LogoPathHandle = { segmentIndex: number; handle: "control1" | "control2" };

export function parseEditableSvgPath(value: string): EditableLogoPath | null {
  if (!value || value.length > 12000) return null;
  const tokens = value.match(/[A-Za-z]|[-+]?(?:\\d*\\.)?\\d+(?:e[-+]?\\d+)?/gi);
  if (!tokens || tokens.join("").length === 0) return null;
  const residue = value.replace(/[A-Za-z]|[-+]?(?:\\d*\\.)?\\d+(?:e[-+]?\\d+)?/gi, "").replace(/[\\s,]+/g, "");
  if (residue) return null;
  let index = 0;
  let command = "";
  let start: LogoPathPoint | null = null;
  const segments: EditableLogoPath["segments"] = [];
  const readPoint = (): LogoPathPoint | null => {
    const x = Number(tokens[index]);
    const y = Number(tokens[index + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    index += 2;
    return { x, y };
  };
  while (index < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[index])) {
      command = tokens[index++];
      if (!["M", "L", "C"].includes(command)) return null;
    }
    if (command === "M") {
      if (start || segments.length) return null;
      start = readPoint();
      if (!start) return null;
      command = "L";
    } else if (command === "L") {
      const end = readPoint();
      if (!end) return null;
      segments.push({ type: "line", end });
    } else if (command === "C") {
      const control1 = readPoint();
      const control2 = readPoint();
      const end = readPoint();
      if (!control1 || !control2 || !end) return null;
      segments.push({ type: "cubic", control1, control2, end });
    } else {
      return null;
    }
  }
  return start && segments.length ? { start, segments } : null;
}

export function serializeEditableSvgPath(path: EditableLogoPath): string {
  return ["M " + path.start.x.toFixed(2) + " " + path.start.y.toFixed(2), ...path.segments.map((segment) =>
    segment.type === "line"
      ? "L " + segment.end.x.toFixed(2) + " " + segment.end.y.toFixed(2)
      : "C " + segment.control1.x.toFixed(2) + " " + segment.control1.y.toFixed(2) + " " + segment.control2.x.toFixed(2) + " " + segment.control2.y.toFixed(2) + " " + segment.end.x.toFixed(2) + " " + segment.end.y.toFixed(2),
  )].join(" ");
}

export function updateEditableSvgPathPoint(path: EditableLogoPath, target: LogoPathHandle, point: LogoPathPoint): EditableLogoPath {
  return {
    start: path.start,
    segments: path.segments.map((segment, index) => {
      if (index !== target.segmentIndex || segment.type !== "cubic") return segment;
      return { ...segment, [target.handle]: { x: point.x, y: point.y } };
    }),
  };
}
