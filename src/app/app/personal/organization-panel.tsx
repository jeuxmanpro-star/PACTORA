import {
  createPersonalFolderAction,
  createPersonalTagAction,
  organizePersonalDocumentAction,
} from "./actions";

type Folder = { id: string; name: string; color: string };
type Tag = { id: string; name: string; color: string };
type Document = { id: string; title: string; category: string; folder_id: string | null };

export function PersonalOrganizationPanel({
  documents, folders, tags, assignments,
}: {
  documents: Document[];
  folders: Folder[];
  tags: Tag[];
  assignments: { document_id: string; tag_id: string }[];
}) {
  const tagsByDocument = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    const values = tagsByDocument.get(assignment.document_id) ?? new Set<string>();
    values.add(assignment.tag_id);
    tagsByDocument.set(assignment.document_id, values);
  }

  return <div className="personal-organization">
    <div className="personal-organization-tools">
      <section className="workspace-card">
        <p className="eyebrow">STRUCTURE</p>
        <h2>Créer un dossier</h2>
        <form action={createPersonalFolderAction} className="personal-organization-create">
          <label>Nom du dossier<input name="name" required minLength={1} maxLength={64} placeholder="Ex. Documents scolaires" /></label>
          <label>Couleur<select name="color" defaultValue="slate">
            {["slate","red","orange","amber","green","teal","blue","indigo","violet","pink"].map(color => <option key={color} value={color}>{color}</option>)}
          </select></label>
          <button className="primary-button" type="submit">Créer le dossier</button>
        </form>
        <p>{folders.length} dossier(s) personnel(s). Un dossier supprimé ne supprime jamais les documents qu&apos;il contient.</p>
      </section>
      <section className="workspace-card">
        <p className="eyebrow">REPÈRES</p>
        <h2>Créer une étiquette</h2>
        <form action={createPersonalTagAction} className="personal-organization-create">
          <label>Nom de l’étiquette<input name="name" required minLength={1} maxLength={32} placeholder="Ex. À renouveler" /></label>
          <label>Couleur<select name="color" defaultValue="slate">
            {["slate","red","orange","amber","green","teal","blue","indigo","violet","pink"].map(color => <option key={color} value={color}>{color}</option>)}
          </select></label>
          <button className="primary-button" type="submit">Créer l’étiquette</button>
        </form>
        <p>{tags.length} étiquette(s). Elles peuvent être combinées sur un même document.</p>
      </section>
    </div>
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">CLASSEMENT</p><h2>Organiser les documents</h2></div><span>{documents.length} document(s)</span></div>
      {documents.length ? <div className="personal-organization-list">
        {documents.map(document => <form action={organizePersonalDocumentAction} key={document.id} className="personal-organization-row">
          <input type="hidden" name="documentId" value={document.id} />
          <div className="personal-organization-document"><strong>{document.title}</strong><span>{document.category}</span></div>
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
        </form>)}
      </div> : <div className="workspace-empty"><h3>Aucun document à classer.</h3><p>Ajoutez d’abord des documents à votre coffre personnel.</p></div>}
    </section>
  </div>;
}
