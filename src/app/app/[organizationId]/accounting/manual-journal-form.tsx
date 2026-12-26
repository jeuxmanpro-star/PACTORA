"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { currencyFractionDigits, formatMinorAmount, parseMinorAmount } from "@/lib/money";
import { postManualAccountingJournal } from "./actions";

type AccountOption = { id: string; account_code: string; account_name: string };
type Line = { key: string; accountId: string; side: "debit" | "credit"; amount: string; memo: string };

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="accounting-button" disabled={pending || disabled}>
      {pending ? "Comptabilisation…" : "Comptabiliser l’écriture"}
    </button>
  );
}

export function ManualJournalForm({
  organizationId,
  currency,
  accounts,
  idempotencyKey,
  today,
}: {
  organizationId: string;
  currency: string;
  accounts: AccountOption[];
  idempotencyKey: string;
  today: string;
}) {
  const [lines, setLines] = useState<Line[]>([
    { key: "line-1", accountId: "", side: "debit", amount: "", memo: "" },
    { key: "line-2", accountId: "", side: "credit", amount: "", memo: "" },
  ]);

  const digits = currencyFractionDigits(currency);
  let totalDebit = 0n;
  let totalCredit = 0n;
  let allAmountsValid = true;
  for (const line of lines) {
    let amount: bigint | null = null;
    try {
      amount = parseMinorAmount(line.amount, currency);
    } catch {
      amount = null;
    }
    if (amount === null || amount <= 0n) allAmountsValid = false;
    else if (line.side === "debit") totalDebit += amount;
    else totalCredit += amount;
  }
  const balanced = lines.length >= 2 && allAmountsValid && totalDebit > 0n && totalDebit === totalCredit
    && lines.every((line) => line.accountId.length > 0);

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addLine() {
    if (lines.length >= 20) return;
    setLines((current) => [
      ...current,
      { key: `line-${Date.now()}-${current.length}`, accountId: "", side: "debit", amount: "", memo: "" },
    ]);
  }

  function removeLine(key: string) {
    if (lines.length <= 2) return;
    setLines((current) => current.filter((line) => line.key !== key));
  }

  return (
    <form action={postManualAccountingJournal} className="accounting-manual-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <div className="accounting-field-grid">
        <label className="accounting-field">
          <span>Date d’écriture</span>
          <input type="date" name="entryDate" defaultValue={today} required />
        </label>
        <label className="accounting-field accounting-field-wide">
          <span>Libellé de l’écriture</span>
          <input type="text" name="description" minLength={3} maxLength={500} required placeholder="Ex. Règlement note de frais, provision, réouverture…" />
        </label>
      </div>

      <p className="accounting-help">
        Devise de l’écriture : <strong>{currency}</strong> ({digits} décimale{digits > 1 ? "s" : ""}). Montants saisis en {currency}, convertis en unités mineures côté serveur.
      </p>

      <div className="accounting-line-editor">
        {lines.map((line, index) => (
          <div className="accounting-line-row" key={line.key}>
            <span className="accounting-line-index">{index + 1}</span>
            <label className="accounting-field">
              <span className="sr-only">Compte de la ligne {index + 1}</span>
              <select name="lineAccountId" required value={line.accountId} onChange={(event) => updateLine(line.key, { accountId: event.target.value })}>
                <option value="">Choisir un compte…</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.account_code} — {account.account_name}</option>
                ))}
              </select>
            </label>
            <label className="accounting-field">
              <span className="sr-only">Sens de la ligne {index + 1}</span>
              <select name="lineSide" value={line.side} onChange={(event) => updateLine(line.key, { side: event.target.value as "debit" | "credit" })}>
                <option value="debit">Débit</option>
                <option value="credit">Crédit</option>
              </select>
            </label>
            <label className="accounting-field">
              <span className="sr-only">Montant de la ligne {index + 1}</span>
              <input type="text" inputMode="decimal" name="lineAmount" required value={line.amount} placeholder={digits === 0 ? "0" : "0.00"} onChange={(event) => updateLine(line.key, { amount: event.target.value })} />
            </label>
            <label className="accounting-field">
              <span className="sr-only">Note de la ligne {index + 1} (facultatif)</span>
              <input type="text" name="lineMemo" maxLength={500} value={line.memo} placeholder="Note (facultatif)" onChange={(event) => updateLine(line.key, { memo: event.target.value })} />
            </label>
            <button type="button" className="accounting-button-secondary" onClick={() => removeLine(line.key)} disabled={lines.length <= 2} aria-label={`Retirer la ligne ${index + 1}`}>
              Retirer
            </button>
          </div>
        ))}
      </div>

      <div className="accounting-line-actions">
        <button type="button" className="accounting-button-secondary" onClick={addLine} disabled={lines.length >= 20}>+ Ajouter une ligne</button>
        <div className="accounting-line-totals" aria-live="polite">
          <span>Débit : <strong>{formatMinorAmount(totalDebit, currency)}</strong></span>
          <span>Crédit : <strong>{formatMinorAmount(totalCredit, currency)}</strong></span>
          <span className={balanced ? "accounting-configured" : "accounting-missing"}>
            {balanced ? "Écriture équilibrée" : `Écart : ${formatMinorAmount(totalDebit - totalCredit, currency)}`}
          </span>
        </div>
        <SubmitButton disabled={!balanced || accounts.length === 0} />
      </div>
      {accounts.length === 0 && <p className="accounting-error">Installez d’abord le plan de comptes ou créez au moins un compte imputable actif.</p>}
    </form>
  );
}
