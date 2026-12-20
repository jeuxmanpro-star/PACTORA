"use client";

import { useActionState } from "react";
import { formatMinorAmount, currencyFractionDigits } from "@/lib/money";
import { saveReconciliationRuleAction, toggleReconciliationRuleAction, type ReconciliationRuleActionState } from "./cash-reconciliation-rule-actions";

type AccountOption = { id: string; name: string; currency: string; status: string };
export type ReconciliationRule = {
  id: string; account_id: string | null; name: string; description: string; direction: "any"|"in"|"out";
  match_field: "description"|"reference"|"either"; match_operator: "contains"|"starts_with"|"ends_with"|"exact";
  match_value: string; min_amount_minor: number|string|null; max_amount_minor: number|string|null;
  currency: string|null; suggested_category: string; priority: number; enabled: boolean;
};
export type ReconciliationRuleMatch = {
  reconciliation_id: string; line_id: string; rule_id: string; rule_name: string; suggested_category: string;
  priority: number; transaction_date: string; description: string; external_reference: string|null;
  direction: "in"|"out"; amount_minor: number|string; currency: string; confidence_score: number; reasons: string[];
};

function Feedback({ state }: { state: ReconciliationRuleActionState }) {
  return <>{state.error && <p className="auth-error" role="alert">{state.error}</p>}{state.success && <p className="auth-success" role="status">{state.success}</p>}</>;
}

function ToggleRule({ organizationId, rule }: { organizationId: string; rule: ReconciliationRule }) {
  const [state, action, pending] = useActionState(toggleReconciliationRuleAction, {});
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="ruleId" value={rule.id}/>
    <input type="hidden" name="enabled" value={rule.enabled ? "false" : "true"}/>
    <Feedback state={state}/>
    <button className="quiet-button" type="submit" disabled={pending}>{pending ? "Mise à jour…" : rule.enabled ? "Désactiver" : "Réactiver"}</button>
  </form>;
}

function toMajor(minor: number|string|null, currency: string|null) {
  if (minor === null || !currency) return null;
  const digits = currencyFractionDigits(currency);
  const amount = BigInt(String(minor));
  const factor = 10n ** BigInt(digits);
  const whole = amount / factor;
  const fraction = (amount % factor).toString().padStart(digits,"0");
  return digits ? `${whole}.${fraction}` : whole.toString();
}

