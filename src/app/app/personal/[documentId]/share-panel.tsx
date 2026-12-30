"use client";

import { useActionState, useState } from "react";
import {
  createPersonalDocumentShareAction,
  revokePersonalDocumentShareAction,
  type PersonalShareActionState,
} from "../share-actions";

type ShareSummary = {
  id: string;
  permission: "view" | "download";
  expires_at: string;
  access_count: number;
  max_access_count: number;
  revoked_at: string | null;
  created_at: string;
};

const initialState: PersonalShareActionState = {};
const shareEventLabels: Record<string, string> = {
  created: "Lien créé",
  viewed: "Document consulté",
  downloaded: "Document téléchargé",
  revoked: "Lien révoqué",
};

export function PersonalDocumentSharePanel({
  documentId,
  versions,
  shares,
  events,
}: {
  documentId: string;
  versions: { id: string; version_number: number; original_filename: string }[];
  shares: ShareSummary[];
  events: { id: string; share_id: string; event_type: string; occurred_at: string }[];
}) {
  const [state, action, pending] = useActionState(createPersonalDocumentShareAction, initialState);
  const [copied, setCopied] = useState(false);

  return <section className="workspace-section">
    <div className="workspace-section-heading">
      <div><p className="eyebrow">PARTAGE EXTERNE SÉCURISÉ</p><h2>Partager une version</h2></div>
      <span>Liens révocables</span>
    </div>
    <p>Créez un lien temporaire pour une personne précise. Le jeton brut n’est conservé que dans le lien remis à sa création ; Pactora ne stocke que son empreinte cryptographique.</p>
    {!versions.length ? <p>Ajoutez d’abord un fichier pour pouvoir le partager.</p> : <form action={action} className="workspace-form-grid">
      <input type="hidden" name="documentId" value={documentId}/>
      <label>Version à partager
        <select name="versionId" required defaultValue={versions[0].id}>
          {versions.map(version => <option key={version.id} value={version.id}>Version {version.version_number} · {version.original_filename}</option>)}
        </select>
      </label>
      <label>Autorisation
        <select name="permission" defaultValue="view">
          <option value="view">Consultation dans le navigateur</option>
          <option value="download">Consultation et téléchargement</option>
        </select>
      </label>
      <label>Expiration du lien
        <input name="expiresOn" type="date" required min={new Date().toISOString().slice(0,10)} max={new Date(Date.now()+29*86400000).toISOString().slice(0,10)}/>
      </label>
      <button className="primary-button" type="submit" disabled={pending}>{pending ? "Création…" : "Créer un lien sécurisé"}</button>
    </form>}
    {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
    {state.url ? <div className="workspace-empty" role="status">
      <h3>Lien créé. Copiez-le maintenant.</h3>
      <p>Pour des raisons de sécurité, le lien complet ne sera plus affiché après avoir quitté cette page.</p>
      <p><code>{state.url}</code></p>
      <button className="quiet-button" type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(new URL(state.url!, window.location.origin).toString());
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}>{copied ? "Lien copié" : "Copier le lien complet"}</button>
    </div> : null}
    <div className="file-list">
      {shares.map(share => <article className="file-card" key={share.id}>
        <div>
          <h3>{share.permission === "download" ? "Consultation + téléchargement" : "Consultation uniquement"}</h3>
          <p>Expire le {new Date(share.expires_at).toLocaleString("fr-FR")} · {share.access_count}/{share.max_access_count} accès</p>
          <p>{share.revoked_at ? "Lien révoqué" : "Lien actif"}</p>
        </div>
        {!share.revoked_at ? <form action={revokePersonalDocumentShareAction}>
          <input type="hidden" name="shareId" value={share.id}/>
          <input type="hidden" name="documentId" value={documentId}/>
          <button className="quiet-button" type="submit">Révoquer immédiatement</button>
        </form> : null}
      </article>)}
    </div>
    <div className="workspace-section-heading"><div><p className="eyebrow">TRAÇABILITÉ</p><h3>Historique des partages</h3></div></div>
    {events.length ? <div className="file-list">{events.map(event => <article className="file-card" key={event.id}><div><h3>{shareEventLabels[event.event_type] ?? "Événement de partage"}</h3><p>{new Date(event.occurred_at).toLocaleString("fr-FR")}</p></div></article>)}</div> : <p>Aucun événement de partage enregistré.</p>}
  </section>;
}
