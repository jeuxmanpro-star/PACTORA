import { expect, test } from "@playwright/test";

test("public demo lets visitors explore core modules and create a local invoice", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/demo");
  await expect(page.getByText("APERÇU INTERACTIF")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bonjour." })).toBeVisible();

  const demoNavigation = page.getByRole("navigation", { name: "Navigation de démonstration" });
  const invoicesNavigationButton = demoNavigation.getByRole("button", { name: "Facturation" });
  await invoicesNavigationButton.scrollIntoViewIfNeeded();
  await invoicesNavigationButton.click();
  await expect(page.getByRole("heading", { name: "Facturation" })).toBeVisible();
  await page.getByPlaceholder("Rechercher une facture…").fill("Kaya");
  await expect(page.getByText("FAC-2026-018")).toBeVisible();
  await expect(page.getByText("FAC-2026-017")).toHaveCount(0);

  await page.getByRole("button", { name: "Créer une facture" }).click();
  const invoiceDialog = page.getByRole("dialog");
  await invoiceDialog.getByLabel("Nom du client").fill("Client de démonstration");
  await invoiceDialog.getByLabel("Montant (FCFA)").fill("123456");
  const submitInvoice = invoiceDialog.getByRole("button", { name: "Ajouter à la démo" });
  await submitInvoice.scrollIntoViewIfNeeded();
  await expect(submitInvoice).toBeInViewport();
  await submitInvoice.click();
  await expect(page.getByRole("heading", { name: "Facturation" })).toBeVisible();
  await expect(page.getByText("FAC-DÉMO-004")).toBeVisible();
  await expect(page.getByText("Client de démonstration")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Facture d’essai ajoutée localement");
  await expect(page.getByRole("status")).toContainText("n’a pas été enregistrée sur les serveurs PACTORA");

  const modules = [
    { name: "Contacts", heading: "Contacts", action: "Nouveau contact", feedback: "Ajout de contact" },
    { name: "Documents", heading: "Documents", action: "Ajouter un document", feedback: "Import de document" },
    { name: "Signatures", heading: "Signatures", action: "Demander une signature", feedback: "Nouvelle demande de signature" },
    { name: "Contrats", heading: "Contrats", action: "Créer un contrat", feedback: "Nouveau contrat" },
  ];

  for (const workspaceModule of modules) {
    const moduleButton = demoNavigation.getByRole("button", { name: new RegExp(`${workspaceModule.name}import { expect, test } from "@playwright/test";

test("public demo lets visitors explore core modules and create a local invoice", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/demo");
  await expect(page.getByText("APERÇU INTERACTIF")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bonjour." })).toBeVisible();

  const demoNavigation = page.getByRole("navigation", { name: "Navigation de démonstration" });
  const invoicesNavigationButton = demoNavigation.getByRole("button", { name: "Facturation" });
  await invoicesNavigationButton.scrollIntoViewIfNeeded();
  await invoicesNavigationButton.click();
  await expect(page.getByRole("heading", { name: "Facturation" })).toBeVisible();
  await page.getByPlaceholder("Rechercher une facture…").fill("Kaya");
  await expect(page.getByText("FAC-2026-018")).toBeVisible();
  await expect(page.getByText("FAC-2026-017")).toHaveCount(0);

  await page.getByRole("button", { name: "Créer une facture" }).click();
  const invoiceDialog = page.getByRole("dialog");
  await invoiceDialog.getByLabel("Nom du client").fill("Client de démonstration");
  await invoiceDialog.getByLabel("Montant (FCFA)").fill("123456");
  const submitInvoice = invoiceDialog.getByRole("button", { name: "Ajouter à la démo" });
  await submitInvoice.scrollIntoViewIfNeeded();
  await expect(submitInvoice).toBeInViewport();
  await submitInvoice.click();
  await expect(page.getByRole("heading", { name: "Facturation" })).toBeVisible();
  await expect(page.getByText("FAC-DÉMO-004")).toBeVisible();
  await expect(page.getByText("Client de démonstration")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Facture d’essai ajoutée localement");
  await expect(page.getByRole("status")).toContainText("n’a pas été enregistrée sur les serveurs PACTORA");

  const modules = [
    { name: "Contacts", heading: "Contacts", action: "Nouveau contact", feedback: "Ajout de contact" },
    { name: "Documents", heading: "Documents", action: "Ajouter un document", feedback: "Import de document" },
    { name: "Signatures", heading: "Signatures", action: "Demander une signature", feedback: "Nouvelle demande de signature" },
    { name: "Contrats", heading: "Contrats", action: "Créer un contrat", feedback: "Nouveau contrat" },
  ];

  for (const workspaceModule of modules) {
    ) });
    await moduleButton.scrollIntoViewIfNeeded();
    await moduleButton.click();
    await expect(page.getByRole("heading", { name: workspaceModule.heading, exact: true })).toBeVisible();
    await page.getByRole("button", { name: new RegExp(workspaceModule.action) }).click();
    await expect(page.getByRole("status")).toContainText(workspaceModule.feedback);
  }

  expect(pageErrors).toEqual([]);
});

test("commercial workshop saves, converts and restores local demo documents", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/demo/atelier-commercial");
  await page.getByLabel("Nom du client").fill("Atelier de test");
  await page.getByLabel("E-mail du client").fill("contact@atelier-test.example");
  await page.getByLabel("Adresse du client").fill("Ouagadougou, Burkina Faso");
  await page.getByLabel("Date d’échéance / validité").fill("2027-01-15");
  await page.getByLabel("Notes et conditions").fill("Paiement à réception.");
  await page.getByLabel("Désignation").fill("Prestation de conseil");
  await page.getByLabel("Prix unitaire").fill("10000");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();

  await expect(page.getByText("DEV-DEMO-0001", { exact: true })).toHaveCount(2);
  await expect(page.locator("[class*=savedRow]").getByText(/Atelier de test/)).toHaveCount(1);
  await expect(page.getByText("contact@atelier-test.example", { exact: true })).toBeVisible();
  await expect(page.getByText(/Échéance 2027-01-15/)).toBeVisible();
  await page.getByRole("button", { name: "Convertir en facture" }).click();
  await expect(page.getByText("FAC-DEMO-0001", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("DEV-DEMO-0001", { exact: true })).toHaveCount(2);
  await expect(page.getByText("FAC-DEMO-0001", { exact: true })).toBeVisible();
  const restoredRows = page.locator("[class*=savedRow]").filter({ hasText: "Atelier de test" });
  await expect(restoredRows).toHaveCount(2);
  await expect(restoredRows.nth(0).getByText(/contact@atelier-test\.example/)).toBeVisible();
  await expect(restoredRows.nth(1).getByText(/contact@atelier-test\.example/)).toBeVisible();
  await expect(restoredRows.nth(0).getByText(/Échéance 2027-01-15/)).toBeVisible();
  expect(pageErrors).toEqual([]);
});
