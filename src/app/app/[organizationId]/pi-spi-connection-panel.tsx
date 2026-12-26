"use client";

import { useEffect, useState, type FormEvent } from "react";
import styles from "./pi-spi-connection-panel.module.css";

type ConnectionState = {
  connected: boolean;
  connection?: { environment: string; status: string; last_verified_at: string } | null;
};
type Account = { number: string; type: string; status: string; balance?: string | null };
type Alias = { key: string; type: string; account: string; createdAt?: string };
type AliasIdentity = { key: string; clientName: string; country: string; city?: string; category: string };
type Payment = { transactionId: string; status: string; amountXof: string; sentAt?: string; reason?: string };
function formatXof(value: string): string {
  try {
    return new Intl.NumberFormat("fr-FR").format(BigInt(value));
  } catch {
    return value;
  }
}

type PaymentRequest = {
  transactionId: string; status: string; payerAlias?: string; payeeAlias?: string; amountXof?: string;
  payerName?: string; payerCountry?: string; dueDate?: string; createdAt?: string; reason?: string;
  documentNumber?: string; endToEndId?: string;
};

function paymentRequestStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    INITIE: "À confirmer par l'organisation",
    ENVOYE: "Envoyée · en attente du payeur",
    IRREVOCABLE: "Payée · paiement irrévocable",
    REJETE: "Rejetée par le payeur ou le participant",
    ANNULE: "Annulée",
    EXPIREE: "Expirée",
  };
  return labels[status] ?? status;
}

