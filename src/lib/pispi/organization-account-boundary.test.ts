import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const aliasRoutes = [
  {
    name: "alias listing and creation",
    path: "../../app/api/organizations/[organizationId]/bank-connections/pi-spi/accounts/[accountNumber]/aliases/route.ts",
    operations: ["client.listAliases(", "client.createAlias("],
  },
  {
    name: "alias deletion",
    path: "../../app/api/organizations/[organizationId]/bank-connections/pi-spi/accounts/[accountNumber]/aliases/[aliasKey]/route.ts",
    operations: ["client.deleteAlias("],
  },
] as const;

describe("PI-SPI organization account boundary", () => {
  it("checks the requested account against the organization's connected account list before alias operations", () => {
    for (const route of aliasRoutes) {
      const source = readFileSync(new URL(route.path, import.meta.url), "utf8");
      const accountList = source.indexOf("const accounts = await client.listAccounts();");
      const ownershipCheck = source.indexOf("accounts.some(account => account.number === accountNumber)");
      expect(accountList, route.name).toBeGreaterThanOrEqual(0);
      expect(ownershipCheck, route.name).toBeGreaterThan(accountList);
      for (const operation of route.operations) {
        const operationIndex = source.indexOf(operation);
        expect(operationIndex, route.name + " " + operation).toBeGreaterThan(ownershipCheck);
      }
    }
  });
});
