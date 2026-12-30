import { describe, expect, it } from "vitest";
import { isNewerMarketplaceVersion } from "./marketplace-version";

describe("marketplace semantic versions", () => {
  it("accepts increasing major, minor and patch versions", () => {
    expect(isNewerMarketplaceVersion("2.0.0", "1.9.9")).toBe(true);
    expect(isNewerMarketplaceVersion("1.3.0", "1.2.9")).toBe(true);
    expect(isNewerMarketplaceVersion("1.2.4", "1.2.3")).toBe(true);
  });

  it("compares prereleases before their stable release", () => {
    expect(isNewerMarketplaceVersion("1.0.0", "1.0.0-rc.2")).toBe(true);
    expect(isNewerMarketplaceVersion("1.0.0-rc.3", "1.0.0-rc.2")).toBe(true);
    expect(isNewerMarketplaceVersion("1.0.0-rc.2", "1.0.0")).toBe(false);
  });

  it("compares numeric prerelease identifiers numerically", () => {
    expect(isNewerMarketplaceVersion("1.0.0-beta.10", "1.0.0-beta.2")).toBe(true);
    expect(isNewerMarketplaceVersion("1.0.0-beta.2", "1.0.0-beta.10")).toBe(false);
  });

  it("ignores build metadata when comparing precedence", () => {
    expect(isNewerMarketplaceVersion("1.0.0+build.2", "1.0.0+build.1")).toBe(false);
  });

  it("rejects malformed versions and non-increasing versions", () => {
    expect(isNewerMarketplaceVersion("01.2.3", "1.2.2")).toBe(false);
    expect(isNewerMarketplaceVersion("1.2", "1.1.9")).toBe(false);
    expect(isNewerMarketplaceVersion("1.2.3", "1.2.3")).toBe(false);
  });
});
