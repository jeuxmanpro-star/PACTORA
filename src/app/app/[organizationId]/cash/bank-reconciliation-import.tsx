"use client";

import { useMemo, useRef, useState } from "react";
import { currencyFractionDigits, formatMinorAmount } from "@/lib/money";
import { parseBankStatementCsv, type BankStatementCsvPreview, type CsvDelimiter } from "@/lib/bank-statement-csv";
import {
  createBankReconciliationSessionAction,
  importBankStatementLinesAction,
} from "./bank-reconciliation-actions";

type BankAccount = { id: string; name: string; currency: string; opening_balance_date: string; status: string };
type ColumnMap = { date: string; amount: string; description: string; reference: string };
type PreparedLine = { date: string; amount_minor: number; description: string; reference: string | null };

function parseDate(value: string): string | null {
  const v = value.trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (match) {
    const [, y, m, d] = match;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return date.toISOString().slice(0, 10) === v ? v : null;
  }
  match = /^(\d{2})[/.](\d{2})[/.](\d{4})$/.exec(v);
  if (!match) return null;
  const [, d, m, y] = match;
  const iso = `${y}-${m}-${d}`;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.toISOString().slice(0, 10) === iso ? iso : null;
}

function parseMinor(value: string, digits: number, decimalSeparator: "." | ",", allowZero = false): number | null {
  let raw = value.trim().replace(/[\u00a0\u202f ]/g, "");
  if (!raw) return null;
  let negative = false;
  if (raw.startsWith("(") && raw.endsWith(")")) { negative = true; raw = raw.slice(1, -1); }
  if (raw.startsWith("-")) { negative = !negative; raw = raw.slice(1); }
  else if (raw.startsWith("+")) raw = raw.slice(1);
  const grouping = decimalSeparator === "." ? "," : ".";
  const parts = raw.split(decimalSeparator);
  if (parts.length > 2) return null;
  const integerPart = parts[0] ?? "";
  if (integerPart.includes(grouping)) {
    const groups = integerPart.split(grouping);
    if (!/^\d{1,3}$/.test(groups[0] ?? "") || groups.slice(1).some(group => !/^\d{3}$/.test(group))) return null;
  } else if (!/^\d+$/.test(integerPart)) return null;
  const normalizedInteger = integerPart.replaceAll(grouping, "");
  const fraction = parts[1] ?? "";
  if (digits === 0 ? fraction.length > 0 : fraction.length > digits || (fraction && !/^\d+$/.test(fraction))) return null;
  if (fraction && !/^\d+$/.test(fraction)) return null;
  const scale = 10n ** BigInt(digits);
  const minor = BigInt(normalizedInteger) * scale + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  const signed = negative ? -minor : minor;
  if ((!allowZero && signed === 0n) || signed < -BigInt(Number.MAX_SAFE_INTEGER) || signed > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(signed);
}

function columnIndex(headers: string[], value: string): number {
  return value ? headers.indexOf(value) : -1;
}

export function BankReconciliationImportPanel({
  organizationId, accounts, today,
}: { organizationId: string; accounts: BankAccount[]; today: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<BankStatementCsvPreview | null>(null);
  const [fileName, setFileName] = useState("");
  const [checksum, setChecksum] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [delimiter, setDelimiter] = useState<"auto" | CsvDelimiter>("auto");
  const [accountId, setAccountId] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [opening, setOpening] = useState("");
  const [closing, setClosing] = useState("");
  const [decimalSeparator, setDecimalSeparator] = useState<"." | ",">(",");
  const [mapping, setMapping] = useState<ColumnMap>({ date: "", amount: "", description: "", reference: "" });
  const [sessionId, setSessionId] = useState("");
  const [imported, setImported] = useState(false);

  const account = accounts.find(item => item.id === accountId);
  const digits = account ? currencyFractionDigits(account.currency) : 0;
  const mappedLines = useMemo(() => {
    if (!preview) return { lines: [] as PreparedLine[], issue: "Chargez un fichier CSV." };
    const indexes = {
      date: columnIndex(preview.headers, mapping.date),
      amount: columnIndex(preview.headers, mapping.amount),
      description: columnIndex(preview.headers, mapping.description),
      reference: columnIndex(preview.headers, mapping.reference),
    };
    if (indexes.date < 0 || indexes.amount < 0) return { lines: [] as PreparedLine[], issue: "Associez au minimum les colonnes Date et Montant." };
    const lines: PreparedLine[] = [];
    for (let i = 0; i < preview.rows.length; i++) {
      const row = preview.rows[i];
      const date = parseDate(row[indexes.date] ?? "");
      const amount = parseMinor(row[indexes.amount] ?? "", digits, decimalSeparator);
      if (!date || !amount) return { lines: [], issue: `Ligne CSV ${i + 2} : date ou montant invalide. Vérifiez le format et le séparateur décimal.` };
      if (periodStart && date < periodStart || periodEnd && date > periodEnd) return { lines: [], issue: `Ligne CSV ${i + 2} : date hors de la période sélectionnée.` };
      lines.push({
        date,
        amount_minor: amount,
        description: indexes.description < 0 ? "" : (row[indexes.description] ?? "").slice(0, 2000),
        reference: indexes.reference < 0 || !(row[indexes.reference] ?? "").trim() ? null : (row[indexes.reference] ?? "").slice(0, 500),
      });
    }
    return { lines, issue: "" };
  }, [preview, mapping, digits, decimalSeparator, periodStart, periodEnd]);

  async function loadFile(file?: File, selectedDelimiter: "auto" | CsvDelimiter = delimiter) {
    setError(""); setNotice(""); setPreview(null); setChecksum(""); setSessionId(""); setImported(false);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv") || file.size > 2 * 1024 * 1024) {
      setError("Choisissez un fichier CSV de 2 Mo maximum."); return;
    }
    setBusy(true);
    try {
      const raw = await file.arrayBuffer();
      const parsed = parseBankStatementCsv(new TextDecoder("utf-8", { fatal: true }).decode(raw), selectedDelimiter === "auto" ? undefined : selectedDelimiter);
      const digest = await crypto.subtle.digest("SHA-256", raw);
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      setPreview(parsed); setFileName(file.name); setChecksum(hash);
      const find = (patterns: RegExp[]) => parsed.headers.find(header => patterns.some(pattern => pattern.test(header.normalize("NFKC").toLowerCase())));
      setMapping({
        date: find([/date/, /jour/]) ?? "",
        amount: find([/montant/, /amount/, /débit.?crédit/, /debit.?credit/, /valeur/]) ?? "",
        description: find([/libellé/, /libelle/, /description/, /motif/, /détail/, /detail/]) ?? "",
        reference: find([/référence/, /reference/, /ref\b/]) ?? "",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de lire le fichier CSV.");
    } finally { setBusy(false); }
  }

  function moneyToMinor(value: string): number | null {
    return parseMinor(value, digits, decimalSeparator, true);
  }

  async function beginImport() {
    setError(""); setNotice("");
    if (!account || !preview || !checksum || mappedLines.issue || !mappedLines.lines.length) {
      setError(mappedLines.issue || "Vérifiez le compte et le relevé."); return;
    }
    const openMinor = moneyToMinor(opening);
    const closeMinor = moneyToMinor(closing);
    if (openMinor === null || closeMinor === null || openMinor < 0 || closeMinor < 0) {
      setError("Les soldes d’ouverture et de clôture doivent être des montants positifs ou nuls, au format choisi."); return;
    }
    if (!periodStart || !periodEnd || periodStart > periodEnd || periodStart < account.opening_balance_date || periodEnd > today) {
      setError("Période invalide : elle doit être cohérente avec les dates du compte et ne pas dépasser aujourd’hui."); return;
    }
    if (mappedLines.lines.some(line => line.date < periodStart || line.date > periodEnd)) {
      setError("Certaines opérations sont hors de la période."); return;
    }
    setBusy(true);
    try {
      let activeSessionId = sessionId;
      if (!activeSessionId) {
        const createData = new FormData();
        createData.set("organizationId", organizationId); createData.set("accountId", account.id);
        createData.set("periodStart", periodStart); createData.set("periodEnd", periodEnd);
        createData.set("openingBalanceMinor", String(openMinor)); createData.set("closingBalanceMinor", String(closeMinor));
        createData.set("fileName", fileName); createData.set("checksumSha256", checksum);
        const created = await createBankReconciliationSessionAction({}, createData);
        if (!created.sessionId) { setError(created.error ?? "Impossible de créer le dossier."); return; }
        activeSessionId = created.sessionId;
        setSessionId(activeSessionId);
      }
      const importData = new FormData();
      importData.set("organizationId", organizationId); importData.set("sessionId", activeSessionId);
      importData.set("lines", JSON.stringify(mappedLines.lines));
      const result = await importBankStatementLinesAction({}, importData);
      if (result.error) { setError(`Dossier créé (${activeSessionId}), mais import non terminé : ${result.error} Vous pouvez conserver ce dossier pour diagnostic.`); return; }
      setImported(true);
      setNotice(result.success ?? "Lignes importées.");
    } catch {
      setError("Une erreur réseau ou serveur a interrompu l’opération. Vérifiez l’état du dossier avant toute nouvelle tentative.");
    } finally { setBusy(false); }
  }

  function selectField(key: keyof ColumnMap, label: string, required = false) {
    return <label>{label}{required ? " *" : " (facultatif)"}<select value={mapping[key]} onChange={event => setMapping(current => ({ ...current, [key]: event.target.value }))}>
      <option value="">— Ne pas utiliser —</option>{preview?.headers.map(header => <option key={header} value={header}>{header}</option>)}
    </select></label>;
  }

  return <section className="cash-statement-preview" aria-labelledby="bank-reconciliation-import-title">
    <div className="cash-statement-preview-heading"><div><p className="eyebrow">RAPPROCHEMENT BANCAIRE</p><h3 id="bank-reconciliation-import-title">Importer un relevé bancaire</h3><p>Le fichier est analysé dans le navigateur. Seules les lignes validées sont transmises à votre espace sécurisé.</p></div><span className="cash-statement-local-badge">CSV · SHA-256</span></div>
    <div className="cash-statement-controls">
      <label>Compte bancaire<select value={accountId} onChange={event => setAccountId(event.target.value)}><option value="">Choisir un compte</option>{accounts.filter(item => item.status === "active").map(item => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}</select></label>
      <label>Fichier CSV<input ref={fileRef} type="file" accept=".csv,text/csv" onChange={event => void loadFile(event.target.files?.[0])}/></label>
      <label>Séparateur<select value={delimiter} onChange={event => { const next = event.target.value as "auto" | CsvDelimiter; setDelimiter(next); if (fileRef.current?.files?.[0]) void loadFile(fileRef.current.files[0], next); }}><option value="auto">Automatique</option><option value=";">Point-virgule</option><option value=",">Virgule</option><option value="\t">Tabulation</option></select></label>
    </div>
    {preview && <><div className="cash-statement-controls">
      <label>Début de période<input type="date" value={periodStart} min={account?.opening_balance_date} max={today} onChange={event => setPeriodStart(event.target.value)}/></label>
      <label>Fin de période<input type="date" value={periodEnd} min={periodStart || account?.opening_balance_date} max={today} onChange={event => setPeriodEnd(event.target.value)}/></label>
      <label>Solde d’ouverture ({account?.currency ?? "—"})<input inputMode="decimal" value={opening} onChange={event => setOpening(event.target.value)} placeholder="Ex. 125000"/></label>
      <label>Solde de clôture ({account?.currency ?? "—"})<input inputMode="decimal" value={closing} onChange={event => setClosing(event.target.value)} placeholder="Ex. 148500"/></label>
      <label>Séparateur décimal<select value={decimalSeparator} onChange={event => setDecimalSeparator(event.target.value as "." | ",")}><option value=",">Virgule (1 234,56)</option><option value=".">Point (1,234.56)</option></select></label>
    </div>
    <div className="cash-form-grid">
      {selectField("date", "Colonne date", true)}
      {selectField("amount", "Colonne montant signé", true)}
      {selectField("description", "Colonne libellé")}
      {selectField("reference", "Colonne référence")}
    </div>
    <p className="cash-statement-note">Le montant doit être signé : positif pour une entrée, négatif pour une sortie. Aucun rapprochement automatique n’est effectué à cette étape.</p>
    <div className="cash-statement-result-meta"><strong>{fileName}</strong><span>{preview.rows.length.toLocaleString("fr-FR")} ligne(s) · {preview.headers.length} colonne(s) · empreinte {checksum.slice(0, 16)}…</span></div>
    <div className="cash-statement-table-wrap" role="region" aria-label="Aperçu du relevé" tabIndex={0}><table className="cash-statement-table"><thead><tr>{preview.headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{preview.rows.slice(0, 6).map((row, index) => <tr key={index}>{row.map((cell, col) => <td key={col}>{cell || "—"}</td>)}</tr>)}</tbody></table></div>
    <p className="cash-statement-note">{mappedLines.issue ? mappedLines.issue : `${mappedLines.lines.length} ligne(s) valides. Solde théorique après opérations : ${formatMinorAmount(BigInt(moneyToMinor(opening) ?? 0) + mappedLines.lines.reduce((sum, line) => sum + BigInt(line.amount_minor), 0n), account?.currency ?? "XOF")}.`}</p>
    </>}
    {busy && <p className="cash-statement-status" role="status">Traitement en cours…</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {sessionId && <p className="cash-statement-note">Référence du dossier : <code>{sessionId}</code></p>}
    <button className="cash-submit" type="button" onClick={() => void beginImport()} disabled={busy || imported || !preview || !account || Boolean(mappedLines.issue)}>{busy ? "Importation…" : imported ? "Relevé importé" : "Créer le dossier et importer les lignes"}</button>
    <p className="cash-statement-note">L’import conserve les lignes du relevé comme pièces de rapprochement. Il ne crée aucun encaissement, remboursement, transfert ou paiement de dépense.</p>
  </section>;
}