export function CashReconciliationRulesPanel({
  organizationId, accounts, rules, matches
}: {
  organizationId: string; accounts: AccountOption[]; rules: ReconciliationRule[]; matches: ReconciliationRuleMatch[];
}) {
  const [state, action, pending] = useActionState(saveReconciliationRuleAction, {});
  const currencies = [...new Set(accounts.map(account => account.currency))].sort();
  const activeRules = rules.filter(rule => rule.enabled).length;
  return <section className="workspace-section">
    <div className="workspace-section-heading">
      <div><p className="eyebrow">AUTOMATISATION CONTRÔLÉE</p><h2>Règles intelligentes</h2></div>
      <span>{activeRules} active(s) · {matches.length} correspondance(s) suggérée(s)</span>
    </div>
    <p className="cash-form-note">Définissez une fois les habitudes de vos banques. Pactora repère ensuite les lignes compatibles, explique chaque correspondance et propose une classification. Aucune règle ne rapproche, ne paie ou ne comptabilise automatiquement une opération.</p>
    <div className="workspace-create">
      <h3>Créer une règle</h3>
      <form action={action} className="cash-form">
        <input type="hidden" name="organizationId" value={organizationId}/>
        <div className="cash-form-grid">
          <label>Nom de la règle<input name="name" maxLength={120} minLength={2} placeholder="Ex. Commissions Orange Bank" required/></label>
          <label>Compte ciblé<select name="accountId" defaultValue=""><option value="">Tous les comptes</option>{accounts.map(account=><option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></label>
          <label>Sens de l’opération<select name="direction" defaultValue="any"><option value="any">Entrée ou sortie</option><option value="out">Sortie</option><option value="in">Entrée</option></select></label>
          <label>Champ à analyser<select name="matchField" defaultValue="either"><option value="either">Libellé ou référence</option><option value="description">Libellé</option><option value="reference">Référence bancaire</option></select></label>
          <label>Condition<select name="operator" defaultValue="contains"><option value="contains">Contient</option><option value="starts_with">Commence par</option><option value="ends_with">Se termine par</option><option value="exact">Correspond exactement</option></select></label>
          <label>Texte recherché<input name="matchValue" minLength={2} maxLength={120} placeholder="commission, frais, salaire…" required/></label>
          <label>Catégorie proposée<select name="category" defaultValue="other">
            <option value="bank_fee">Frais bancaires</option><option value="interest">Intérêts / agios</option><option value="bank_transfer">Virement interne</option><option value="subscription">Abonnement</option><option value="payroll">Paie / salaires</option><option value="tax">Impôts / taxes</option><option value="customer_receipt">Encaissement client</option><option value="supplier_payment">Paiement fournisseur</option><option value="mobile_money">Mobile Money</option><option value="cash_withdrawal">Retrait d’espèces</option><option value="other">À examiner</option>
          </select></label>
          <label>Devise des seuils<select name="currency" defaultValue=""><option value="">Sans seuil de montant</option>{currencies.map(currency=><option key={currency} value={currency}>{currency}</option>)}</select></label>
          <label>Montant minimum (facultatif)<input name="minAmount" type="number" min="0" step="any" placeholder="0,00"/></label>
          <label>Montant maximum (facultatif)<input name="maxAmount" type="number" min="0" step="any" placeholder="0,00"/></label>
          <label>Priorité (plus petit = prioritaire)<input name="priority" type="number" min="0" max="1000" defaultValue="100" required/></label>
        </div>
        <label>Description interne (facultative)<input name="description" maxLength={500} placeholder="Quand et pourquoi utiliser cette règle…"/></label>
        <Feedback state={state}/>
        <button className="cash-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer la règle"}</button>
      </form>
    </div>
    <div className="cash-reconciliation-lines">
      <h3>Règles enregistrées ({rules.length})</h3>
      {!rules.length ? <p className="workspace-empty">Aucune règle pour le moment. Créez-en une ci-dessus ; les règles sont propres à cette organisation.</p> : rules.map(rule => {
        const hits = matches.filter(match => match.rule_id === rule.id);
        return <article className="cash-unattributed-row" key={rule.id}>
          <div className="cash-unattributed-main">
            <div className="cash-unattributed-heading"><strong>{rule.name}</strong><span className={rule.enabled ? "cash-state cash-state-active" : "cash-state"}>{rule.enabled ? "Active" : "Désactivée"}</span></div>
            <p>{rule.match_field === "either" ? "Libellé ou référence" : rule.match_field === "description" ? "Libellé" : "Référence"} · {rule.match_operator.replaceAll("_"," ")} · « {rule.match_value} » · {rule.direction === "any" ? "Tous les sens" : rule.direction === "in" ? "Entrées" : "Sorties"}</p>
            <p className="cash-form-note">Catégorie : {rule.suggested_category.replaceAll("_"," ")} · Priorité {rule.priority}{rule.currency ? ` · ${rule.currency}` : ""}{rule.min_amount_minor !== null ? ` · min ${toMajor(rule.min_amount_minor,rule.currency)}` : ""}{rule.max_amount_minor !== null ? ` · max ${toMajor(rule.max_amount_minor,rule.currency)}` : ""}</p>
            <p className="cash-form-note">{hits.length} ligne(s) correspondante(s) parmi les sessions ouvertes.</p>
            {hits.slice(0,3).map(hit => <p className="cash-form-note" key={hit.line_id}>{hit.transaction_date} · {hit.description} · {formatMinorAmount(BigInt(String(hit.amount_minor)),hit.currency)} · {hit.confidence_score}%</p>)}
          </div>
          <ToggleRule organizationId={organizationId} rule={rule}/>
        </article>;
      })}
    </div>
    <p className="cash-form-note">Les règles se testent en direct sur les relevés ouverts. Les critères sont combinés : compte, sens, devise, plage de montant et texte doivent tous correspondre. Les règles désactivées restent dans l’historique mais ne génèrent plus de suggestions.</p>
  </section>;
}
