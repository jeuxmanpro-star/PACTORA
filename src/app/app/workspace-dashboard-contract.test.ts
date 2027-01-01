import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync(new URL("./[organizationId]/page.tsx", import.meta.url), "utf8");
const dashboardStyles = readFileSync(new URL("../workspace-dashboard-finish.css", import.meta.url), "utf8");
const dashboardPremiumStyles = readFileSync(new URL("../workspace-dashboard-premium.css", import.meta.url), "utf8");
const moduleRailStyles = readFileSync(new URL("./workspace-module-rail.module.css", import.meta.url), "utf8");
const workspaceLayout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const workspaceInteractionStyles = readFileSync(new URL("../workspace-interaction-polish.css", import.meta.url), "utf8");
const workspaceExperienceStyles = readFileSync(new URL("../workspace-experience.css", import.meta.url), "utf8");

describe("dashboard commercial labels", () => {
  it("renders French document type and status labels instead of raw database enums", () => {
    expect(dashboard).toContain("getSalesDocumentTypeLabel(document.document_type)");
    expect(dashboard).toContain("getSalesDocumentStatusLabel(document.status)");
    expect(dashboard).toContain('aria-label={`Statut : ${getSalesDocumentStatusLabel(document.status)}`}');
  });

  it("keeps status treatments for every commercial lifecycle state", () => {
    for (const status of ["paid", "overdue", "draft", "sent", "accepted", "partially_paid", "rejected", "void"]) {
      expect(dashboardPremiumStyles).toContain(`.status-${status}`);
    }
  });
});

describe("dashboard commercial date presentation", () => {
  it("renders commercial issue dates as localized semantic time elements", () => {
    expect(dashboard).toContain("<time dateTime={document.issue_date}>");
    expect(dashboard).toContain("formatSalesDocumentDate(document.issue_date, locale)");
    expect(dashboard).toContain('import { formatSalesDocumentDate, getSalesDocumentStatusLabel, getSalesDocumentTypeLabel }');
    expect(dashboardPremiumStyles).toContain(".workspace-dashboard .sales-document-card p time");
  });
});

describe("dashboard contact preview performance", () => {
  it("uses a bounded sentinel page instead of an exact total count", () => {
    expect(dashboard).toContain('.select("id, display_name, kind, email, phone, tax_identifier, address, notes")');
    expect(dashboard).not.toContain('{ count: "exact" }');
    expect(dashboard).toContain(".limit(13)");
    expect(dashboard).toContain("const contactsHaveMore = (contactsResultRows?.length ?? 0) > 12");
    expect(dashboard).toContain('.slice(0, 12)');
    expect(dashboard).toContain('contactsCountLabel = contactsHaveMore ? "12+"');
  });

  it("keeps onboarding based on contact existence, not an expensive global count", () => {
    expect(dashboard).toContain("contactsCount: contacts.length");
    expect(dashboard).toContain("Aperçu limité aux 12 premiers contacts");
  });
});

describe("dashboard quick-action navigation", () => {
  it("uses consistent decorative SVG icons instead of font-dependent glyphs", () => {
    const quickActions = dashboard.split('className="workspace-quick-grid"')[1]?.split("</div>")[0] ?? "";
    expect(quickActions).toContain('aria-hidden="true"');
    expect((quickActions.match(/<svg\b/g) ?? []).length).toBe(5);
    expect(quickActions).not.toMatch(/>\s*[＋◎◫◇]\s*</u);
  });

  it("keeps each shortcut connected to its real workspace destination", () => {
    for (const label of [
      "Créer un document",
      "Gérer les contacts",
      "Suivre la trésorerie",
      "Explorer le Marketplace",
    ]) expect(dashboard).toContain(label);
    expect(dashboard).toContain('href="#operations"');
    expect(dashboard).toContain('href="#contacts"');
    expect(dashboard).toContain('/cash');
    expect(dashboard).toContain('/marketplace');
  });
});


