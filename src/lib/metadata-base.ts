import { isIP } from "node:net";

const LOCAL_HOSTS = new Set(["localhost", "localhost.localdomain"]);

export function resolvePublicMetadataBase(
  candidate: string | readonly (string | undefined)[] | undefined,
  environment: "production" | "development" | "test" = "production",
): URL | undefined {
  const candidates: readonly (string | undefined)[] =
    typeof candidate === "string" || candidate === undefined ? [candidate] : candidate;

  for (const value of candidates) {
    if (!value?.trim()) continue;

    try {
      const raw = value.trim();
      const hasScheme = /^https?:\/\//i.test(raw);
      const parsed = new URL(hasScheme ? raw : "https://" + raw);
      const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
      const isLoopback = LOCAL_HOSTS.has(hostname) || hostname === "::1" || hostname === "127.0.0.1";
      const isIpLiteral = isIP(hostname) !== 0;
      const isReservedSuffix = [".local", ".internal", ".localhost", ".test", ".invalid", ".example", ".onion"]
        .some(suffix => hostname.endsWith(suffix));
      const isSingleLabelHost = !hostname.includes(".");

      if (parsed.username || parsed.password || parsed.search || parsed.hash) continue;
      // Public social crawlers should receive a conventional HTTPS origin, not a custom port.
      // Local development may still use an explicit loopback port (for example :3000).
      if (environment === "production" && parsed.port) continue;
      if (parsed.protocol !== "https:" && !(environment !== "production" && parsed.protocol === "http:" && isLoopback)) {
        continue;
      }
      if (isReservedSuffix || (isSingleLabelHost && !(environment !== "production" && isLoopback)) || (isIpLiteral && !(environment !== "production" && isLoopback))) continue;
      if (isLoopback && environment === "production") continue;

      parsed.pathname = "/";
      return parsed;
    } catch {
      // Ignore an invalid higher-priority candidate and try the next deployment origin.
    }
  }

  return undefined;
}
