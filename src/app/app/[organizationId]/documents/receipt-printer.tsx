"use client";

import { useEffect, useState } from "react";
import { connectThermalSerialPort, connectThermalUsbDevice, disconnectThermalPrinter, encodeThermalRaster, listAuthorizedThermalSerialPorts, listAuthorizedThermalUsbDevices, requestThermalSerialPrinter, requestThermalUsbPrinter, sendThermalBytes, wrapThermalText, type ConnectedThermalPrinter, type ThermalSerialPortLike, type ThermalUsbDevice } from "@/lib/thermal-printer";
import styles from "./receipt-printer.module.css";
import { DocumentOutputCenter } from "@/components/document-output-center";

export type ReceiptPrinterLine = { label: string; amount: string; quantity?: string };
export type ReceiptPrinterSummary = { label: string; value: string; emphasis?: boolean };

export function ReceiptPrinter({
  title,
  subtitle,
  documentNumber,
  issueDate,
  recipientName,
  recipientDetails,
  dueDate,
  items,
  subtotal,
  tax,
  total,
  summaryRows,
  footer = "Merci pour votre confiance.",
}: {
  title: string;
  subtitle: string;
  documentNumber: string;
  issueDate: string;
  recipientName?: string | null;
  recipientDetails?: string | null;
  dueDate?: string | null;
  items: ReceiptPrinterLine[];
  subtotal: string;
  tax: string;
  total: string;
  summaryRows?: ReceiptPrinterSummary[];
  footer?: string;
}) {
  const [printing, setPrinting] = useState(false);
  const [torn, setTorn] = useState(false);
  const [usbPrinter, setUsbPrinter] = useState<ConnectedThermalPrinter | null>(null);
  const [usbBusy, setUsbBusy] = useState(false);
  const [usbMessage, setUsbMessage] = useState("");
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const [serialBaudRate, setSerialBaudRate] = useState(9600);
  const [authorizedUsbDevices, setAuthorizedUsbDevices] = useState<ThermalUsbDevice[]>([]);
  const [authorizedSerialPorts, setAuthorizedSerialPorts] = useState<ThermalSerialPortLike[]>([]);
  const [showAuthorizedSerialPorts, setShowAuthorizedSerialPorts] = useState(false);
  const [showAuthorizedUsbDevices, setShowAuthorizedUsbDevices] = useState(false);

  useEffect(() => () => {
    if (usbPrinter) void disconnectThermalPrinter(usbPrinter).catch(() => undefined);
  }, [usbPrinter]);

  async function findAuthorizedUsbPrinters() {
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const devices = await listAuthorizedThermalUsbDevices();
      setAuthorizedUsbDevices(devices);
      setShowAuthorizedUsbDevices(true);
      setUsbMessage(devices.length ? `${devices.length} imprimante(s) déjà autorisée(s) détectée(s).` : "Aucune imprimante USB déjà autorisée. Connectez-en une pour l’ajouter.");
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Recherche USB impossible.");
    } finally {
      setUsbBusy(false);
    }
  }

  async function reconnectAuthorizedUsbPrinter(device: ThermalUsbDevice) {
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const connected = await connectThermalUsbDevice(device);
      setUsbPrinter(connected);
      setShowAuthorizedUsbDevices(false);
      setUsbMessage(`Reconnectée : ${connected.name}`);
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Reconnexion USB impossible.");
    } finally {
      setUsbBusy(false);
    }
  }

  async function connectUsbPrinter() {
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const connected = await requestThermalUsbPrinter();
      setUsbPrinter(connected);
      setUsbMessage(`Connectée : ${connected.name}`);
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Connexion USB impossible.");
    } finally {
      setUsbBusy(false);
    }
  }

  async function findAuthorizedSerialPrinters() {
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const ports = await listAuthorizedThermalSerialPorts();
      setAuthorizedSerialPorts(ports);
      setShowAuthorizedSerialPorts(true);
      setUsbMessage(ports.length ? `${ports.length} port(s) série déjà autorisé(s) détecté(s).` : "Aucun port série déjà autorisé. Connectez-en un pour l’ajouter.");
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Recherche série impossible.");
    } finally {
      setUsbBusy(false);
    }
  }

  async function reconnectAuthorizedSerialPrinter(port: ThermalSerialPortLike) {
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const connected = await connectThermalSerialPort(port, serialBaudRate);
      setUsbPrinter(connected);
      setShowAuthorizedSerialPorts(false);
      setUsbMessage(`Reconnectée : ${connected.name}`);
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Reconnexion série impossible.");
    } finally {
      setUsbBusy(false);
    }
  }

  async function connectSerialPrinter() {
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const connected = await requestThermalSerialPrinter(serialBaudRate);
      setUsbPrinter(connected);
      setUsbMessage(`Connectée : ${connected.name}`);
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Connexion série impossible.");
    } finally {
      setUsbBusy(false);
    }
  }

  async function printDirectUsb() {
    if (!usbPrinter) return;
    setUsbBusy(true);
    setUsbMessage("");
    try {
      const width = paperWidth === 58 ? 384 : 576;
      const padding = paperWidth === 58 ? 18 : 28;
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Le rendu graphique du reçu n’est pas disponible.");
      context.font = "22px monospace";
      const wrap = (value: string, maxWidth: number) => wrapThermalText(value, maxWidth, (text) => context.measureText(text).width);
      const contentWidth = width - padding * 2;
      const itemRows = items.map(item => {
        const label = `${item.quantity ? `${item.quantity} × ` : ""}${item.label}`;
        const amountWidth = context.measureText(item.amount).width;
        const labelWidth = Math.max(48, contentWidth - amountWidth - 18);
        return { labelLines: wrap(label, labelWidth), amount: item.amount };
      });
      const headerRows = [
        title,
        subtitle,
        ...(recipientName ? [`CLIENT : ${recipientName}`] : []),
        ...(recipientDetails ? [recipientDetails] : []),
        `DOCUMENT ${documentNumber}`,
        issueDate,
        ...(dueDate ? [`ÉCHÉANCE : ${dueDate}`] : []),
      ].flatMap(value => wrap(value, contentWidth));
      const footerRows = wrap(footer, contentWidth);
      const itemLineCount = itemRows.reduce((total, item) => total + item.labelLines.length, 0);
      const effectiveSummaryRows = summaryRows ?? [{ label: "Sous-total", value: subtotal }, { label: "Taxes", value: tax }, { label: "TOTAL", value: total, emphasis: true }];
      const summaryLineRows = effectiveSummaryRows.map((row) => ({
        ...row,
        labelLines: wrap(row.label, contentWidth * 0.52),
        valueLines: wrap(row.value, contentWidth * 0.44),
      }));
      const summaryLineCount = summaryLineRows.reduce((count, row) => count + Math.max(row.labelLines.length, row.valueLines.length), 0);
      const estimatedHeight = 110 + (headerRows.length + itemLineCount + footerRows.length + summaryLineCount + 5) * 34;
      if (estimatedHeight > 65535) {
        throw new Error("Ce reçu dépasse la hauteur maximale d’une trame thermique. Réduisez son contenu ou utilisez l’impression PDF multipage.");
      }
      const height = estimatedHeight;
      canvas.width = width;
      canvas.height = height;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#000";
      context.textBaseline = "top";
      let y = 28;
      const centered = (value: string, font = "22px monospace") => {
        context.font = font;
        for (const line of wrap(value, contentWidth)) {
          context.fillText(line, Math.max(padding, (width - context.measureText(line).width) / 2), y);
          y += 32;
        }
      };
      centered(title, "bold 30px monospace");
      centered(subtitle);
      if (recipientName) centered(`CLIENT : ${recipientName}`, "18px monospace");
      if (recipientDetails) centered(recipientDetails, "16px monospace");
      centered(`DOCUMENT ${documentNumber}`, "18px monospace");
      centered(issueDate, "18px monospace");
      if (dueDate) centered(`ÉCHÉANCE : ${dueDate}`, "16px monospace");
      y += 10;
      context.fillRect(padding, y, contentWidth, 2); y += 18;
      context.font = "20px monospace";
      for (const item of itemRows) {
        item.labelLines.forEach((line, index) => {
          context.fillText(line, padding, y);
          if (index === item.labelLines.length - 1) {
            context.textAlign = "right";
            context.fillText(item.amount, width - padding, y);
            context.textAlign = "left";
          }
          y += 30;
        });
      }
      y += 8; context.fillRect(padding, y, contentWidth, 2); y += 18;
      for (const row of summaryLineRows) {
        context.font = row.emphasis ? "bold 25px monospace" : "20px monospace";
        const lineCount = Math.max(row.labelLines.length, row.valueLines.length);
        for (let index = 0; index < lineCount; index += 1) {
          const label = row.labelLines[index];
          const value = row.valueLines[index];
          if (label) context.fillText(label, padding, y);
          if (value) {
            context.textAlign = "right";
            context.fillText(value, width - padding, y);
            context.textAlign = "left";
          }
          y += 30;
        }
        y += 6;
      }
      y += 14;
      context.font = "18px monospace";
      for (const line of footerRows) { context.fillText(line, Math.max(padding, (width - context.measureText(line).width) / 2), y); y += 28; }
      if (y + 20 > canvas.height) {
        throw new Error("Le contenu du reçu dépasse la zone préparée. Utilisez l’impression PDF pour éviter toute coupure.");
      }
      // Send bounded raster stripes: small printer buffers often cannot hold a full long receipt.
      // ESC/POS is initialized once; only the final stripe feeds and cuts the paper.
      const rasterHeight = y + 20;
      const stripeHeight = 256;
      for (let offsetY = 0; offsetY < rasterHeight; offsetY += stripeHeight) {
        const stripe = context.getImageData(0, offsetY, width, Math.min(stripeHeight, rasterHeight - offsetY));
        const isFirst = offsetY === 0;
        const isLast = offsetY + stripe.height >= rasterHeight;
        const bytes = encodeThermalRaster(
          { width, height: stripe.height, data: stripe.data },
          { initialize: isFirst, cut: isLast, feedLines: isLast ? 4 : 0 },
        );
        await sendThermalBytes(usbPrinter, bytes);
      }
      setUsbMessage(`Reçu transmis à l’imprimante via ${usbPrinter.transport === "usb" ? "USB" : "port série"}.`);
    } catch (error) {
      setUsbMessage(error instanceof Error ? error.message : "Échec de l’impression directe.");
    } finally {
      setUsbBusy(false);
    }
  }

  function printReceipt() {
    setTorn(false);
    setPrinting(true);
    window.setTimeout(() => { setPrinting(false); window.print(); }, 1450);
  }

  return (
    <section className={styles.stage} style={{ "--receipt-width": `${paperWidth}mm` } as React.CSSProperties} aria-label="Aperçu du reçu thermique">
      <div className={styles.printer}>
        <div className={styles.brand}><span className={styles.light} /> PACTORA PRINT</div>
        <div className={styles.slot}><span /></div>
        <div className={styles.controls}><span>THERMAL / {paperWidth} MM</span><span className={styles.status}>{printing ? "IMPRESSION…" : torn ? "PRÊT" : "EN ATTENTE"}</span></div>
      </div>
      {!torn && (
        <article className={`${styles.paper} ${printing ? styles.printing : ""}`}>
          <div className={styles.paperTop} />
          <header className={styles.receiptHeader}>
            <strong>{title}</strong>
            <span>{subtitle}</span>
            <span>DOCUMENT {documentNumber}</span>
            <span>{issueDate}</span>
          </header>
          {(recipientName || recipientDetails || dueDate) && (
            <div className={styles.recipient}>
              {recipientName ? <strong>CLIENT : {recipientName}</strong> : null}
              {recipientDetails ? <span>{recipientDetails}</span> : null}
              {dueDate ? <span>ÉCHÉANCE : {dueDate}</span> : null}
            </div>
          )}
          <div className={styles.rule} />
          <div className={styles.items}>
            {items.map((item, index) => (
              <div className={styles.item} key={index}>
                <span>{item.quantity ? `${item.quantity} × ` : ""}{item.label}</span>
                <strong>{item.amount}</strong>
              </div>
            ))}
          </div>
          <div className={styles.rule} />
          {(summaryRows ?? [{ label: "Sous-total", value: subtotal }, { label: "Taxes", value: tax }, { label: "TOTAL", value: total, emphasis: true }]).map((row, index) => row.emphasis
            ? <div className={styles.grandTotal} key={index}><span>{row.label}</span><strong>{row.value}</strong></div>
            : <div className={styles.totalRow} key={index}><span>{row.label}</span><span>{row.value}</span></div>)}
          <div className={styles.barcode} aria-label="Code-barres décoratif"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
          <footer>{footer}</footer>
          <div className={styles.paperBottom} />
        </article>
      )}
      {torn && <div className={styles.tornMessage}>Reçu détaché. Prêt pour la prochaine impression.</div>}
      <div className={styles.actions}>
        <button type="button" className={paperWidth === 58 ? "" : styles.secondary} onClick={() => setPaperWidth(58)} disabled={printing || usbBusy}>58 mm</button>
        <button type="button" className={paperWidth === 80 ? "" : styles.secondary} onClick={() => setPaperWidth(80)} disabled={printing || usbBusy}>80 mm</button>
        <button type="button" onClick={printReceipt} disabled={printing}>{printing ? "Impression en cours…" : "Lancer l’impression"}</button>
        <button type="button" className={styles.secondary} onClick={() => setTorn(true)} disabled={torn || printing}>Détacher le reçu</button>
        {torn && <button type="button" className={styles.secondary} onClick={() => setTorn(false)}>Réafficher le reçu</button>}
        {!usbPrinter ? (
          <>
            <button type="button" className={styles.secondary} onClick={findAuthorizedUsbPrinters} disabled={usbBusy || printing}>
              {usbBusy ? "Recherche…" : "Retrouver mes imprimantes"}
            </button>
            <button type="button" className={styles.secondary} onClick={connectUsbPrinter} disabled={usbBusy || printing}>
              {usbBusy ? "Connexion…" : "Connecter en USB"}
            </button>
            <label className={styles.hint}>
              Débit du port série
              <select value={serialBaudRate} onChange={(event) => setSerialBaudRate(Number(event.target.value))} disabled={usbBusy || printing}>
                {[9600, 19200, 38400, 57600, 115200].map((rate) => <option key={rate} value={rate}>{rate.toLocaleString("fr-FR")} bauds</option>)}
              </select>
            </label>
            <button type="button" className={styles.secondary} onClick={findAuthorizedSerialPrinters} disabled={usbBusy || printing}>
              {usbBusy ? "Recherche…" : "Retrouver mes ports série"}
            </button>
            <button type="button" className={styles.secondary} onClick={connectSerialPrinter} disabled={usbBusy || printing}>
              {usbBusy ? "Connexion…" : "Connecter en port série"}
            </button>
            {showAuthorizedSerialPorts && authorizedSerialPorts.map((port, index) => (
              <button key={index} type="button" className={styles.secondary} onClick={() => reconnectAuthorizedSerialPrinter(port)} disabled={usbBusy || printing}>
                Reconnecter · Port série {index + 1}
              </button>
            ))}
            {showAuthorizedUsbDevices && authorizedUsbDevices.map((device, index) => (
              <button key={index} type="button" className={styles.secondary} onClick={() => reconnectAuthorizedUsbPrinter(device)} disabled={usbBusy || printing}>
                Reconnecter · {[device.manufacturerName, device.productName].filter(Boolean).join(" ") || `Imprimante USB ${index + 1}`}
              </button>
            ))}
          </>
        ) : (
          <>
            <button type="button" onClick={printDirectUsb} disabled={usbBusy || printing || torn}>
              {usbBusy ? "Transmission…" : `Imprimer directement · ${usbPrinter.transport === "usb" ? "USB" : "Série"}`}
            </button>
            <button type="button" className={styles.secondary} onClick={() => setUsbPrinter(null)} disabled={usbBusy}>
              Déconnecter {usbPrinter.name}
            </button>
          </>
        )}
      </div>
      <DocumentOutputCenter
        key={paperWidth}
        title={title}
        documentNumber={documentNumber}
        formatLabel={`Ticket thermique · ${paperWidth} mm`}
        defaultOutputFormat={paperWidth === 58 ? "ticket58" : "ticket80"}
        description={`Prévisualisez votre reçu au format ${paperWidth} mm puis lancez l’impression ou enregistrez-le en PDF.`}
        preview={
          <article className={styles.paper}>
            <header className={styles.receiptHeader}><strong>{title}</strong><span>{subtitle}</span><span>DOCUMENT {documentNumber}</span><span>{issueDate}</span></header>
            {(recipientName || recipientDetails || dueDate) && (
              <div className={styles.recipient}>
                {recipientName ? <strong>CLIENT : {recipientName}</strong> : null}
                {recipientDetails ? <span>{recipientDetails}</span> : null}
                {dueDate ? <span>ÉCHÉANCE : {dueDate}</span> : null}
              </div>
            )}
            <div className={styles.rule}/>
            <div className={styles.items}>{items.map((item,index)=><div className={styles.item} key={index}><span>{item.quantity ? item.quantity + " × " : ""}{item.label}</span><strong>{item.amount}</strong></div>)}</div>
            <div className={styles.rule}/>
            {(summaryRows ?? [{ label: "Sous-total", value: subtotal }, { label: "Taxes", value: tax }, { label: "TOTAL", value: total, emphasis: true }]).map((row,index) => row.emphasis
              ? <div className={styles.grandTotal} key={index}><span>{row.label}</span><strong>{row.value}</strong></div>
              : <div className={styles.totalRow} key={index}><span>{row.label}</span><span>{row.value}</span></div>)}
            <footer>{footer}</footer>
          </article>
        }
      />
      {usbMessage && <p className={styles.hint} role="status">{usbMessage}</p>}
      <p className={styles.hint}>Sortie directe USB ou port série sur les navigateurs compatibles · impression système disponible en solution universelle.</p>
    </section>
  );
}
