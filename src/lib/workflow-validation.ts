const MAX_WORKFLOW_BYTES = 1024 * 1024;
const MAX_NODES = 250;
const MAX_EDGES = 500;
const MAX_DEPTH = 12;
const MAX_OBJECT_KEYS = 100;
const MAX_STRING_LENGTH = 20_000;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeJson(value: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "string") return value.length <= MAX_STRING_LENGTH;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 2_000 && value.every((item) => isSafeJson(item, depth + 1));
  if (!isRecord(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > MAX_OBJECT_KEYS) return false;
  return entries.every(([key, item]) =>
    key.length > 0 && key.length <= 160 && key !== "__proto__" && key !== "constructor" && key !== "prototype"
    && isSafeJson(item, depth + 1));
}

export function validateWorkflowDiagram(value: unknown): value is JsonRecord {
  if (!isRecord(value)) return false;
  if (typeof value.name !== "string" || value.name.trim().length < 1 || value.name.length > 120) return false;
  if (value.layoutDirection !== "DOWN" && value.layoutDirection !== "RIGHT") return false;
  if (!Array.isArray(value.nodes) || value.nodes.length > MAX_NODES) return false;
  if (!Array.isArray(value.edges) || value.edges.length > MAX_EDGES) return false;
  if (!isRecord(value.globalVariables) || !isSafeJson(value.globalVariables)) return false;
  if (!isSafeJson(value)) return false;

  const nodeIds = new Set<string>();
  for (const node of value.nodes) {
    if (!isRecord(node) || typeof node.id !== "string" || node.id.length < 1 || node.id.length > 160) return false;
    if (nodeIds.has(node.id) || typeof node.type !== "string" || node.type.length < 1 || node.type.length > 160) return false;
    nodeIds.add(node.id);
    if (node.position !== undefined) {
      if (!isRecord(node.position) || typeof node.position.x !== "number" || !Number.isFinite(node.position.x)
        || typeof node.position.y !== "number" || !Number.isFinite(node.position.y)) return false;
    }
    if (node.data !== undefined && !isRecord(node.data)) return false;
  }

  const edgeIds = new Set<string>();
  for (const edge of value.edges) {
    if (!isRecord(edge) || typeof edge.source !== "string" || typeof edge.target !== "string") return false;
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) return false;
    if (edge.id !== undefined) {
      if (typeof edge.id !== "string" || edge.id.length < 1 || edge.id.length > 200 || edgeIds.has(edge.id)) return false;
      edgeIds.add(edge.id);
    }
    if (edge.sourceHandle !== undefined && (typeof edge.sourceHandle !== "string" || edge.sourceHandle.length > 160)) return false;
    if (edge.targetHandle !== undefined && (typeof edge.targetHandle !== "string" || edge.targetHandle.length > 160)) return false;
  }
  return true;
}

export function isWorkflowPayloadWithinLimit(raw: string): boolean {
  return new TextEncoder().encode(raw).byteLength <= MAX_WORKFLOW_BYTES;
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
