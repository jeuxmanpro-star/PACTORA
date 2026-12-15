import { isIP } from "node:net";

const LOCAL_HOSTS = new Set(["localhost", "localhost.localdomain"]);

export function resolvePublicMetadataBase(
  candidate: string | undefined,
  environment: "production" | "development" | "test" = "production",
): URL | undefined {
  if (!candidate?.trim()) return undefined;

  try {
    const raw = candidate.trim();
    const hasScheme = /^https?:\/\//i.test(raw);
    const parsed = new URL(hasScheme ? raw : `https://${raw}`);
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
    const isLoopback = LOCAL_HOSTS.has(hostname) || hostname === "::1" || hostname === "127.0.0.1";
    const isIpLiteral = isIP(hostname) !== 0;
    const isReservedSuffix = [".local", ".internal", ".localhost", ".test", ".invalid", ".example", ".onion"]
      .some(suffix => hostname.endsWith(suffix));
    const isSingleLabelHost = !hostname.includes(".");

    if (parsed.username || parsed.password || parsed.search || parsed.hash) return undefined;
    // Public social crawlers should receive a conventional HTTPS origin, not a custom port.
    // Local development may still use an explicit loopback port (for example :3000).
    if (environment === "production" && parsed.port) return undefined;
    if (parsed.protocol !== "https:" && !(environment !== "production" && parsed.protocol === "http:" && isLoopback)) {
      return undefined;
    }
    if (isReservedSuffix || (isSingleLabelHost && !(environment !== "production" && isLoopback)) || (isIpLiteral && !(environment !== "production" && isLoopback))) return undefined;
    if (isLoopback && environment === "production") return undefined;

    parsed.pathname = "/";
    return parsed;
  } catch {
    return undefined;
  }
}
