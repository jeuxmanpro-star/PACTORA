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
