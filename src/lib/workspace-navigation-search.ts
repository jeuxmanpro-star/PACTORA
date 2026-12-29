export function normalizeWorkspaceSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr")
    .trim();
}

export function matchesWorkspaceNavigationQuery(
  label: string,
  query: string,
  aliases: readonly string[] = [],
): boolean {
  if (!query) return true;
  const normalizedQuery = normalizeWorkspaceSearchText(query);
  const searchable = [label, ...aliases].map(normalizeWorkspaceSearchText);
  const words = normalizedQuery.split(/\\s+/).filter(Boolean);
  return words.every((word) => searchable.some((value) => value.includes(word)));
}

/** Scores a command against every word typed by the user, ignoring French accents. */
export function scoreWorkspaceCommandMatch(
  label: string,
  description: string,
  keywords: readonly string[],
  query: string,
): number | null {
  const normalizedQuery = normalizeWorkspaceSearchText(query);
  if (!normalizedQuery) return 0;

  const normalizedLabel = normalizeWorkspaceSearchText(label);
  const normalizedDescription = normalizeWorkspaceSearchText(description);
  const normalizedKeywords = keywords.map(normalizeWorkspaceSearchText);
  const searchable = [normalizedLabel, normalizedDescription, ...normalizedKeywords];
  const words = normalizedQuery.split(/\s+/).filter(Boolean);

  if (!words.every((word) => searchable.some((value) => value.includes(word)))) {
    return null;
  }

  return words.reduce((score, word) => {
    if (normalizedLabel.includes(word)) return score + 5;
    if (normalizedKeywords.some((keyword) => keyword.includes(word))) return score + 2;
    return score + 1;
  }, normalizedLabel === normalizedQuery ? 10 : 0);
}


/** Search vocabulary for the workspace modules. Labels stay concise; aliases make discovery forgiving. */
export const WORKSPACE_NAVIGATION_ALIASES: Record<string, readonly string[]> = {
  overview: ["accueil", "dashboard", "tableau de bord", "home"],
  personal: ["coffre personnel", "mes documents"],
  personalFinance: ["budget personnel", "depenses personnelles"],
  analytics: ["rapports", "statistiques", "indicateurs", "reporting"],
  notifications: ["alertes", "centre de notifications", "alerte"],
  files: ["fichier", "pdf", "coffre", "archivage"],
  contacts: ["client", "fournisseur", "carnet d'adresses"],
  crm: ["prospect", "lead", "opportunite", "vente"],
  contracts: ["juridique", "engagement", "echeance"],
  procurement: ["achat", "commande", "reception fournisseur"],
  communications: ["message", "email", "courrier"],
  chat: ["messagerie", "conversation", "discussion", "canal"],
  tasks: ["todo", "a faire", "liste de taches", "suivi des actions"],
  receipts: ["recu", "quittance", "preuve de paiement"],
  expenses: ["frais", "depense", "note de frais"],
  budgets: ["enveloppe", "prevision budgetaire"],
  cash: ["banque", "caisse", "encaissement", "decaissement", "tresorerie"],
  receivables: ["impaye", "retard", "relance", "facture a encaisser"],
  accounting: ["comptabilite", "journal", "ecriture comptable", "grand livre"],
  atelier: ["creation visuelle", "design", "outils creatifs", "visuels"],
  marketplace: ["extension", "plugin", "modele", "boutique"],
  pdf: ["fusion pdf", "editeur pdf", "outils pdf"],
  slipStudio: ["bon de livraison", "bon de commande", "ticket", "recu personnalise"],
  templateStudio: ["modele de document", "modeles", "template", "mise en page pdf"],
  pdfOcr: ["reconnaissance de texte", "extraction texte", "ocr pdf"],
  sign: ["signature electronique", "signer", "paraphe"],
  imageStudio: ["photo", "retouche photo", "edition image", "recadrage"],
  imageText: ["ocr image", "extraction de texte image", "lecture image"],
  logoStudio: ["identite visuelle", "creation de logo", "logotype"],
  backgroundRemoval: ["detourage", "fond transparent", "supprimer le fond"],
  signatureStudio: ["signature manuscrite", "dessiner signature"],
  qrStudio: ["qr", "code qr"],
  barcodeStudio: ["code barre", "ean"],
  forms: ["sondage", "collecte", "questionnaire"],
  automations: ["workflow", "regle", "declencheur"],
  stamps: ["tampon", "cachet", "cachet entreprise"],
  pactFormat: ["format pact", "fichier pact", "document pact"],
  activity: ["audit", "historique", "preuve"],
  developer: ["api", "webhook", "cles api", "integration developpeur"],
  team: ["membre", "role", "permission", "utilisateur"],
  subscription: ["facturation abonnement", "offre", "plan"],
  settings: ["configuration", "preference"],
};