describe("dashboard visual finish and accessibility", () => {
  it("loads the dashboard finish layer after shared workspace styles", () => {
    const sharedStylesIndex = workspaceLayout.indexOf('import "../workspace-experience.css"');
    const visualRefreshIndex = workspaceLayout.indexOf('import "../workspace-visual-refresh.css"');
    const finishStylesIndex = workspaceLayout.indexOf('import "../workspace-dashboard-finish.css"');
    expect(sharedStylesIndex).toBeGreaterThan(-1);
    expect(visualRefreshIndex).toBeGreaterThan(sharedStylesIndex);
    expect(finishStylesIndex).toBeGreaterThan(visualRefreshIndex);
  });

  it("keeps dashboard summary cards responsive on tablet and mobile", () => {
    expect(dashboardStyles).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(dashboardStyles).toContain("@media (max-width: 900px)");
    expect(dashboardStyles).toContain("@media (max-width: 680px)");
    expect(dashboardStyles).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
  });

  it("provides visible keyboard focus, forced-colors fallback and reduced motion", () => {
    expect(dashboardStyles).toContain(".workspace-dashboard-summary > a:focus-visible");
    expect(dashboardStyles).toContain("@media (forced-colors: active)");
    expect(dashboardStyles).toContain("outline: 2px solid Highlight");
    expect(dashboardStyles).toContain("@media (prefers-reduced-motion: reduce)");
  });


  it("gives dashboard shortcuts visible keyboard focus and motion-safe hover states", () => {
    expect(dashboardPremiumStyles).toContain("a.workspace-quick-card:focus-visible");
    expect(dashboardPremiumStyles).toContain("@media (forced-colors: active)");
    expect(dashboardPremiumStyles).toContain("@media (hover: hover) and (pointer: fine)");
    expect(dashboardPremiumStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(dashboardPremiumStyles).toContain("min-height: 92px");
  });

  it("preserves the dark theme dashboard surfaces", () => {
    expect(dashboardStyles).toContain('html[data-theme="dark"] .workspace-dashboard');
    expect(dashboardStyles).toContain("var(--workspace-panel)");
  });
});


describe("workspace module rail accessibility", () => {
  it("keeps module shortcuts comfortably tappable and keyboard-visible", () => {
    expect(moduleRailStyles).toContain("min-height: 52px");
    expect(moduleRailStyles).toContain(".item:focus-visible");
    expect(moduleRailStyles).toContain("outline: 3px solid");
    expect(moduleRailStyles).toContain("@media (forced-colors: active)");
    expect(moduleRailStyles).toContain("outline: 2px solid Highlight");
  });

  it("respects pointer capabilities and reduced-motion preferences", () => {
    expect(moduleRailStyles).toContain("@media (hover: hover) and (pointer: fine)");
    expect(moduleRailStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(moduleRailStyles).toContain("transform: none");
  });
});



describe("workspace shell streaming", () => {
  it("streams the notification query without blocking the workspace shell", () => {
    const shell = readFileSync(new URL("./workspace-shell.tsx", import.meta.url), "utf8");
    const styles = readFileSync(new URL("../globals.css", import.meta.url), "utf8");
    expect(shell).toContain('import { Suspense } from "react"');
    expect(shell).toContain("<Suspense fallback=");
    expect(shell).toContain('className="notification-center-placeholder"');
    expect(shell).toContain("<NotificationCenter organizationId={organizationId} />");
    expect(styles).toContain(".notification-center-placeholder");
    expect(styles).toContain("min-height: 36px");
  });
});

describe("workspace navigation route scope", () => {
  it("does not expose organization-only routes from the organization picker", () => {
    const shell = readFileSync(new URL("./workspace-shell.tsx", import.meta.url), "utf8");
    const primaryGroup = shell.split('{ label: "Espace", items: [')[1]?.split("] },")[0] ?? "";
    expect(primaryGroup).toContain("...(organizationId ? [");
    expect(primaryGroup).toContain('${base}/analytics');
    expect(primaryGroup).toContain('${base}/notifications');
    expect(primaryGroup).toContain(": []),");
  });
});

describe("organization route parameter validation", () => {
  it("rejects non-UUID organization path segments before querying Supabase", () => {
    const layout = readFileSync(new URL("./[organizationId]/layout.tsx", import.meta.url), "utf8");
    const gate = readFileSync(new URL("./[organizationId]/organization-access-gate.tsx", import.meta.url), "utf8");
    const validation = layout.indexOf("if (!/^[0-9a-f]{8}-");
    const accessGate = layout.indexOf("<OrganizationAccessGate");
    const databaseLookup = gate.indexOf("getOrganizationContext(organizationId)");
    expect(validation).toBeGreaterThan(-1);
    expect(accessGate).toBeGreaterThan(validation);
    expect(databaseLookup).toBeGreaterThan(-1);
    expect(layout).toContain("notFound();");
  });
});


describe("workspace context labeling", () => {
  it("does not label a personal workspace as an active organization", () => {
    const shell = readFileSync(new URL("./workspace-shell.tsx", import.meta.url), "utf8");
    expect(shell).toContain('{organizationId ? "ORGANISATION ACTIVE" : "ESPACE PERSONNEL"}');
    expect(shell).toContain('{organizationName ?? "Mes espaces"}');
  });
});


describe("deferred PACTORA Pulse loading experience", () => {
  it("keeps a labelled, busy dashboard region with a three-metric skeleton", () => {
    expect(dashboard).toContain('className="workspace-section pactora-pulse-card pactora-pulse-loading"');
    expect(dashboard).toContain('aria-busy="true"');
    expect(dashboard).toContain('aria-labelledby="pactora-pulse-loading-title"');
    expect(dashboard).toContain('className="pactora-pulse-loading-grid"');
    expect(dashboard).toContain('className="pactora-pulse-loading-tile"');
    expect(dashboard).toContain("Calcul des indicateurs financiers…");
  });

  it("respects reduced motion, dark theme and high-contrast settings", () => {
    expect(dashboardPremiumStyles).toContain("@keyframes pactora-pulse-shimmer");
    expect(dashboardPremiumStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(dashboardPremiumStyles).toContain('html[data-theme="dark"] .pactora-pulse-loading-tile');
    expect(dashboardPremiumStyles).toContain("@media (forced-colors: active)");
  });
});


describe("workspace form validation feedback", () => {
  it("visibly identifies invalid controls and provides readable field messages", () => {
    expect(workspaceInteractionStyles).toContain('[aria-invalid="true"]');
    expect(workspaceInteractionStyles).toContain(".workspace-field-error");
    expect(workspaceInteractionStyles).toContain(".field-error");
    expect(workspaceInteractionStyles).toContain('[data-field-error]');
    expect(workspaceInteractionStyles).toContain('[role="alert"]:not([data-tone="success"])');
  });

  it("keeps validation feedback legible in dark theme and forced-colors mode", () => {
    expect(workspaceInteractionStyles).toContain('html[data-theme="dark"] .workspace-frame');
    expect(workspaceInteractionStyles).toContain("@media (forced-colors: active)");
    expect(workspaceInteractionStyles).toContain("border: 2px solid Mark");
  });

  it("preserves touch-friendly submit targets on narrow screens", () => {
    expect(workspaceInteractionStyles).toContain("@media (max-width: 680px)");
    expect(workspaceInteractionStyles).toContain("form button[type=\"submit\"]");
    expect(workspaceInteractionStyles).toContain("min-height: 44px");
  });
});


describe("workspace business table experience", () => {
  it("keeps native tables readable with numeric alignment and clear row hierarchy", () => {
    expect(workspaceInteractionStyles).toContain("font-variant-numeric: tabular-nums");
    expect(workspaceInteractionStyles).toContain("table tbody tr:nth-child(even)");
    expect(workspaceInteractionStyles).toContain("table tbody tr:hover");
    expect(workspaceInteractionStyles).toContain("table thead th");
    expect(workspaceInteractionStyles).toContain("overflow-x: auto");
    expect(workspaceInteractionStyles).toContain("scrollbar-width: thin");
  });

  it("supports horizontal reading on mobile and keyboard focus", () => {
    expect(workspaceInteractionStyles).toContain("min-width: 520px");
    expect(workspaceInteractionStyles).toContain('table[tabindex="0"]):focus-visible');
    expect(workspaceInteractionStyles).toContain("overscroll-behavior-x");
  });

  it("keeps tables printable and respects reduced-motion preferences", () => {
    expect(workspaceInteractionStyles).toContain("@media print");
    expect(workspaceInteractionStyles).toContain("table-header-group");
    expect(workspaceInteractionStyles).toContain("@media (prefers-reduced-motion: reduce)");
  });
});


describe("workspace navigation viewport and keyboard access", () => {
  it("keeps long desktop navigation inside a scrollable sidebar region", () => {
    expect(workspaceExperienceStyles).toContain("@media (min-width: 681px)");
    expect(workspaceExperienceStyles).toContain("workspace-nav-disclosure");
    expect(workspaceExperienceStyles).toContain("overflow-y: auto");
    expect(workspaceExperienceStyles).toContain("overscroll-behavior-y: contain");
    expect(workspaceExperienceStyles).toContain("min-height: 0");
  });

  it("makes the navigation region keyboard-scrollable with visible focus", () => {
    const navigation = readFileSync(new URL("./workspace-navigation.tsx", import.meta.url), "utf8");
    expect(navigation).toContain('aria-label="Navigation principale"');
    expect(navigation).toContain("tabIndex={0}");
    expect(workspaceExperienceStyles).toContain(".workspace-navigation:focus-visible");
    expect(workspaceExperienceStyles).toContain("@media (forced-colors: active)");
  });

  it("preserves compact horizontal navigation on phones and reduced motion", () => {
    expect(workspaceExperienceStyles).toContain("@media (max-width: 680px)");
    expect(workspaceExperienceStyles).toContain("overscroll-behavior-x: contain");
    expect(workspaceExperienceStyles).toContain("@media (prefers-reduced-motion: reduce)");
  });
});


describe("deferred dashboard section loading continuity", () => {
  it("uses shape-matched skeletons for the streamed activity chart and recent documents", () => {
    expect(dashboard).toContain("pactora-activity-loading-chart");
    expect(dashboard).toContain("pactora-activity-loading-months");
    expect(dashboard).toContain("Array.from({ length: 6 }");
    expect(dashboard).toContain("sales-document-loading-list");
    expect(dashboard).toContain("sales-document-loading-row");
    expect(dashboard).toContain("Array.from({ length: 3 }");
    expect(dashboard).toContain('aria-busy="true"');
  });

  it("keeps dashboard skeletons responsive, reduced-motion safe and high-contrast aware", () => {
    expect(dashboardPremiumStyles).toContain(".pactora-activity-loading-chart");
    expect(dashboardPremiumStyles).toContain(".sales-document-loading-row");
    expect(dashboardPremiumStyles).toContain("@media (max-width: 680px)");
    expect(dashboardPremiumStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(dashboardPremiumStyles).toContain("@media (forced-colors: active)");
  });
});


describe("deferred dashboard contact details", () => {
  it("keeps the initial dashboard request to a bounded contact existence probe", () => {
    const parentStart = dashboard.indexOf("export default async function OrganizationPage");
    const parent = dashboard.slice(parentStart);
    expect(parent).toContain('from("business_contacts")');
    expect(parent).toContain('.select("id")');
    expect(parent).toContain(".limit(13)");
    expect(parent).toContain("const { data: contactsResultRows, error: contactsError } = contactsResult;");
    expect(parent).toContain('contactsError ? "—" : contactsCountLabel');
    expect(parent).not.toContain('select("id, display_name, kind, email, phone, tax_identifier, address, notes")');
  });

  it("streams the detailed, tenant-scoped contact preview behind a matching loading state", () => {
    const deferred = dashboard.slice(
      dashboard.indexOf("async function RecentContactsSection"),
      dashboard.indexOf("export default async function OrganizationPage"),
    );
    expect(deferred).toContain('from("business_contacts")');
    expect(deferred).toContain('select("id, display_name, kind, email, phone, tax_identifier, address, notes")');
    expect(deferred).toContain('.eq("organization_id", organizationId)');
    expect(deferred).toContain(".limit(13)");
    expect(dashboard).toContain("<RecentContactsSection supabase={supabase}");
    expect(dashboard).toContain('aria-label="Chargement du carnet de contacts"');
    expect(dashboard).toContain("Chargement des contacts…");
  });

  it("preserves the 12-contact preview and permission-aware management actions", () => {
    expect(dashboard).toContain("const contacts = (contactRows ?? []).slice(0, 12)");
    expect(dashboard).toContain("Aperçu limité aux 12 premiers contacts.");
    expect(dashboard).toContain("canEditOperations && <ContactManagementForms");
    expect(dashboard).toContain("<CreateContactForm organizationId={organizationId} />");
  });
});
