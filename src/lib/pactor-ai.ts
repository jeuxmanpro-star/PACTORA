export type PactorAIConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
};

export type PactorAIEnvironment = Record<string, string | undefined>;

export function getPactorAIConfig(environment: PactorAIEnvironment): PactorAIConfig | null {
  const rawBaseUrl = environment.PACTOR_AI_API_BASE_URL?.trim();
  const apiKey = environment.PACTOR_AI_API_KEY?.trim();
  const model = environment.PACTOR_AI_MODEL?.trim();

  if (!rawBaseUrl || !apiKey || !model) return null;

  try {
    const url = new URL(rawBaseUrl);
    const localHost = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    const localDevelopment = environment.NODE_ENV !== "production" && localHost && url.protocol === "http:";

    if (url.protocol !== "https:" && !localDevelopment) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (!url.pathname.replace(/\/+$/, "").endsWith("/v1")) return null;

    return {
      baseUrl: url.toString().replace(/\/+$/, ""),
      apiKey,
      model,
    };
  } catch {
    return null;
  }
}

export function extractPactorAIReply(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices.length) return null;
  const first = choices[0];
  if (!first || typeof first !== "object") return null;
  const message = (first as { message?: unknown }).message;
  if (!message || typeof message !== "object") return null;
  const content = (message as { content?: unknown }).content;

  if (typeof content === "string") {
    const normalized = content.trim();
    return normalized ? normalized.slice(0, 12_000) : null;
  }

  if (Array.isArray(content)) {
    const text = content
      .filter((part): part is { type: string; text: string } =>
        Boolean(part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string"))
      .map((part) => part.text)
      .join("\n")
      .trim();
    return text ? text.slice(0, 12_000) : null;
  }

  return null;
}


export type PactorAIHistoryMessage = { role: "user" | "assistant"; content: string };
export type PactorAIRequestBody = { message: string; history: PactorAIHistoryMessage[]; consentVersion: string };
export function parsePactorAIRequestBody(value: unknown): PactorAIRequestBody | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 2_000) return null;
  const history = Array.isArray(body.history) ? body.history.slice(-8).flatMap((entry): PactorAIHistoryMessage[] => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if ((item.role !== "user" && item.role !== "assistant") || typeof item.content !== "string") return [];
    const content = item.content.trim().slice(0, 2_000);
    return content ? [{ role: item.role, content }] : [];
  }) : [];
  return { message, history, consentVersion: typeof body.consentVersion === "string" ? body.consentVersion.trim() : "" };
}
