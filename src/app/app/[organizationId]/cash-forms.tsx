"use client";

import { useActionState, useState, type FormEvent } from "react";
import { currencyFractionDigits } from "@/lib/money";
import { archiveCashAccountAction, attributeHistoricalCashMovementAction, createCashAccountAction, createCashTransferAction } from "./cash-actions";

type AccountOption = { id: string; name: string; currency: string; status: string };

function toMinor(value: string, digits: number, allowNegative = false): number | null {
  const normalized = value.trim().replace(",", ".");
  const sign = normalized.startsWith("-") ? -1n : 1n;
  const unsigned = normalized.replace(/^-/, "");
  const pattern = digits === 0 ? /^\d+$/ : new RegExp("^\\d+(?:\\.\\d{1," + digits + "})?$");
  if (!pattern.test(unsigned) || (sign < 0n && !allowNegative)) return null;
  const [whole, fraction = ""] = unsigned.split(".");
  const minor = sign * (BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0"));
  if (minor < -BigInt(Number.MAX_SAFE_INTEGER) || minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minor);
}

const accountTypes = [
  ["cash", "Caisse / espèces"],
  ["bank", "Compte bancaire"],
  ["mobile_money", "Portefeuille Mobile Money"],
  ["card_clearing", "Compte de règlement carte"],
  ["other", "Autre compte"],
] as const;

export function CashAccountForm({ organizationId, currency, today }: { organizationId: string; currency: string; today: string }) {
  const digits = currencyFractionDigits(currency);
  const [openingBalance, setOpeningBalance] = useState("0");
  const [state, action, pending] = useActionState(createCashAccountAction, {});
  const minor = toMinor(openingBalance, digits, true);
  function validate(event: FormEvent<HTMLFormElement>) {
    if (minor === null) {
      event.preventDefault();
      return;
    }
  }
  return <form action={action} onSubmit={validate} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="currency" value={currency}/>
    <input type="hidden" name="openingBalanceMinor" value={minor ?? ""}/>
    <div className="cash-form-grid">
      <label>Nom du compte<input name="name" minLength={2} maxLength={120} required placeholder="Ex. Caisse principale"/></label>
      <label>Type de compte<select name="accountType" defaultValue="cash">{accountTypes.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <label>Solde initial ({currency})<input type="number" step={digits === 0 ? "1" : "0." + "0".repeat(Math.max(0,digits-1)) + "1"} value={openingBalance} onChange={event=>setOpeningBalance(event.target.value)} required/></label>
      <label>Date du solde initial<input type="date" name="openingBalanceDate" defaultValue={today} max={today} required/></label>
    </div>
    <p className="cash-form-note">Le solde initial représente le montant réellement présent sur ce compte à la date indiquée. Il ne doit pas être saisi une seconde fois dans les mouvements.</p>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="cash-submit" type="submit" disabled={pending || minor === null}>{pending ? "Création…" : "Créer le compte"}</button>
  </form>;
}

export function CashTransferForm({ organizationId, accounts, today }: {
  organizationId: string; accounts: AccountOption[]; today: string;
}) {
  const active = accounts.filter(account => account.status === "active");
  const currencies = [...new Set(active.map(account => account.currency))];
  const [currency, setCurrency] = useState(currencies[0] ?? "XOF");
  const matching = active.filter(account => account.currency === currency);
  const [amount, setAmount] = useState("");
  const [state, action, pending] = useActionState(createCashTransferAction, {});
  const digits = currencyFractionDigits(currency);
  const minor = toMinor(amount, digits);
  return <form action={action} className="cash-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="currency" value={currency}/>
    <input type="hidden" name="amountMinor" value={minor ?? ""}/>
    <div className="cash-form-grid">
      <label>Devise<select value={currency} onChange={event=>{setCurrency(event.target.value);setAmount("");}}>{currencies.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
      <label>Compte source<select name="sourceAccountId" required defaultValue=""><option value="" disabled>Choisir le compte débité</option>{matching.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
      <label>Compte destinataire<select name="destinationAccountId" required defaultValue=""><option value="" disabled>Choisir le compte crédité</option>{matching.map(account=><option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
      <label>Montant transféré ({currency})<input type="number" min="0" step={digits === 0 ? "1" : "0." + "0".repeat(Math.max(0,digits-1)) + "1"} value={amount} onChange={event=>setAmount(event.target.value)} required/></label>
      <label>Date du transfert<input type="date" name="transferDate" defaultValue={today} max={today} required/></label>
      <label>Référence (facultatif)<input name="reference" maxLength={160} placeholder="Référence interne ou bancaire"/></label>
    </div>
    <label>Note (facultatif)<textarea name="notes" rows={2} maxLength={2000}/></label>
    <p className="cash-form-note">Un transfert déplace les fonds entre deux comptes de même devise. Il ne constitue ni un revenu ni une dépense et ne modifie pas la trésorerie totale.</p>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="cash-submit" type="submit" disabled={pending || matching.length < 2 || minor === null || minor <= 0}>{pending ? "Enregistrement…" : "Enregistrer le transfert"}</button>
  </form>;
}

export function ArchiveCashAccountForm({ organizationId, accountId }: { organizationId: string; accountId: string }) {
  const [state, action, pending] = useActionState(archiveCashAccountAction, {});
  return <form action={action} className="cash-archive-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="accountId" value={accountId}/>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="quiet-button" type="submit" disabled={pending}>{pending ? "Archivage…" : "Archiver le compte"}</button>
  </form>;
}


const historicalMovementLabels: Record<string, string> = {
  sales_payment: "Encaissement client",
  sales_refund: "Remboursement client",
  expense_payment: "Décaissement fournisseur",
};

export function AttributeCashMovementForm({
  organizationId, sourceType, sourceId, currency, accounts,
}: {
  organizationId: string;
  sourceType: "sales_payment" | "sales_refund" | "expense_payment";
  sourceId: string;
  currency: string;
  accounts: AccountOption[];
}) {
  const matching = accounts.filter(account => account.status === "active" && account.currency === currency);
  const [state, action, pending] = useActionState(attributeHistoricalCashMovementAction, {});
  return <form action={action} className="cash-reconcile-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="sourceType" value={sourceType}/>
    <input type="hidden" name="sourceId" value={sourceId}/>
    <label>
      Compte de rattachement
      <select name="accountId" required defaultValue="">
        <option value="" disabled>Choisir un compte · {currency}</option>
        {matching.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select>
    </label>
    {matching.length === 0 && <p className="auth-error" role="alert">Aucun compte actif en {currency}. Créez ou réactivez un compte adapté avant le rapprochement.</p>}
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button className="quiet-button" type="submit" disabled={pending || matching.length === 0}>{pending ? "Rapprochement…" : "Rattacher au compte"}</button>
  </form>;
}
