export type AuditCategory = "documents" | "commercial" | "team" | "system";
export type AuditTone = "neutral" | "positive" | "warning";

export interface AuditEventPresentation {
  title: string;
  description: string;
  category: AuditCategory;
  tone: AuditTone;
}

/**
 * Maps persisted audit action keys to intentionally minimal UI copy.
 * Metadata is not accepted here: audit payloads can contain personal or
 * commercially sensitive values and must not be rendered wholesale.
 */
export function presentAuditEvent(action: string, entityType: string): AuditEventPresentation {
  switch (action) {
    case "feedback.status_changed":
      return { title: "Statut d’un retour modifié", description: "Le traitement d’un retour utilisateur a été mis à jour.", category: "team", tone: "neutral" };
    case "organization.created":
      return { title: "Espace créé", description: "L’organisation a été initialisée.", category: "team", tone: "positive" };
    case "document.version_restored":
      return { title: "Version documentaire restaurée", description: "Une ancienne version Word a été réenregistrée comme nouvelle version sans écraser l’historique.", category: "documents", tone: "positive" };
    case "document.version_uploaded":
      return { title: "Version documentaire ajoutée", description: "Une nouvelle version a été déposée dans le coffre privé.", category: "documents", tone: "positive" };
    case "document.archived":
      return { title: "Document archivé", description: "Un document du coffre a été archivé.", category: "documents", tone: "warning" };
    case "document.updated":
      return { title: "Document modifié", description: "Les informations d’un document ont été mises à jour.", category: "documents", tone: "neutral" };
    case "contact.created":
      return { title: "Contact créé", description: "Un client ou fournisseur a été ajouté au répertoire.", category: "commercial", tone: "positive" };
    case "contact.updated":
      return { title: "Contact modifié", description: "Les informations d’un contact ont été mises à jour.", category: "commercial", tone: "neutral" };
    case "contact.archived":
      return { title: "Contact archivé", description: "Un contact a été retiré du répertoire actif.", category: "commercial", tone: "warning" };
    case "contact.restored":
      return { title: "Contact restauré", description: "Un contact a retrouvé sa place dans le répertoire actif.", category: "commercial", tone: "positive" };
    case "sales_document.created":
      return { title: "Document commercial créé", description: "Un devis, une facture ou un autre document commercial a été préparé.", category: "commercial", tone: "positive" };
    case "sales_document.status_changed":
      return { title: "Statut commercial modifié", description: "Le cycle de vie d’un document commercial a évolué.", category: "commercial", tone: "neutral" };
    case "payment_receipt.share_created":
      return { title: "Lien client créé", description: "Un accès temporaire à un reçu a été généré.", category: "commercial", tone: "positive" };
    case "payment_receipt.share_revoked":
      return { title: "Lien client révoqué", description: "Un accès partagé à un reçu a été désactivé.", category: "commercial", tone: "warning" };
    case "payment.recorded":
      return { title: "Paiement enregistré", description: "Un encaissement a été ajouté au journal des paiements.", category: "commercial", tone: "positive" };
    case "expense.created":
      return { title: "Dépense enregistrée", description: "Une nouvelle dépense a été créée dans le registre financier.", category: "commercial", tone: "positive" };
    case "expense.status_changed":
      return { title: "Statut d’une dépense modifié", description: "Le cycle d’approbation ou de règlement d’une dépense a évolué.", category: "commercial", tone: "neutral" };
    case "expense.payment_recorded":
      return { title: "Décaissement enregistré", description: "Une sortie de trésorerie a été ajoutée au journal immuable des paiements sortants.", category: "commercial", tone: "positive" };
    case "expense_budget.saved":
      return { title: "Budget enregistré", description: "Un budget prévisionnel a été créé ou actualisé en brouillon.", category: "commercial", tone: "neutral" };
    case "expense_budget.activated":
      return { title: "Budget activé", description: "Une enveloppe budgétaire a été approuvée et verrouillée.", category: "commercial", tone: "positive" };
    case "cash_account.created":
      return { title: "Compte de trésorerie créé", description: "Un compte financier a été ajouté à l’organisation.", category: "commercial", tone: "positive" };
    case "cash_account.archived":
      return { title: "Compte de trésorerie archivé", description: "Un compte financier a été fermé aux nouveaux mouvements.", category: "commercial", tone: "warning" };
    case "cash_transfer.recorded":
      return { title: "Transfert interne enregistré", description: "Des fonds ont été déplacés entre deux comptes de l’organisation.", category: "commercial", tone: "neutral" };
    case "cash_movement.attributed":
      return { title: "Mouvement historique rapproché", description: "Une écriture financière existante a été rattachée à un compte sans modifier son journal d’origine.", category: "commercial", tone: "positive" };
    case "contract.created":
      return { title: "Contrat créé", description: "Un nouvel engagement a été ajouté au registre contractuel.", category: "commercial", tone: "positive" };
    case "contract.status_changed":
      return { title: "Statut contractuel modifié", description: "Le cycle de vie d’un contrat a été mis à jour.", category: "commercial", tone: "neutral" };
    case "obligation.status_changed":
      return { title: "Obligation mise à jour", description: "L’avancement d’un engagement contractuel a évolué.", category: "commercial", tone: "neutral" };
    case "contract.evidence_added":
      return { title: "Élément de preuve ajouté", description: "Une référence documentaire ou une note a été associée à un contrat.", category: "documents", tone: "positive" };
    case "contract.approval_requested":
      return { title: "Approbation contractuelle demandée", description: "Un contrat a été transmis au circuit de validation interne.", category: "commercial", tone: "neutral" };
    case "contract.approved":
      return { title: "Contrat approuvé", description: "Un propriétaire ou administrateur distinct a validé le contrat et déclenché son activation.", category: "commercial", tone: "positive" };
    case "contract.rejected":
      return { title: "Contrat refusé", description: "Le contrat reste en brouillon après la décision du valideur.", category: "commercial", tone: "warning" };
    case "contract.approval_cancelled":
      return { title: "Demande d’approbation retirée", description: "Une demande de validation interne a été annulée.", category: "commercial", tone: "neutral" };
    case "organization.invitation_created":
      return { title: "Invitation créée", description: "Une invitation à rejoindre l’organisation a été générée.", category: "team", tone: "positive" };
    case "organization.invitation_accepted":
      return { title: "Invitation acceptée", description: "Un nouveau membre a rejoint l’organisation.", category: "team", tone: "positive" };
    case "organization.invitation_revoked":
      return { title: "Invitation révoquée", description: "Une invitation en attente a été annulée.", category: "team", tone: "warning" };
    case "organization.member_role_changed":
      return { title: "Rôle d’un membre modifié", description: "Les autorisations d’un membre ont été mises à jour.", category: "team", tone: "neutral" };
    case "organization.member_suspended":
      return { title: "Accès d’un membre suspendu", description: "Un membre ne peut plus accéder à cet espace.", category: "team", tone: "warning" };
    case "organization.member_reactivated":
      return { title: "Accès d’un membre réactivé", description: "L’accès d’un membre a été rétabli.", category: "team", tone: "positive" };
    default:
      return {
        title: "Activité enregistrée",
        description: entityType ? `Une opération concernant ${entityType.replaceAll("_", " ")} a été journalisée.` : "Une opération a été journalisée.",
        category: "system",
        tone: "neutral",
      };
  }
}
