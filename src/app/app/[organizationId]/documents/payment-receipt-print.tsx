"use client";

import { useRef } from "react";

type Props = {
  organizationName: string;
  invoiceNumber: string;
  paymentId: string;
  paymentDate: string;
  amount: string;
  method: string;
  reference: string | null;
};

export function PaymentReceiptPrint(props: Props) {
  const receiptRef = useRef<HTMLElement>(null);

  function printReceipt() {
    const receipt = receiptRef.current;
    if (!receipt) return;

    const cleanup = () => {
      document.body.classList.remove("payment-receipt-printing");
      receipt.classList.remove("is-print-target");
      window.removeEventListener("afterprint", cleanup);
    };

    document.body.classList.add("payment-receipt-printing");
    receipt.classList.add("is-print-target");
    window.addEventListener("afterprint", cleanup);
    window.print();
  }

  return (
    <section className="payment-receipt-print" ref={receiptRef} aria-label={`Justificatif du paiement ${props.paymentId.slice(0, 8)}`}>
      <button className="payment-receipt-print-action" type="button" onClick={printReceipt}>
        Imprimer le justificatif
      </button>
      <article className="payment-receipt-paper">
        <header>
          <p className="eyebrow">PACTORA · ENCAISSEMENT</p>
          <h2>{props.organizationName}</h2>
          <strong>JUSTIFICATIF DE PAIEMENT</strong>
        </header>
        <dl>
          <div><dt>Facture associée</dt><dd>{props.invoiceNumber}</dd></div>
          <div><dt>Date du paiement</dt><dd>{props.paymentDate}</dd></div>
          <div><dt>Mode de paiement</dt><dd>{props.method.replaceAll("_", " ")}</dd></div>
          {props.reference ? <div><dt>Référence</dt><dd>{props.reference}</dd></div> : null}
          <div><dt>Identifiant du paiement</dt><dd>{props.paymentId}</dd></div>
        </dl>
        <p className="payment-receipt-amount-label">MONTANT ENCAISSÉ</p>
        <p className="payment-receipt-amount">{props.amount}</p>
        <footer>
          <p>Ce justificatif atteste l’enregistrement du paiement dans PACTORA.</p>
          <p>Il complète la facture associée et ne la remplace pas.</p>
        </footer>
      </article>
    </section>
  );
}
