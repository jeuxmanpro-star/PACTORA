"use client";

import { useRef, useState } from "react";
import { parseBankStatementCsv, type BankStatementCsvPreview, type CsvDelimiter } from "@/lib/bank-statement-csv";

const delimiterOptions: { value: "auto" | CsvDelimiter; label: string }[] = [
  { value: "auto", label: "Détection automatique" },
  { value: ";", label: "Point-virgule (;)" },
  { value: ",", label: "Virgule (,)" },
  { value: "\t", label: "Tabulation" },
];

export function BankStatementCsvPreviewPanel() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [delimiter, setDelimiter] = useState<"auto" | CsvDelimiter>("auto");
  const [preview, setPreview] = useState<BankStatementCsvPreview | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleFile(file?: File, selectedDelimiter: "auto" | CsvDelimiter = delimiter) {
    setPreview(null);
    setError("");
    setFileName("");
    if (!file) return;
    if (!file.name.toLocaleLowerCase().endsWith(".csv")) {
      setError("Sélectionnez un fichier CSV. Les fichiers Excel et PDF ne sont pas pris en charge.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Le fichier dépasse la limite de 2 Mo.");
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = parseBankStatementCsv(text, selectedDelimiter === "auto" ? undefined : selectedDelimiter);
      setPreview(parsed);
      setFileName(file.name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de lire ce fichier CSV.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="cash-statement-preview" aria-labelledby="cash-statement-preview-title">
    <div className="cash-statement-preview-heading">
      <div>
        <p className="eyebrow">RELEVÉ BANCAIRE</p>
        <h3 id="cash-statement-preview-title">Préparer un relevé CSV</h3>
        <p>Vérifiez le contenu du relevé sur cet appareil avant toute future étape de rapprochement.</p>
      </div>
      <span className="cash-statement-local-badge">Aperçu local</span>
    </div>
    <div className="cash-statement-controls">
      <label>Format du séparateur
        <select value={delimiter} onChange={event => {
          const next = event.target.value as "auto" | CsvDelimiter;
          setDelimiter(next);
          if (inputRef.current?.files?.[0]) void handleFile(inputRef.current.files[0], next);
        }}>
          {delimiterOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label className="cash-statement-file-label">
        Fichier CSV
        <input ref={inputRef} type="file" accept=".csv,text/csv" onChange={event => void handleFile(event.target.files?.[0])}/>
      </label>
    </div>
    {busy && <p className="cash-statement-status" role="status">Lecture du fichier…</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {preview && <div className="cash-statement-result">
      <div className="cash-statement-result-meta">
        <strong>{fileName}</strong>
        <span>{preview.rows.length.toLocaleString("fr-FR")} ligne(s) · {preview.headers.length} colonne(s) · séparateur {preview.delimiter === "\t" ? "tabulation" : preview.delimiter}</span>
      </div>
      <div className="cash-statement-table-wrap" role="region" aria-label="Aperçu des premières lignes du relevé" tabIndex={0}>
        <table className="cash-statement-table">
          <thead><tr>{preview.headers.map((header, index) => <th key={index} scope="col">{header}</th>)}</tr></thead>
          <tbody>{preview.rows.slice(0, 8).map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, columnIndex) => <td key={columnIndex}>{value || "—"}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="cash-statement-note">Aperçu limité aux 8 premières lignes. Le fichier n’est pas envoyé au serveur et rien n’est enregistré dans la trésorerie.</p>
      <button className="quiet-button" type="button" onClick={() => {
        setPreview(null);
        setFileName("");
        setError("");
        if (inputRef.current) inputRef.current.value = "";
      }}>Effacer l’aperçu</button>
    </div>}
    <p className="cash-statement-disclaimer">Cette étape contrôle uniquement la structure CSV. Elle ne rapproche aucun mouvement, ne vérifie pas les soldes bancaires et ne crée aucune écriture.</p>
  </section>;
}
