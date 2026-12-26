"use client";

import { useEffect, useState, type FormEvent } from "react";
import styles from "./pi-spi-connection-panel.module.css";

type ConnectionState = {
  connected: boolean;
  connection?: { environment: string; status: string; last_verified_at: string } | null;
};
type Account = { number: string; type: string; status: string };
type Payment = { transactionId: string; status: string; amountMinor: string; sentAt?: string; reason?: string };

export function PispiConnectionPanel({ organizationId }: { organizationId: string }) {
  const endpoint = `/api/organizations/${organizationId}/bank-connections/pi-spi`;
  const [state, setState] = useState<ConnectionState | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [certificatePem, setCertificatePem] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    async function loadConnection() {
      try {
        const response = await fetch(endpoint, { cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Impossible de lire la connexion.");
        if (!active) return;
        setState(payload);
        if (payload.connected) {
          const accountResponse = await fetch(endpoint + "/accounts", { cache: "no-store" });
          const accountPayload = await accountResponse.json();
          if (!accountResponse.ok) throw new Error(accountPayload.error || "Impossible de recharger les comptes.");
          if (active) setAccounts(Array.isArray(accountPayload.accounts) ? accountPayload.accounts : []);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Impossible de lire la connexion.");
      }
    }
    void loadConnection();
    return () => { active = false; };
  }, [endpoint]);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setAccounts([]);
    setPayments([]);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId, clientSecret, apiKey, certificatePem, privateKeyPem }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "La connexion PI-SPI a échoué.");
      setState({ connected: true, connection: { environment: payload.environment, status: "connected", last_verified_at: new Date().toISOString() } });
      setAccounts(Array.isArray(payload.accounts) ? payload.accounts : []);
      setClientSecret("");
      setApiKey("");
      setCertificatePem("");
      setPrivateKeyPem("");
      setMessage("Connexion vérifiée et identifiants enregistrés dans le coffre sécurisé.");
    } catch (reason) {
      setClientSecret("");
      setApiKey("");
      setCertificatePem("");
      setPrivateKeyPem("");
      setError(reason instanceof Error ? reason.message : "La connexion PI-SPI a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function loadPayments() {
    setLoadingPayments(true);
    setError("");
    try {
      const response = await fetch(endpoint + "/payments?page=1&size=20", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Impossible de charger les paiements.");
      setPayments(Array.isArray(payload.payments) ? payload.payments : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossible de charger les paiements.");
    } finally {
      setLoadingPayments(false);
    }
  }

  async function disconnect() {
    if (!window.confirm("Supprimer les identifiants PI-SPI enregistrés pour cette organisation ?")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "La déconnexion a échoué.");
      setState({ connected: false, connection: null });
      setAccounts([]);
      setPayments([]);
      setMessage("Connexion supprimée. Les identifiants chiffrés ont été effacés.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La déconnexion a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="pispi-title">
      <div className={styles.heading}>
        <div>
          <span className={styles.kicker}>04 / CONNECTIVITÉ BANCAIRE</span>
          <h2 id="pispi-title">Connexion PI-SPI</h2>
          <p>Reliez un participant homologué au bac à sable PI-SPI. Les identifiants sont vérifiés puis chiffrés côté serveur.</p>
        </div>
        <span className={state?.connected ? styles.connected : styles.disconnected}>
          {state?.connected ? "Connecté · Sandbox" : state ? "Non connecté" : "Vérification…"}
        </span>
      </div>

      {state?.connected ? (
        <div className={styles.connectedInfo}>
          <div>
            <strong>Participant PI-SPI vérifié</strong>
            <span>Environnement : {state.connection?.environment ?? "sandbox"}</span>
            {state.connection?.last_verified_at ? <span>Dernière vérification : {new Date(state.connection.last_verified_at).toLocaleString("fr-FR")}</span> : null}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.secondaryButton} onClick={loadPayments} disabled={busy || loadingPayments}>
              {loadingPayments ? "Chargement…" : "Charger les paiements"}
            </button>
            <button type="button" className={styles.secondaryButton} onClick={disconnect} disabled={busy}>
              {busy ? "Traitement…" : "Déconnecter"}
            </button>
          </div>
        </div>
      ) : (
        <form className={styles.form} onSubmit={connect}>
          <div className={styles.fields}>
            <label className={styles.field}>Client ID
              <input value={clientId} onChange={event => setClientId(event.target.value)} autoComplete="off" required maxLength={500} />
            </label>
            <label className={styles.field}>Client secret
              <input type="password" value={clientSecret} onChange={event => setClientSecret(event.target.value)} autoComplete="new-password" required maxLength={500} />
            </label>
            <label className={styles.field}>Clé API du participant
              <input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} autoComplete="new-password" required maxLength={500} />
            </label>
            <label className={styles.field}>Certificat client (PEM)
              <textarea value={certificatePem} onChange={event => setCertificatePem(event.target.value)} autoComplete="off" spellCheck={false} required rows={5} />
            </label>
            <label className={styles.field}>Clé privée (PEM)
              <textarea value={privateKeyPem} onChange={event => setPrivateKeyPem(event.target.value)} autoComplete="off" spellCheck={false} required rows={5} />
            </label>
          </div>
          <p className={styles.notice}>Utilisez uniquement les identifiants sandbox fournis par votre banque ou établissement participant. Les champs secrets sont effacés du formulaire après validation.</p>
          <button type="submit" className={styles.primaryButton} disabled={busy || !state}>
            {busy ? "Vérification sécurisée…" : "Vérifier et connecter"}
          </button>
        </form>
      )}

      {accounts.length ? (
        <div className={styles.accounts}>
          <strong>Comptes accessibles dans la sandbox ({accounts.length})</strong>
          {accounts.map(account => (
            <div className={styles.account} key={account.number}>
              <span>{account.number}</span><small>{account.type} · {account.status}</small>
            </div>
          ))}
        </div>
      ) : null}
      {payments.length ? (
        <div className={styles.accounts}>
          <strong>Derniers paiements émis ({payments.length})</strong>
          {payments.map(payment => (
            <div className={styles.account} key={payment.transactionId}>
              <span>{payment.transactionId}<small>{payment.reason || payment.sentAt || "Paiement PI-SPI"}</small></span>
              <small>{payment.status} · {payment.amountMinor} unités mineures</small>
            </div>
          ))}
        </div>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {message ? <p className={styles.success} role="status">{message}</p> : null}
    </section>
  );
}
