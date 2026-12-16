"use client";

import { useState } from "react";

type ReceiptLine = { id: string; description: string; quantity: string; unitAmount: string; total: string };
type ReceiptPayment = { id: string; date: string; amount: string; method: string; reference: string | null };

type Props = {
  organizationName: string;
  documentNumber: string;
  issueDate: string;
  lines: ReceiptLine[];
  subtotal: string;
  tax: string;
  total: string;
  payments: ReceiptPayment[];
};

export function ReceiptPrinterSimulation(props: Props) {
  const [printed, setPrinted] = useState(false);
  const [torn, setTorn] = useState(false);

  function startPrint() {
    setTorn(false);
    setPrinted(false);
    window.requestAnimationFrame(() => setPrinted(true));
  }

  return (
    <section className="receipt-printer-section" aria-labelledby="receipt-printer-title">
      <div className="receipt-printer-heading">
        <div>
          <p className="eyebrow">APERÇU INTERACTIF</p>
          <h2 id="receipt-printer-title" className="detail-section-title">Imprimante thermique</h2>
          <p className="auth-copy">Simulation visuelle du ticket à partir de cette facture et des paiements réellement enregistrés.</p>
        </div>
        <button className="receipt-print-action" type="button" onClick={startPrint}>Lancer l’impression simulée</button>
      </div>

      <div className={printed ? "receipt-machine is-printing" : "receipt-machine"}>
        <div className="receipt-machine-top"><span /><span /><span /><b>PACTORA · THERMAL</b></div>
        <div className="receipt-machine-slot"><i /></div>
        <div className="receipt-paper-stage">
          <article className={`receipt-paper${torn ? " is-torn" : ""}`} aria-label={`Ticket de la facture ${props.documentNumber}`}>
            <header className="receipt-paper-header">
              <strong>{props.organizationName}</strong>
              <span>DOCUMENT DE FACTURATION</span>
              <b>{props.documentNumber}</b>
              <small>{props.issueDate}</small>
            </header>
            <div className="receipt-paper-rule" />
            <div className="receipt-paper-lines">
              {props.lines.map((line) => (
                <div className="receipt-paper-line" key={line.id}>
                  <strong>{line.description}</strong>
                  <span>{line.quantity} × {line.unitAmount}</span>
                  <b>{line.total}</b>
                </div>
              ))}
            </div>
            <div className="receipt-paper-rule" />
            <div className="receipt-paper-total"><span>Sous-total</span><b>{props.subtotal}</b></div>
            <div className="receipt-paper-total"><span>Taxes</span><b>{props.tax}</b></div>
            <div className="receipt-paper-grand"><span>TOTAL</span><strong>{props.total}</strong></div>
            <div className="receipt-paper-rule" />
            <strong className="receipt-paper-payment-title">PAIEMENTS ENREGISTRÉS</strong>
            {props.payments.length ? props.payments.map((payment) => (
              <div className="receipt-paper-payment" key={payment.id}>
                <span>{payment.date} · {payment.method}</span>
                <b>{payment.amount}</b>
                {payment.reference ? <small>Réf. {payment.reference}</small> : null}
              </div>
            )) : <p className="receipt-paper-empty">Aucun paiement enregistré.</p>}
            <footer>Merci · PACTORA</footer>
          </article>
        </div>
        <div className="receipt-machine-base"><span>FEED</span><i /><span>STATUS · READY</span></div>
      </div>
      <p className="sr-only" role="status">{torn ? "Ticket détaché." : printed ? "Ticket affiché dans la simulation." : ""}</p>
      {printed && !torn ? <button className="receipt-tear-action" type="button" onClick={() => setTorn(true)}>Détacher le ticket</button> : null}
      {torn ? <p className="receipt-torn-note" role="status">Ticket détaché de la simulation. Les données de la facture n’ont pas été modifiées.</p> : null}
      <p className="receipt-printer-disclaimer">Simulation d’interface uniquement : aucun ticket physique ni reçu fiscal n’est émis par cette animation.</p>
    </section>
  );
}
