export type WorkspaceSetupTaskId = "contact" | "document" | "cash";

export type WorkspaceSetupTask = {
  id: WorkspaceSetupTaskId;
  label: string;
  detail: string;
  href: string;
  done: boolean;
};

export function buildWorkspaceSetupTasks(input: {
  organizationId: string;
  canEditOperations: boolean;
  canManageOperations: boolean;
  contactsCount: number;
  hasDocuments: boolean;
  hasCashAccount: boolean;
}): WorkspaceSetupTask[] {
  const tasks: WorkspaceSetupTask[] = [];

  if (input.canEditOperations) {
    tasks.push({
      id: "contact",
      label: "Ajouter un premier contact",
      detail: "Centralisez vos clients et fournisseurs.",
      href: "#contacts",
      done: input.contactsCount > 0,
    });
    tasks.push({
      id: "document",
      label: "Créer votre premier document",
      detail: "Préparez un devis ou une facture.",
      href: "#operations",
      done: input.hasDocuments,
    });
  }

  if (input.canManageOperations) {
    tasks.push({
      id: "cash",
      label: "Configurer la trésorerie",
      detail: "Ajoutez un compte pour suivre vos soldes et encaissements.",
      href: `/app/${input.organizationId}/cash`,
      done: input.hasCashAccount,
    });
  }

  return tasks;
}
