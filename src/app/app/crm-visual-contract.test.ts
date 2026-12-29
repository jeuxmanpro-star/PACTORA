import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./[organizationId]/crm/page.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./[organizationId]/crm/crm.css", import.meta.url), "utf8");

describe("CRM visual contract", () => {
  it("uses vector activity icons instead of Unicode pictograms", () => {
    expect(page).toContain("function CrmActivityIcon");
    expect(page).toContain("<CrmActivityIcon type={a.activity_type} />");
    expect(page).not.toMatch(/☎|◷|✉/);
    expect(styles).toContain(".crm-activity-icon svg");
  });

  it("describes currency-separated pipeline totals accurately", () => {
    expect(page).toContain("dans chaque devise");
  });
});
