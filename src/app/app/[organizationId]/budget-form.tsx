"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { currencyFractionDigits } from "@/lib/money";
import { activateExpenseBudgetAction, saveExpenseBudgetAction } from "./budget-actions";

const categories = [
  ["rent", "Loyer"], ["utilities", "Eau et électricité"], ["payroll", "Personnel"],
  ["transport", "Transport"], ["supplies", "Fournitures"], ["equipment", "Équipements"],
  ["marketing", "Marketing"], ["telecom", "Télécommunications"], ["taxes", "Impôts et taxes"],
  ["insurance", "Assurances"], ["maintenance", "Maintenance"],
  ["professional_services", "Services professionnels"], ["other", "Autres"],
] as const;

type BudgetLine = { category: string; amount: string };

function toMinorUnits(value: string, digits: number): number | null {
  const normalized = value.trim().replace(",", ".");
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${digits}})?$`);
  if (!pattern.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const minor = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minor);
}

export function BudgetForm({ organizationId, currency, today }: { organizationId: string; currency: string; today: string }) {
  const [lines, setLines] = useState<BudgetLine[]>([{ category: "rent", amount: "" }]);
  const [localError, setLocalError] = useState("");
  const [savedBudgetId, setSavedBudgetId] = useState("");
  const [saveState, saveAction, saving] = useActionState(saveExpenseBudgetAction, {});
  const [activateState, activateAction, activating] = useActionState(activateExpenseBudgetAction, {});
  const digits = currencyFractionDigits(currency);
  const availableCategories = useMemo(() => categories.filter(([key]) => !lines.some((line, index) => line.category === key && index !== -1)), [lines]);
  useEffect(() => {
    if (saveState.budgetId) setSavedBudgetId(saveState.budgetId);
  }, [saveState.budgetId]);

  function updateLine(index: number, patch: Partial<BudgetLine>) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    const amounts = lines.map((line) => toMinorUnits(line.amount, digits));
    if (lines.length < 1 || lines.some((line) => !line.category) || amounts.some((amount) => amount === null)) {
      event.preventDefault();
      setLocalError(digits === 0
        ? "Saisissez un montant entier strictement positif pour chaque catégorie."
        : `Saisissez un montant positif avec au maximum ${digits} décimale(s).`);
      return;
    }
    if (new Set(lines.map((line) => line.category)).size !== lines.length) {
      event.preventDefault();
      setLocalError("Chaque catégorie doit être unique dans un même budget.");
      return;
    }
    setLocalError("");
    setSavedBudgetId("");
  }

  const serializedLines = JSON.stringify(lines.map((line) => ({
    category: line.category,
    amount_minor: toMinorUnits(line.amount, digits),
  })));

  return (
    <div className="budget-form-stack">
      <form action={saveAction} onSubmit={submit} className="budget-form">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="currency" value={currency} />
        <input type="hidden" name="lines" value={serializedLines} />
        <div className="budget-form-grid">
          <label>Nom du budget<input name="name" required minLength={2} maxLength={120} placeholder="Ex. Fonctionnement – T1" /></label>
          <label>Début de période<input type="date" name="periodStart" required defaultValue={today.slice(0, 8) + "01"} /></label>
          <label>Fin de période<input type="date" name="periodEnd" required defaultValue={today} /></label>
          <div className="budget-currency-note"><small>DEVISE DU BUDGET</small><strong>{currency}</strong><span>{digits === 0 ? "Montants sans décimales" : `${digits} décimale(s) autorisée(s)`}</span></div>
        </div>
        <div className="budget-lines-heading"><div><small>RÉPARTITION PAR CATÉGORIE</small><h3>Allocations prévisionnelles</h3></div><button type="button" className="quiet-button" disabled={lines.length >= 13} onClick={() => setLines((current) => [...current, { category: categories.find(([key]) => !current.some((line) => line.category === key))?.[0] ?? "other", amount: "" }])}>+ Ajouter une catégorie</button></div>
        <div className="budget-lines">
          {lines.map((line, index) => (
            <div className="budget-line" key={index}>
              <label>Catégorie<select value={line.category} onChange={(event) => updateLine(index, { category: event.target.value })}>
                {categories.map(([key, label]) => <option key={key} value={key} disabled={lines.some((other, otherIndex) => other.category === key && otherIndex !== index)}>{label}</option>)}
              </select></label>
              <label>Plafond ({currency})<input type="number" min="0" step={digits === 0 ? "1" : `0.${"0".repeat(Math.max(0, digits - 1))}1`} value={line.amount} onChange={(event) => updateLine(index, { amount: event.target.value })} placeholder="0" /></label>
              <button type="button" className="budget-remove" aria-label={`Supprimer la catégorie ${line.category}`} disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}>×</button>
            </div>
          ))}
        </div>
        {localError && <p className="auth-error" role="alert">{localError}</p>}
        {saveState.error && <p className="auth-error" role="alert">{saveState.error}</p>}
        {saveState.success && <p className="auth-success" role="status">{saveState.success}</p>}
        <button className="budget-submit" type="submit" disabled={saving}> {saving ? "Enregistrement…" : "Enregistrer le brouillon"}</button>
      </form>
      {savedBudgetId && (
        <form action={activateAction} className="budget-activate-form">
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="budgetId" value={savedBudgetId} />
          <p>Le brouillon est enregistré. Son activation verrouillera définitivement les allocations et empêchera tout autre budget actif de chevaucher cette période dans la même devise.</p>
          {activateState.error && <p className="auth-error" role="alert">{activateState.error}</p>}
          {activateState.success && <p className="auth-success" role="status">{activateState.success}</p>}
          <button type="submit" className="budget-activate" disabled={activating}>{activating ? "Activation…" : "Activer ce budget"}</button>
        </form>
      )}
    </div>
  );
}
