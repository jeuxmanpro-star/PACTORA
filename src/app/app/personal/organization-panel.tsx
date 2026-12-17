"use client";

import { useActionState, useEffect, useState } from "react";
import {
  bulkOrganizePersonalDocumentsAction,
  createPersonalFolderAction,
  createPersonalTagAction,
  managePersonalOrganizationItemAction,
  organizePersonalDocumentAction,
  type PersonalBulkOrganizationState,
} from "./actions";

type Folder = { id: string; name: string; color: string };
type Tag = { id: string; name: string; color: string };
type Document = { id: string; title: string; category: string; folder_id: string | null };

const initialBulkOrganizationState: PersonalBulkOrganizationState = {};
const colors = ["slate","red","orange","amber","green","teal","blue","indigo","violet","pink"];

export function PersonalOrganizationPanel({
  documents, folders, tags, assignments,
}: {
  documents: Document[];
  folders: Folder[];
  tags: Tag[];
  assignments: { document_id: string; tag_id: string }[];
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkState, bulkAction, isBulkPending] = useActionState(
    bulkOrganizePersonalDocumentsAction,
    initialBulkOrganizationState,
  );
  const tagsByDocument = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    const values = tagsByDocument.get(assignment.document_id) ?? new Set<string>();
    values.add(assignment.tag_id);
    tagsByDocument.set(assignment.document_id, values);
  }

  useEffect(() => {
    if (bulkState.success) setSelectedIds([]);
  }, [bulkState]);

  function toggleSelected(id: string, checked: boolean) {
    setSelectedIds((current) => {
      if (checked) return current.length >= 100 || current.includes(id) ? current : [...current, id];
      return current.filter((value) => value !== id);
    });
  }

  return <div className="personal-organization">
    <div className="personal-organization-tools">
      <section className="workspace-card">
        <p className="eyebrow">STRUCTURE</p>
        <h2>Créer un dossier</h2>
        <form action={createPersonalFolderAction} className="personal-organization-create">
          <label>Nom du dossier<input name="name" required minLength={1} maxLength={64} placeholder="Ex. Documents scolaires" /></label>
          <label>Couleur<select name="color" defaultValue="slate">
            {colors.map(color => <option key={color} value={color}>{color}</option>)}
          </select></label>
          <button className="primary-button" type="submit">Créer le dossier</button>
        </form>
        <p>{folders.length} dossier(s) personnel(s). Supprimer un dossier ne supprime jamais les documents qu&apos;il contient.</p>
        {folders.map(folder => <form action={managePersonalOrganizationItemAction} key={folder.id} className="personal-organization-manage">
          <input type="hidden" name="itemType" value="folder" />
          <input type="hidden" name="id" value={folder.id} />
          <input name="name" aria-label={`Nom du dossier ${folder.name}`} defaultValue={folder.name} maxLength={64} />
          <select name="color" aria-label={`Couleur du dossier ${folder.name}`} defaultValue={folder.color}>
            {colors.map(color => <option key={color} value={color}>{color}</option>)}
          </select>
          <button type="submit" name="intent" value="rename" className="quiet-button">Renommer</button>
          <button type="submit" name="intent" value="delete" className="personal-organization-delete"
            onClick={(event) => { if (!window.confirm("Supprimer ce dossier ? Les documents resteront dans le coffre, sans dossier.")) event.preventDefault(); }}>
            Supprimer
          </button>
        </form>)}
      </section>
      <section className="workspace-card">
        <p className="eyebrow">REPÈRES</p>
        <h2>Créer une étiquette</h2>
        <form action={createPersonalTagAction} className="personal-organization-create">
          <label>Nom de l’étiquette<input name="name" required minLength={1} maxLength={32} placeholder="Ex. À renouveler" /></label>
          <label>Couleur<select name="color" defaultValue="slate">
            {colors.map(color => <option key={color} value={color}>{color}</option>)}
          </select></label>
          <button className="primary-button" type="submit">Créer l’étiquette</button>
        </form>
        <p>{tags.length} étiquette(s). Elles peuvent être combinées sur un même document.</p>
        {tags.map(tag => <form action={managePersonalOrganizationItemAction} key={tag.id} className="personal-organization-manage">
          <input type="hidden" name="itemType" value="tag" />
          <input type="hidden" name="id" value={tag.id} />
          <input name="name" aria-label={`Nom de l’étiquette ${tag.name}`} defaultValue={tag.name} maxLength={32} />
          <select name="color" aria-label={`Couleur de l’étiquette ${tag.name}`} defaultValue={tag.color}>
            {colors.map(color => <option key={color} value={color}>{color}</option>)}
          </select>
          <button type="submit" name="intent" value="rename" className="quiet-button">Renommer</button>
          <button type="submit" name="intent" value="delete" className="personal-organization-delete"
            onClick={(event) => { if (!window.confirm("Supprimer cette étiquette ? Elle sera retirée des documents associés.")) event.preventDefault(); }}>
            Supprimer
          </button>
        </form>)}
      </section>
    </div>

    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">CLASSEMENT</p><h2>Organiser les documents</h2></div><span>{documents.length} document(s)</span></div>
      {documents.length ? <>
        <form action={bulkAction} className="personal-organization-bulk">
          {selectedIds.map(id => <input key={id} type="hidden" name="documentIds" value={id} />)}
          <div className="personal-organization-bulk-heading">
            <strong>{selectedIds.length} / 100 sélectionné(s)</strong>
            <button type="button" className="quiet-button" onClick={() => setSelectedIds([])} disabled={!selectedIds.length}>Vider la sélection</button>
          </div>
          <label>Dossier à appliquer à toute la sélection
            <select name="folderId" defaultValue="">
              <option value="">Sans dossier</option>
              {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select>
          </label>
          <fieldset><legend>Étiquettes (facultatif)</legend>
            <label className="personal-organization-tag"><input type="checkbox" name="replaceTags" value="true" /> Remplacer les étiquettes actuelles</label>
            {tags.length ? tags.map(tag => <label key={tag.id} className="personal-organization-tag">
              <input type="checkbox" name="tagIds" value={tag.id} />
              <span>{tag.name}</span>
            </label>) : <span>Aucune étiquette créée.</span>}
            <small>Sans cette option, les étiquettes déjà présentes sont conservées.</small>
          </fieldset>
          <button className="primary-button" type="submit" disabled={isBulkPending || selectedIds.length === 0}>
            {isBulkPending ? "Classement en cours…" : "Appliquer à la sélection"}
          </button>
          {bulkState.error ? <p className="auth-error" role="alert">{bulkState.error}</p> : null}
          {bulkState.success ? <p className="personal-action-success" role="status">{bulkState.success}</p> : null}
        </form>
        <div className="personal-organization-list">
          {documents.map(document => <div key={document.id} className="personal-organization-row">
            <label className="personal-organization-select">
              <input type="checkbox" checked={selectedIds.includes(document.id)}
                onChange={(event) => toggleSelected(document.id, event.target.checked)}
                disabled={!selectedIds.includes(document.id) && selectedIds.length >= 100} />
              <span>Sélectionner</span>
            </label>
            <div className="personal-organization-document"><strong>{document.title}</strong><span>{document.category}</span></div>
            <form action={organizePersonalDocumentAction} className="personal-organization-single">
              <input type="hidden" name="documentId" value={document.id} />
              <label>Dossier<select name="folderId" defaultValue={document.folder_id ?? ""}>
                <option value="">Sans dossier</option>
                {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
              </select></label>
              <fieldset><legend>Étiquettes</legend>
                {tags.length ? tags.map(tag => <label key={tag.id} className="personal-organization-tag">
                  <input type="checkbox" name="tagIds" value={tag.id} defaultChecked={tagsByDocument.get(document.id)?.has(tag.id) ?? false} />
                  <span>{tag.name}</span>
                </label>) : <span>Aucune étiquette créée.</span>}
              </fieldset>
              <button className="quiet-button" type="submit">Enregistrer le classement</button>
            </form>
          </div>)}
        </div>
      </> : <div className="workspace-empty"><h3>Aucun document à classer.</h3><p>Ajoutez d’abord des documents à votre coffre personnel.</p></div>}
    </section>
  </div>;
}
