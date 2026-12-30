"use client";

import { useActionState, useRef, useState, type PointerEvent } from "react";
import {
  delegatePublicSignatureAction,
  submitPublicSignatureAction,
  type PublicSignatureDelegationState,
  type PublicSignatureState,
} from "./actions";

const initialSignatureState: PublicSignatureState = {};
const initialDelegationState: PublicSignatureDelegationState = {};

export function PublicSignatureForm({
  token,
  signerName,
  canSign,
  canDelegate,
}: {
  token: string;
  signerName: string;
  canSign: boolean;
  canDelegate: boolean;
}) {
  const [state, action, pending] = useActionState(submitPublicSignatureAction, initialSignatureState);
  const [delegation, delegateAction, delegating] = useActionState(delegatePublicSignatureAction, initialDelegationState);
  const [linkCopied, setLinkCopied] = useState(false);
  const [locationConsent, setLocationConsent] = useState(false);
  const [location, setLocation] = useState<{ latitude: number; longitude: number; accuracy: number; capturedAt: string } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const signatureCanvasRef = useRef<HTMLCanvasElement>(null);
  const [signatureImage, setSignatureImage] = useState("");
  const [signatureDrawing, setSignatureDrawing] = useState(false);

  function startSignature(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = signatureCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * (canvas.width / rect.width);
    const y = (event.clientY - rect.top) * (canvas.height / rect.height);
    canvas.setPointerCapture(event.pointerId);
    context.beginPath();
    context.arc(x, y, 3.5, 0, Math.PI * 2);
    context.fillStyle = "#172033";
    context.fill();
    context.beginPath();
    context.moveTo(x, y);
    context.lineWidth = 7;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#172033";
    setSignatureDrawing(true);
  }

  function moveSignature(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!signatureDrawing) return;
    const canvas = signatureCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * (canvas.width / rect.width);
    const y = (event.clientY - rect.top) * (canvas.height / rect.height);
    context.lineTo(x, y);
    context.stroke();
  }

  function finishSignature() {
    const canvas = signatureCanvasRef.current;
    if (canvas && signatureDrawing) setSignatureImage(canvas.toDataURL("image/png"));
    setSignatureDrawing(false);
  }

  function clearSignature() {
    const canvas = signatureCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureImage("");
    setSignatureDrawing(false);
  }
  function captureLocation() {
    if (!locationConsent || !navigator.geolocation) {
      setLocationMessage("La géolocalisation n’est pas disponible dans ce navigateur.");
      return;
    }
    setLocating(true);
    setLocationMessage("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAt: new Date(position.timestamp).toISOString(),
        });
        setLocationMessage("Capture LOCUS prête. Vous pouvez encore retirer votre consentement avant de signer.");
        setLocating(false);
      },
      () => {
        setLocation(null);
        setLocationMessage("Position non obtenue. Vous pouvez réessayer ou signer sans partager votre position.");
        setLocating(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 },
    );
  }

  async function copyDelegationLink() {
    if (!delegation.delegateLink || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${delegation.delegateLink}`);
      setLinkCopied(true);
    } catch {
      setLinkCopied(false);
    }
  }

  if (state.success) {
    return <div className="workspace-success" role="status"><h2>Signature enregistrée</h2><p>{state.success}</p></div>;
  }

  if (delegation.success && delegation.delegateLink) {
    return (
      <section className="workspace-success" role="status">
        <h2>Délégation RELAY enregistrée</h2>
        <p>{delegation.success}</p>
        <label htmlFor="relay-delegate-link">Lien privé du délégataire</label>
        <input id="relay-delegate-link" readOnly value={delegation.delegateLink} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="primary-button" onClick={copyDelegationLink}>
          {linkCopied ? "Lien copié" : "Copier le lien complet"}
        </button>
        <p className="auth-copy">Le lien initial est désormais invalide. Le délégataire doit recevoir ce nouveau lien ; l’envoi automatique par e-mail n’est pas encore activé.</p>
      </section>
    );
  }

  if (!canSign && !canDelegate) {
    return <div className="workspace-empty"><p>Cette demande n’est pas encore disponible. Si le circuit est séquentiel, attendez la validation des signataires précédents.</p></div>;
  }

  return (
    <div className="workspace-form-stack">
      {canDelegate && (
        <form action={delegateAction} className="workspace-form">
          <input type="hidden" name="token" value={token} />
          <section className="workspace-panel" aria-labelledby="relay-title">
            <h2 id="relay-title">RELAY · Déléguer cette signature</h2>
            <p className="auth-copy">Si vous êtes autorisé à déléguer, vous pouvez transférer cette demande une seule fois à une personne désignée. Votre lien sera immédiatement invalidé et un nouveau lien privé sera créé pour elle.</p>
            <label htmlFor="relay-name">Nom du délégataire</label>
            <input id="relay-name" name="delegateName" maxLength={160} required />
            <label htmlFor="relay-email">E-mail du délégataire</label>
            <input id="relay-email" name="delegateEmail" type="email" autoComplete="email" maxLength={254} required />
            <label htmlFor="relay-reason">Motif de la délégation</label>
            <textarea id="relay-reason" name="reason" rows={3} minLength={10} maxLength={500} required />
            <label className="relay-consent">
              <input type="checkbox" name="delegateConsent" required />
              Je confirme être autorisé à déléguer cette signature et consens explicitement à invalider mon lien actuel.
            </label>
            {delegation.error && <p className="auth-error" role="alert">{delegation.error}</p>}
            <button type="submit" className="primary-button" disabled={delegating}>
              {delegating ? "Enregistrement…" : "Confirmer la délégation"}
            </button>
          </section>
        </form>
      )}

      {canSign ? (
        <form action={action} className="workspace-form">
          <input type="hidden" name="token" value={token} />
          <label htmlFor="signature-name">Nom complet</label>
          <input id="signature-name" name="name" defaultValue={signerName} autoComplete="name" maxLength={160} required />
      <section className="workspace-panel" aria-labelledby="locus-title">
        <h2 id="locus-title">LOCUS · Preuve de lieu facultative</h2>
        <p className="auth-copy">Vous pouvez joindre une position fournie par votre navigateur à l’événement de signature. Rien n’est capturé sans votre accord et votre action. Cette donnée ne vérifie ni votre identité ni votre présence physique ; elle peut être imprécise ou falsifiée.</p>
        <label className="locus-consent">
          <input
            type="checkbox"
            name="locationConsent"
            checked={locationConsent}
            onChange={(event) => {
              setLocationConsent(event.target.checked);
              setLocation(null);
              setLocationMessage(event.target.checked ? "Votre accord est activé ; cliquez sur le bouton pour demander la position au navigateur." : "Consentement retiré. Aucune position ne sera jointe.");
            }}
          />
          J’accepte de partager la position de mon terminal pour cette signature (facultatif).
        </label>
        <button type="button" className="locus-capture-button" onClick={captureLocation} disabled={!locationConsent || locating}>
          {locating ? "Demande de position…" : "Capturer ma position"}
        </button>
        {location && <p className="auth-copy" role="status">Position capturée · précision annoncée ±{Math.round(location.accuracy)} m.</p>}
        {locationMessage && <p className="auth-copy" role="status">{locationMessage}</p>}
        <input type="hidden" name="locationLatitude" value={location?.latitude ?? ""} />
        <input type="hidden" name="locationLongitude" value={location?.longitude ?? ""} />
        <input type="hidden" name="locationAccuracy" value={location?.accuracy ?? ""} />
        <input type="hidden" name="locationCapturedAt" value={location?.capturedAt ?? ""} />
      </section>
          <section className="workspace-panel" aria-labelledby="signature-drawing-title">
            <h2 id="signature-drawing-title">Votre signature manuscrite</h2>
            <p className="auth-copy">Signez avec votre doigt, un stylet ou la souris. Votre tracé est transmis comme image PNG privée et son empreinte SHA-256 est conservée avec la preuve de signature.</p>
            <canvas
              ref={signatureCanvasRef}
              width={1000}
              height={300}
              aria-label="Zone de dessin de votre signature manuscrite"
              className="w-full touch-none rounded-xl border border-[var(--line)] bg-white"
              style={{ height: 150, cursor: "crosshair" }}
              onPointerDown={startSignature}
              onPointerMove={moveSignature}
              onPointerUp={finishSignature}
              onPointerCancel={finishSignature}
            />
            <input type="hidden" name="signatureImage" value={signatureImage} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="auth-copy" role="status">{signatureImage ? "Signature prête à être enregistrée." : "Zone vierge : dessinez votre signature avant de continuer."}</p>
              <button type="button" className="quiet-button" onClick={clearSignature}>Effacer et recommencer</button>
            </div>
          </section>
          <label htmlFor="signature-consent">Consentement explicite</label>
          <textarea id="signature-consent" name="consent" rows={4} minLength={20} maxLength={1000} required placeholder="Écrivez votre consentement après avoir pris connaissance du document." />
          <p className="auth-copy">La validation enregistre votre nom déclaré, votre consentement et l’heure de signature. Cette méthode ne constitue pas une vérification d’identité.</p>
          {state.error && <p className="auth-error" role="alert">{state.error}</p>}
          <button type="submit" className="primary-button" disabled={pending || !signatureImage}>{pending ? "Enregistrement…" : "Signer électroniquement"}</button>
        </form>
      ) : (
        <p className="auth-copy">L’aperçu sécurisé du document n’est pas disponible. La signature reste bloquée ; vous pouvez toutefois utiliser RELAY pour désigner un délégataire.</p>
      )}
    </div>
  );
}
