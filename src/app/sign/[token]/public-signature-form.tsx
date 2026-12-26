"use client";

import { useActionState, useState } from "react";
import { submitPublicSignatureAction, type PublicSignatureState } from "./actions";

const initialState: PublicSignatureState = {};

export function PublicSignatureForm({ token, signerName, canSign }: { token: string; signerName: string; canSign: boolean }) {
  const [state, action, pending] = useActionState(submitPublicSignatureAction, initialState);
  const [locationConsent, setLocationConsent] = useState(false);
  const [location, setLocation] = useState<{ latitude: number; longitude: number; accuracy: number; capturedAt: string } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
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
  if (state.success) return <div className="workspace-success" role="status"><h2>Signature enregistrée</h2><p>{state.success}</p></div>;
  if (!canSign) return <div className="workspace-empty"><p>Cette demande n’est pas encore disponible pour votre signature. Si le circuit est séquentiel, attendez la validation des signataires précédents.</p></div>;
  return (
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
      <label htmlFor="signature-consent">Consentement explicite</label>
      <textarea id="signature-consent" name="consent" rows={4} minLength={20} maxLength={1000} required placeholder="Écrivez votre consentement après avoir pris connaissance du document." />
      <p className="auth-copy">La validation enregistre votre nom déclaré, votre consentement et l’heure de signature. Cette méthode ne constitue pas une vérification d’identité.</p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      <button type="submit" className="primary-button" disabled={pending}>{pending ? "Enregistrement…" : "Signer électroniquement"}</button>
    </form>
  );
}
