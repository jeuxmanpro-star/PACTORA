"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import styles from "./signature-ceremony.module.css";

type Point = { x: number; y: number };
type Mode = "drawn" | "typed";

type SignatureActionState = { error?: string; success?: string };
type SignatureSubmitAction = (previous: SignatureActionState, formData: FormData) => Promise<SignatureActionState>;

const initialState: SignatureActionState = {};

export function SignatureCeremony({
  signerMode,
  submitAction,
  token,
  signerId,
  signerName,
  signerEmail,
  documentUrl,
  documentMimeType,
  documentFilename,
}: {
  signerMode: "external" | "internal";
  submitAction: SignatureSubmitAction;
  token?: string;
  signerId?: string;
  signerName: string;
  signerEmail: string;
  documentUrl: string;
  documentMimeType: string;
  documentFilename: string;
}) {
  const [state, action, pending] = useActionState(submitAction, initialState);
  const [mode, setMode] = useState<Mode>("drawn");
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [typedName, setTypedName] = useState(signerName);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(bounds.width * ratio));
    canvas.height = Math.round(210 * ratio);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.scale(ratio, ratio);
    context.lineWidth = 2.4;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#171717";
    for (const stroke of strokes) {
      if (stroke.length < 2) continue;
      context.beginPath();
      context.moveTo(stroke[0].x * bounds.width, stroke[0].y * 210);
      for (const point of stroke.slice(1)) context.lineTo(point.x * bounds.width, point.y * 210);
      context.stroke();
    }
  }, [strokes]);

  function getPoint(event: ReactPointerEvent<HTMLCanvasElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
      y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
    };
  }

  function startDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (strokes.length >= 12) return;
    drawing.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    setStrokes((current) => [...current, [getPoint(event)]]);
  }

  function continueDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const point = getPoint(event);
    setStrokes((current) => current.map((stroke, index) =>
      index === current.length - 1 && stroke.length < 150 ? [...stroke, point] : stroke
    ));
  }

  function stopDrawing() {
    drawing.current = false;
  }

  const validStrokes = strokes.filter((stroke) => stroke.length >= 2);
  const signaturePayload = mode === "drawn"
    ? JSON.stringify({ mode: "drawn", strokes: validStrokes })
    : JSON.stringify({ mode: "typed", text: typedName });

  if (state.success) {
    return <div className={styles.success} role="status">
      <span className={styles.successIcon}>✓</span>
      <h2>Signature enregistrée</h2>
      <p>{state.success}</p>
    </div>;
  }

  return <div className={styles.ceremony}>
    <section className={styles.documentPanel}>
      <div className={styles.panelHeading}>
        <div><span className={styles.eyebrow}>DOCUMENT À SIGNER</span><strong>{documentFilename}</strong></div>
        <a href={documentUrl} target="_blank" rel="noreferrer" referrerPolicy="no-referrer">Ouvrir ↗</a>
      </div>
      {documentMimeType === "application/pdf"
        ? <iframe className={styles.preview} src={documentUrl} title={"Aperçu de " + documentFilename} referrerPolicy="no-referrer" />
        : <p className={styles.previewFallback}>Ouvrez le fichier dans un nouvel onglet pour le consulter intégralement avant de signer.</p>}
    </section>

    <form action={action} className={styles.form}>
      {signerMode === "external" ? <input type="hidden" name="token" value={token ?? ""} /> : <input type="hidden" name="signerId" value={signerId ?? ""} />}
      <input type="hidden" name="signerName" value={signerName} />
      <input type="hidden" name="signerEmail" value={signerEmail} />
      <input type="hidden" name="signaturePayload" value={signaturePayload} />
      <div className={styles.signer}>
        <span className={styles.eyebrow}>{signerMode === "internal" ? "COMPTE PACTORA AUTHENTIFIÉ" : "IDENTITÉ DÉCLARÉE"}</span>
        <strong>{signerName}</strong>
        <span>{signerEmail}</span>
      </div>
      <div className={styles.panelHeading}>
        <div><span className={styles.eyebrow}>VOTRE SIGNATURE</span><strong>Choisissez une méthode</strong></div>
        <div className={styles.modeSwitch}>
          <button type="button" className={mode === "drawn" ? styles.modeActive : styles.modeButton} onClick={() => setMode("drawn")}>Dessiner</button>
          <button type="button" className={mode === "typed" ? styles.modeActive : styles.modeButton} onClick={() => setMode("typed")}>Saisir</button>
        </div>
      </div>
      {mode === "drawn" ? <div className={styles.padWrap}>
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          onPointerDown={startDrawing}
          onPointerMove={continueDrawing}
          onPointerUp={stopDrawing}
          onPointerCancel={stopDrawing}
          aria-label="Zone de dessin de la signature"
        />
        <div className={styles.padFooter}>
          <span>Tracez votre signature dans la zone.</span>
          <button type="button" onClick={() => setStrokes([])}>Effacer</button>
        </div>
      </div> : <label className={styles.field}>Nom à afficher dans la signature
        <input value={typedName} onChange={(event) => setTypedName(event.target.value)} maxLength={120} minLength={2} required />
      </label>}
      <label className={styles.consent}>
        <input type="checkbox" name="consentToSign" value="true" required />
        <span>J&apos;ai lu le document ci-dessus et je consens expressément à le signer électroniquement.</span>
      </label>
      {state.error && <p className={styles.error} role="alert">{state.error}</p>}
      <button className={styles.submit} type="submit" disabled={pending || (mode === "drawn" && validStrokes.length === 0) || (mode === "typed" && typedName.trim().length < 2)}>
        {pending ? "Enregistrement sécurisé…" : "Confirmer et signer"}
      </button>
      <p className={styles.helper}>Votre signature est liée à l&apos;empreinte SHA-256 de cette version du document. {signerMode === "external" ? "Le lien est à usage unique." : "Votre compte Pactora authentifie cette étape."}</p>
    </form>
  </div>;
}
