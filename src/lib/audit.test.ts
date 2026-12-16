import { describe, expect, it } from "vitest";
import { presentAuditEvent } from "./audit";

describe("presentAuditEvent", () => {
  it.each([
    ["organization.created", "team", "Espace créé"],
    ["document.version_uploaded", "documents", "Version documentaire ajoutée"],
    ["document.version_integrity_verified", "documents", "Intégrité d’une version confirmée"],
    ["document.version_integrity_mismatch", "documents", "Anomalie d’intégrité détectée"],
    ["document.archived", "documents", "Document archivé"],
    ["document.restored", "documents", "Document restauré"],
    ["contact.created", "commercial", "Contact créé"],
    ["contact.archived", "commercial", "Contact archivé"],
    ["contact.restored", "commercial", "Contact restauré"],
    ["sales_document.created", "commercial", "Document commercial créé"],
    ["sales_document.status_changed", "commercial", "Statut commercial modifié"],
    ["payment.recorded", "commercial", "Paiement enregistré"],
    ["expense.created", "commercial", "Dépense enregistrée"],
    ["expense.status_changed", "commercial", "Statut d’une dépense modifié"],
    ["expense.payment_recorded", "commercial", "Décaissement enregistré"],
    ["expense_budget.saved", "commercial", "Budget enregistré"],
    ["expense_budget.activated", "commercial", "Budget activé"],
    ["cash_account.created", "commercial", "Compte de trésorerie créé"],
    ["cash_account.archived", "commercial", "Compte de trésorerie archivé"],
    ["cash_transfer.recorded", "commercial", "Transfert interne enregistré"],
    ["cash_movement.attributed", "commercial", "Mouvement historique rapproché"],
    ["contract.created", "commercial", "Contrat créé"],
    ["contract.status_changed", "commercial", "Statut contractuel modifié"],
    ["obligation.status_changed", "commercial", "Obligation mise à jour"],
    ["contract.evidence_added", "documents", "Élément de preuve ajouté"],
    ["contract.approval_requested", "commercial", "Approbation contractuelle demandée"],
    ["contract.approved", "commercial", "Contrat approuvé"],
    ["contract.rejected", "commercial", "Contrat refusé"],
    ["contract.approval_cancelled", "commercial", "Demande d’approbation retirée"],
    ["organization.invitation_created", "team", "Invitation créée"],
    ["organization.invitation_accepted", "team", "Invitation acceptée"],
    ["organization.invitation_revoked", "team", "Invitation révoquée"],
    ["organization.member_role_changed", "team", "Rôle d’un membre modifié"],
    ["organization.member_suspended", "team", "Accès d’un membre suspendu"],
    ["organization.member_reactivated", "team", "Accès d’un membre réactivé"],
  ] as const)("maps %s to its stable presentation", (action, category, title) => {
    const result = presentAuditEvent(action, "business_contact");
    expect(result.category).toBe(category);
    expect(result.title).toBe(title);
    expect(result.description.length).toBeGreaterThan(0);
  });

  it("uses a neutral fallback for future event keys", () => {
    expect(presentAuditEvent("future.event", "custom_entity")).toEqual({
      title: "Activité enregistrée",
      description: "Une opération concernant custom entity a été journalisée.",
      category: "system",
      tone: "neutral",
    });
  });

  it("does not accept or expose event metadata", () => {
    const result = presentAuditEvent("payment.recorded", "sales_payment");
    expect(result).not.toHaveProperty("metadata");
    expect(result).not.toHaveProperty("actor_user_id");
  });
});