export function PispiConnectionPanel({ organizationId }: { organizationId: string }) {
  const endpoint = `/api/organizations/${organizationId}/bank-connections/pi-spi`;
  const [state, setState] = useState<ConnectionState | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [payeeAlias, setPayeeAlias] = useState("");
  const [payerAlias, setPayerAlias] = useState("");
  const [payerIdentity, setPayerIdentity] = useState<AliasIdentity | null>(null);
  const [aliasType, setAliasType] = useState<"SHID" | "MCOD">("SHID");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [paymentDateFilter, setPaymentDateFilter] = useState("");
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [reason, setReason] = useState("");
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [loadingBalanceFor, setLoadingBalanceFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyAlias, setBusyAlias] = useState(false);
  const [busyLookup, setBusyLookup] = useState(false);
  const [busyRequest, setBusyRequest] = useState(false);
  const [verifyingPaymentFor, setVerifyingPaymentFor] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [certificatePem, setCertificatePem] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [lastReceipt, setLastReceipt] = useState<{ id: string; number: string } | null>(null);

  async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(endpoint + path, { ...init, cache: "no-store" });
    const payload = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(payload?.error || "La requête PI-SPI a échoué.");
    return payload as T;
  }

  async function loadBalance(accountNumber: string) {
    setLoadingBalanceFor(accountNumber);
    setError("");
    try {
      const payload = await api<{ account: Account }>(`/accounts/${encodeURIComponent(accountNumber)}`);
      setAccounts(current => current.map(account => account.number === accountNumber
        ? { ...account, balance: payload.account.balance ?? undefined }
        : account));
      setMessage(payload.account.balance == null
        ? "Le participant n'a pas communiqué de solde pour ce compte."
        : `Solde PI-SPI actualisé : ${formatXof(payload.account.balance)} XOF.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Lecture du solde PI-SPI impossible.");
    } finally {
      setLoadingBalanceFor(null);
    }
  }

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
          const [accountResponse, requestResponse] = await Promise.all([
            fetch(endpoint + "/accounts", { cache: "no-store" }),
            fetch(endpoint + "/payment-requests?page=1&size=20", { cache: "no-store" }),
          ]);
          const accountPayload = await accountResponse.json();
          const requestPayload = await requestResponse.json();
          if (!accountResponse.ok) throw new Error(accountPayload.error || "Impossible de recharger les comptes.");
          if (active) {
            const nextAccounts = Array.isArray(accountPayload.accounts) ? accountPayload.accounts : [];
            setAccounts(nextAccounts);
            setSelectedAccount(current => current || nextAccounts.find((account: Account) => account.status === "OUVERT")?.number || "");
            if (requestResponse.ok) setPaymentRequests(Array.isArray(requestPayload.requests) ? requestPayload.requests : []);
          }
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
    setAliases([]);
    setPaymentRequests([]);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId, clientSecret, apiKey, certificatePem, privateKeyPem }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "La connexion PI-SPI a échoué.");
      const nextAccounts = Array.isArray(payload.accounts) ? payload.accounts : [];
      setState({ connected: true, connection: { environment: payload.environment, status: "connected", last_verified_at: new Date().toISOString() } });
      setAccounts(nextAccounts);
      setSelectedAccount(nextAccounts.find((account: Account) => account.status === "OUVERT")?.number || "");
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

  async function loadAliases(accountNumber = selectedAccount) {
    if (!accountNumber) return;
    setBusyAlias(true);
    setError("");
    try {
      const payload = await api<{ aliases: Alias[] }>(`/accounts/${encodeURIComponent(accountNumber)}/aliases`);
      setAliases(payload.aliases);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossible de charger les alias.");
    } finally {
      setBusyAlias(false);
    }
  }

  async function createAlias() {
    if (!selectedAccount) return;
    setBusyAlias(true);
    setError("");
    setMessage("");
    try {
      const payload = await api<{ alias: Alias }>(`/accounts/${encodeURIComponent(selectedAccount)}/aliases`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: aliasType }),
      });
      setAliases(current => [payload.alias, ...current.filter(item => item.key !== payload.alias.key)]);
      setPayeeAlias(payload.alias.key);
      setMessage(`Alias ${payload.alias.type} créé et associé au compte sélectionné.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Création de l'alias impossible.");
    } finally {
      setBusyAlias(false);
    }
  }

  async function deleteAlias(alias: Alias) {
    if (!window.confirm("La suppression d'un alias PI-SPI est définitive. Continuer ?")) return;
    setBusyAlias(true);
    setError("");
    try {
      await api(`/accounts/${encodeURIComponent(alias.account)}/aliases/${encodeURIComponent(alias.key)}`, { method: "DELETE" });
      setAliases(current => current.filter(item => item.key !== alias.key));
      if (payeeAlias === alias.key) setPayeeAlias("");
      setMessage("Alias supprimé du compte PI-SPI.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Suppression de l'alias impossible.");
    } finally {
      setBusyAlias(false);
    }
  }

  async function lookupPayer() {
    setBusyLookup(true);
    setError("");
    setPayerIdentity(null);
    try {
      const payload = await api<{ identity: AliasIdentity }>("/aliases/lookup", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ aliasKey: payerAlias.trim() }),
      });
      setPayerIdentity(payload.identity);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Recherche de l'alias impossible.");
    } finally {
      setBusyLookup(false);
    }
  }

  async function createPaymentRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!payerIdentity || payerIdentity.key !== payerAlias.trim() || !payeeAlias) {
      setError("Vérifiez d'abord l'identité de l'alias payeur et sélectionnez votre alias bénéficiaire.");
      return;
    }
    setBusyRequest(true);
    setError("");
    setMessage("");
    try {
      const payload = await api<{ request: PaymentRequest; warning: string }>("/payment-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          payerAlias: payerAlias.trim(), payeeAlias, amountXof: Number(amount),
          dueDate, reason, documentNumber,
        }),
      });
      setPaymentRequests(current => [payload.request, ...current.filter(item => item.transactionId !== payload.request.transactionId)]);
      setMessage(payload.warning);
      setPayerIdentity(null);
      setPayerAlias("");
      setAmount("");
      setDueDate("");
      setDocumentNumber("");
      setReason("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Création de la demande de paiement impossible.");
    } finally {
      setBusyRequest(false);
    }
  }

  async function decidePaymentRequest(transactionId: string, decision: boolean) {
    const action = decision ? "Envoyer cette demande au payeur" : "Annuler définitivement cette demande";
    if (!window.confirm(action + " ? Cette décision ne pourra plus être inversée.")) return;
    setBusyRequest(true);
    setError("");
    try {
      const payload = await api<{ request: PaymentRequest }>(`/payment-requests/${encodeURIComponent(transactionId)}/confirmations`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }),
      });
      setPaymentRequests(current => current.map(item => item.transactionId === transactionId ? { ...item, ...payload.request } : item));
      setMessage(decision ? "Demande transmise au payeur." : "Demande annulée avant son envoi.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La décision PI-SPI a échoué.");
    } finally {
      setBusyRequest(false);
    }
  }

  async function verifyPaymentRequest(transactionId: string) {
    setVerifyingPaymentFor(transactionId);
    setError("");
    setMessage("");
    setLastReceipt(null);
    try {
      const payload = await api<{ transactionId: string; endToEndId?: string; status: string; verifiedAt?: string; receiptId?: string | null; receiptNumber?: string | null }>(
        `/payment-requests/${encodeURIComponent(transactionId)}/verify`,
        { method: "POST" },
      );
      setPaymentRequests(current => current.map(item => item.transactionId === transactionId
        ? { ...item, status: payload.status, endToEndId: payload.endToEndId }
        : item));
      if (payload.receiptId && payload.receiptNumber) setLastReceipt({ id: payload.receiptId, number: payload.receiptNumber });
      setMessage(payload.status === "IRREVOCABLE"
        ? "Paiement irrévocable confirmé et rapproché de la facture. Le reçu de paiement a été généré automatiquement."
        : payload.status === "REJETE"
          ? "PI-SPI confirme le rejet du paiement. La facture n'est pas réglée."
          : `Statut PI-SPI vérifié : ${paymentRequestStatusLabel(payload.status)}. Aucun règlement n'est confirmé pour le moment.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Vérification du paiement impossible.");
    } finally {
      setVerifyingPaymentFor(null);
    }
  }

  async function loadPaymentRequests() {
    setLoadingPayments(true);
    setError("");
    try {
      const payload = await api<{ requests: PaymentRequest[] }>("/payment-requests?page=1&size=20");
      setPaymentRequests(payload.requests);
      setMessage("Demandes de paiement actualisées depuis PI-SPI.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossible d'actualiser les demandes de paiement.");
    } finally {
      setLoadingPayments(false);
    }
  }

  async function loadPayments() {
    setLoadingPayments(true);
    setError("");
    try {
      const query = new URLSearchParams({ page: "1", size: "20" });
      if (paymentStatusFilter) query.set("status", paymentStatusFilter);
      if (paymentDateFilter) query.set("sentDate", paymentDateFilter);
      const payload = await api<{ payments: Payment[] }>(`/payments?${query.toString()}`);
      setPayments(payload.payments);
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
      await api("", { method: "DELETE" });
      setState({ connected: false, connection: null });
      setAccounts([]);
      setAliases([]);
      setPayments([]);
      setPaymentRequests([]);
      setSelectedAccount("");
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
          <p className={styles.notice}>Au Burkina Faso : ECOBANK, ORABANK, FCPB, KERRY PAYMENTS et BAOBAB sont homologués. Demandez vos identifiants directement à votre établissement.</p>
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
              {loadingPayments ? "Chargement…" : "Paiements sortants"}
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
              <span>{account.number}<small>{account.type} · {account.status}{account.balance != null ? ` · Solde : ${formatXof(account.balance)} XOF` : ""}</small></span>
              <div className={styles.actions}>
                <button type="button" className={styles.linkButton} onClick={() => void loadBalance(account.number)} disabled={loadingBalanceFor === account.number}>
                  {loadingBalanceFor === account.number ? "Lecture…" : account.balance === undefined ? "Voir le solde" : "Actualiser le solde"}
                </button>
                <button type="button" className={styles.linkButton} onClick={() => { setSelectedAccount(account.number); void loadAliases(account.number); }} disabled={busyAlias || account.status !== "OUVERT"}>
                  Gérer les alias
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {state?.connected ? (
        <div className={styles.moduleBlock}>
          <div className={styles.moduleHeading}>
            <div><strong>Alias de paiement</strong><p>Créez un SHID pour recevoir des paiements ou gérez les alias du compte.</p></div>
            <span>{selectedAccount || "Aucun compte sélectionné"}</span>
          </div>
          <div className={styles.actions}>
            <select className={styles.select} value={selectedAccount} onChange={event => { setSelectedAccount(event.target.value); void loadAliases(event.target.value); }}>
              <option value="">Choisir un compte</option>
              {accounts.filter(account => account.status === "OUVERT").map(account => <option key={account.number} value={account.number}>{account.number}</option>)}
            </select>
            <select className={styles.select} value={aliasType} onChange={event => setAliasType(event.target.value as "SHID" | "MCOD")}>
              <option value="SHID">SHID (recommandé)</option>
              <option value="MCOD">MCOD (personnes morales uniquement)</option>
            </select>
            <button type="button" className={styles.primaryButton} onClick={createAlias} disabled={!selectedAccount || busyAlias || !accounts.some(account => account.number === selectedAccount && account.status === "OUVERT")}>
              {busyAlias ? "Traitement…" : "Créer un alias"}
            </button>
            <button type="button" className={styles.secondaryButton} onClick={() => loadAliases()} disabled={!selectedAccount || busyAlias}>
              Actualiser
            </button>
          </div>
          {aliases.length ? aliases.map(alias => (
            <div className={styles.account} key={alias.key}>
              <span>{alias.key}<small>{alias.type} · {alias.account}</small></span>
              {alias.type === "SHID" ? <button type="button" className={styles.linkButton} onClick={() => setPayeeAlias(alias.key)}>Utiliser pour une facture</button> : <small>MCOD · hors RTP facture</small>}
              <button type="button" className={styles.dangerButton} onClick={() => deleteAlias(alias)} disabled={busyAlias}>Supprimer</button>
            </div>
          )) : <p className={styles.notice}>Aucun alias chargé. Sélectionnez un compte puis cliquez sur « Actualiser ».</p>}
        </div>
      ) : null}

      {state?.connected ? (
        <div className={styles.moduleBlock}>
          <div className={styles.moduleHeading}>
            <div><strong>Demande de paiement de facture</strong><p>Le client est identifié avant l'envoi. PACTORA impose une validation en deux étapes : aucune demande n'est envoyée sans confirmation explicite.</p></div>
          </div>
          <form className={styles.form} onSubmit={createPaymentRequest}>
            <div className={styles.fields}>
              <label className={styles.field}>Alias du payeur
                <input value={payerAlias} onChange={event => { setPayerAlias(event.target.value); setPayerIdentity(null); }} placeholder="UUID SHID du client" required />
              </label>
              <div className={styles.field}>
                <span>Vérification du payeur</span>
                <button type="button" className={styles.secondaryButton} onClick={lookupPayer} disabled={!payerAlias.trim() || busyLookup}>
                  {busyLookup ? "Recherche…" : "Vérifier l'alias"}
                </button>
              </div>
              <label className={styles.field}>Votre alias bénéficiaire
                <select value={payeeAlias} onChange={event => setPayeeAlias(event.target.value)} required>
                  <option value="">Choisir un alias de réception</option>
                  {aliases.filter(alias => alias.type === "SHID").map(alias => <option key={alias.key} value={alias.key}>{alias.type} · {alias.key}</option>)}
                </select>
                <small>Les demandes de paiement de facture utilisent votre alias SHID. Le code marchand MCOD reste disponible pour les parcours compatibles.</small>
              </label>
              <label className={styles.field}>Montant (XOF)
                <input type="number" min="1" step="1" value={amount} onChange={event => setAmount(event.target.value)} required />
              </label>
              <label className={styles.field}>Date limite de paiement
                <input type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} required />
              </label>
              <label className={styles.field}>Numéro de facture
                <input value={documentNumber} onChange={event => setDocumentNumber(event.target.value)} maxLength={100} required />
              </label>
              <label className={styles.field}>Motif
                <input value={reason} onChange={event => setReason(event.target.value)} maxLength={250} required />
              </label>
            </div>
            {payerIdentity ? (
              <div className={styles.identityCard}>
                <strong>Identité trouvée — vérifiez avant de créer la demande</strong>
                <span>{payerIdentity.clientName} · {payerIdentity.country}{payerIdentity.city ? " · " + payerIdentity.city : ""}</span>
                <small>Catégorie : {payerIdentity.category}</small>
              </div>
            ) : null}
            <button type="submit" className={styles.primaryButton} disabled={busyRequest || !payerIdentity || !payeeAlias}>
              {busyRequest ? "Création…" : "Créer une demande à confirmer"}
            </button>
          </form>
        </div>
      ) : null}

      {state?.connected ? (
        <div className={styles.moduleBlock}>
          <div className={styles.moduleHeading}>
            <div><strong>Demandes de paiement PI-SPI</strong><p>Suivez la réponse du payeur. Seul le statut irrévocable confirme le règlement ; le rapprochement de la facture reste une étape distincte.</p></div>
            <button type="button" className={styles.secondaryButton} onClick={loadPaymentRequests} disabled={loadingPayments || busyRequest}>
              {loadingPayments ? "Actualisation…" : "Actualiser les demandes"}
            </button>
          </div>
          {paymentRequests.length ? paymentRequests.map(item => (
            <div className={styles.requestCard} key={item.transactionId}>
              <div>
                <strong>{item.documentNumber ? `Facture ${item.documentNumber}` : item.transactionId}</strong>
                <span>{item.payerName || item.payerAlias || "Payeur"} · {item.payerCountry || "Pays non communiqué"}</span>
                <small>{item.reason || "Demande de paiement"} · Échéance : {item.dueDate || "non communiquée"}</small>
                {item.endToEndId ? <small>EndToEndId : {item.endToEndId}</small> : null}
              </div>
              <div className={styles.requestStatus}>
                <strong>{item.amountXof ? formatXof(item.amountXof) + " XOF" : ""}</strong>
                <span>{paymentRequestStatusLabel(item.status)}</span>
              </div>
              {item.status === "INITIE" ? (
                <div className={styles.actions}>
                  <button type="button" className={styles.primaryButton} onClick={() => decidePaymentRequest(item.transactionId, true)} disabled={busyRequest}>Confirmer l'envoi</button>
                  <button type="button" className={styles.dangerButton} onClick={() => decidePaymentRequest(item.transactionId, false)} disabled={busyRequest}>Annuler</button>
                </div>
              ) : null}
              {item.transactionId.startsWith("PACTORA-") && ["ENVOYE", "IRREVOCABLE"].includes(item.status) ? (
                <div className={styles.actions}>
                  <button type="button" className={styles.secondaryButton}
                    onClick={() => verifyPaymentRequest(item.transactionId)}
                    disabled={verifyingPaymentFor !== null || busyRequest}>
                    {verifyingPaymentFor === item.transactionId ? "Vérification PI-SPI…" : item.status === "IRREVOCABLE" ? "Rapprocher le paiement confirmé" : "Vérifier le paiement reçu"}
                  </button>
                  <small>Contrôle du statut final auprès de PI-SPI. Un statut en attente ne marque pas la facture comme payée.</small>
                </div>
              ) : null}
            </div>
          )) : <p className={styles.notice}>Aucune demande de paiement récente. Utilisez « Actualiser les demandes » après avoir créé une demande ou pour vérifier la réponse d'un payeur.</p>}
        </div>
      ) : null}

      {state?.connected ? (
        <div className={styles.moduleBlock}>
          <div className={styles.moduleHeading}>
            <div><strong>Historique des paiements sortants</strong><p>Filtrez les paiements émis par statut ou date. Cet historique ne représente pas tous les mouvements du compte.</p></div>
          </div>
          <div className={styles.actions}>
            <label className={styles.field}>Statut
              <select className={styles.select} value={paymentStatusFilter} onChange={event => setPaymentStatusFilter(event.target.value)}>
                <option value="">Tous les statuts</option>
                <option value="INITIE">Initiés</option>
                <option value="ANNULE">Annulés</option>
                <option value="ENVOYE">Envoyés</option>
                <option value="IRREVOCABLE">Irrévocables</option>
                <option value="REJETE">Rejetés</option>
              </select>
            </label>
            <label className={styles.field}>Date d’envoi
              <input className={styles.select} type="date" value={paymentDateFilter} onChange={event => setPaymentDateFilter(event.target.value)} />
            </label>
            <button type="button" className={styles.primaryButton} onClick={loadPayments} disabled={busy || loadingPayments}>
              {loadingPayments ? "Chargement…" : "Appliquer les filtres"}
            </button>
          </div>
        </div>
      ) : null}
      {payments.length ? (
        <div className={styles.accounts}>
          <strong>Derniers paiements sortants ({payments.length})</strong>
          {payments.map(payment => (
            <div className={styles.account} key={payment.transactionId}>
              <span>{payment.transactionId}<small>{payment.reason || "Paiement PI-SPI"}{payment.sentAt ? ` · ${new Date(payment.sentAt).toLocaleString("fr-FR")}` : ""}</small></span>
              <small>{payment.status} · {formatXof(payment.amountXof)} XOF</small>
            </div>
          ))}
        </div>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {message ? <p className={styles.success} role="status">{message}</p> : null}
      {lastReceipt ? <a className={styles.secondaryButton} href={`/app/${organizationId}/receipts/${lastReceipt.id}`}>Ouvrir le reçu {lastReceipt.number}</a> : null}
    </section>
  );
}
