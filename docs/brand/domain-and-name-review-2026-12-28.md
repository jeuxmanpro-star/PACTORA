# Revue de nom et de domaine — 28 décembre 2026

## Décision provisoire

**Ne pas acheter ni annoncer publiquement un domaine sous la marque « PACTORA » avant une recherche d'antériorité officielle.** La recherche web préliminaire révèle plusieurs usages commerciaux actifs du même nom dans des secteurs proches des logiciels de gestion, contrats, finance et opérations.

Cette note est une analyse de risque de marque et de présence en ligne, pas un avis juridique ni une preuve de disponibilité d'un nom de domaine.

## Conflits repérés pendant la recherche

- **Pactora.fr** : plateforme française d'analyse et de sécurisation de contrats par IA, destinée notamment aux entreprises, équipes juridiques, achats et RH. Le nom est strictement identique et le secteur est celui du logiciel B2B. Source : https://pactora.fr/
- **Pactora.app** : logiciel de récupération de revenus, de rapprochement de transactions, de contrats et de tarification pour équipes finance et opérations. Le nom est strictement identique et le domaine .app est déjà utilisé. Source : https://www.pactora.app/
- **Pactora.uk** : outil d'analyse de contrats par IA, sous le même nom. Source : https://www.pactora.uk/
- **Pactora.ca** : logiciel de gestion des demandes commerciales et de réponses aux prospects, sous le même nom. Source : https://pactora.ca/
- **Pactoratech.com** : marque logicielle « Pactora » orientée intelligence contractuelle et appels d'offres. Source : https://pactoratech.com/
- Des usages supplémentaires apparaissent pour des applications de suivi de promesses et d'argent. Source : https://play.google.com/store/apps/details?id=com.pactora.sooubh

Ces résultats suffisent à classer le nom comme **fortement encombré sur le web**. Ils ne prouvent pas à eux seuls l'existence, la portée ou la validité de droits de marque dans chaque territoire.

## Vérifications officielles nécessaires

Pour un lancement depuis le Burkina Faso, la recherche d'antériorité OAPI est l'étape prioritaire. L'OAPI indique que sa recherche peut porter sur les marques, noms commerciaux et dessins/modèles, à l'identique ou en similarité, en tenant compte des classes de produits et services. Cette recherche est payante.

- Procédure officielle : https://oapi.int/proteger-la-pi/recherche-danteriorite/
- Présentation officielle de la protection des marques : https://oapi.int/proteger-la-pi/marque/
- Centre national de propriété industrielle au Burkina Faso : https://oapi.int/presentation/etats-membres/burkina-faso/

Une recherche complémentaire internationale peut être menée sur TMview : https://www.tmdn.org/tmview/

## Décision recommandée

1. Mettre en pause l'achat de `pactora.com`, `pactora.app`, `pactora.fr` ou de variantes proches tant que les droits et disponibilités ne sont pas clarifiés.
2. Ne pas confondre disponibilité technique d'un domaine et droit d'utiliser une marque.
3. Si la recherche OAPI confirme un risque, choisir un nom inventé plus distinctif, puis vérifier simultanément le domaine principal, les réseaux sociaux et les marques similaires avant tout achat.
4. Une fois le nom validé et le domaine acquis par le titulaire adulte responsable, l'ajouter au projet Vercel, configurer les enregistrements DNS indiqués par Vercel, vérifier la propriété, le certificat TLS et le routage apex/www.
5. Garder le domaine `vercel.app` existant comme URL technique tant que le domaine définitif n'est pas vérifié.

## État technique constaté le 28 décembre 2026

- Le projet Vercel PACTORA possède le domaine `pactora-nine.vercel.app` vérifié.
- Le déploiement production `dpl_2H7aPMAziREYT5zLZUE2CBKSAtkb` est `READY`, mais il correspond au commit `a0a4b12ae70e8fea3595fec4cddcf9d95688041f`, et non au HEAD courant.
- Le HEAD GitHub `main` observé pendant cette revue est `b75e7f4edf7951e915127bbea69fd6fc6b34b421`; son exécution CI était encore en cours.
- Vérification Vercel du 28 décembre 2026 : `pactora.net` est techniquement disponible ; prix affiché : 13,50 USD pour un an, renouvellement : 13,50 USD. Cette disponibilité technique ne lève pas le risque de marque décrit ci-dessus et ne constitue pas une validation juridique.
- Le projet n'a pas encore de domaine personnalisé attaché.

## Règle de publication

Ne pas acheter un domaine uniquement parce qu'il est disponible. Le nom doit être distinctif, juridiquement vérifié, cohérent avec le produit et disponible sur les canaux importants. Ne pas modifier la marque dans le code tant que le choix du nouveau nom n'a pas été validé.

## Proposition de domaine `pactora.net` — vérification du 28 décembre 2026

- Le contrôle de disponibilité en lecture seule du registrar Vercel retourne `available: true` pour `pactora.net`, au prix affiché de 13,50 USD/an (renouvellement identique). Cela indique seulement que ce canal de vente proposait l'enregistrement au moment du contrôle ; cela ne réserve rien et ne vaut ni vérification RDAP indépendante ni validation de marque.
- Des données historiques indexées par CuteStat montrent que `pactora.net` a effectivement servi un site intitulé « Pactora - AI-Powered Contract Automation », avec des DNS Hostinger, des enregistrements MX et une date d'expiration affichée au 23 avril 2026. Les pages indexées ont des dates de collecte d'avril/juillet 2025 : elles prouvent un usage antérieur du nom dans un domaine logiciel très proche, mais **ne prouvent pas l'état d'enregistrement ou du DNS au 28 décembre 2026**. Vérifier l'état actuel via ICANN/RDAP et le registrar juste avant toute décision.
- L'écart entre le résultat `available: true` du canal Vercel et les traces historiques d'utilisation doit être traité comme un signal de vérification, pas comme une raison d'acheter rapidement.
- Le projet Vercel PACTORA ne possède pas actuellement `pactora.net` parmi ses domaines attachés.
- Un index historique de CuteStat, daté d'avril 2025, décrit un site `pactora.net` sous le titre « Pactora - AI-Powered Contract Automation », avec une création en avril 2025 et une expiration annoncée en avril 2026. Ces données sont historiques et ne remplacent pas un relevé RDAP actuel : https://pactora.net.cutestat.com/
- L'outil officiel ICANN Lookup utilise RDAP pour consulter les données d'enregistrement disponibles auprès des registres et registrars : https://lookup.icann.org/en/lookup?name=pactora.net
- Le nom Pactora est déjà exploité par plusieurs logiciels B2B dans des secteurs proches (contrats, finance, opérations). L'ancien usage indexé de `pactora.net` était lui-même lié à l'automatisation contractuelle.
- **Décision : ne pas acheter `pactora.net` maintenant.** Le risque n'est pas seulement le mot identique utilisé ailleurs : ce domaine précis a déjà été indexé pour un produit d'automatisation contractuelle. Avant toute dépense, exiger une vérification RDAP actuelle et une recherche d'antériorité OAPI couvrant les logiciels SaaS, la gestion commerciale/financière et les services contractuels. Si l'antériorité est confirmée, changer de nom plutôt que tenter de contourner le conflit avec une autre extension.
- Aucun achat, réservation, ajout à Vercel ou changement de marque n'a été effectué.


## Complément de recherche web — 29 décembre 2026

Une nouvelle recherche exacte du nom confirme que le conflit est plus large que les premières traces :

- **Pactora.fr** présente activement une plateforme d'analyse de contrats par IA pour entreprises, achats, RH et équipes juridiques : https://pactora.fr/
- **Pactora.app** présente un logiciel de récupération de revenus, rapprochement de transactions et analyse de contrats/prix pour les équipes finance et opérations : https://www.pactora.app/
- **Pactoratech.com** utilise le nom Pactora pour une offre d'intelligence contractuelle et d'appels d'offres avec IA, RAG et workflows agentiques : https://pactoratech.com/
- **Pactora.ca** utilise le nom pour un assistant commercial qui répond aux prospects et organise des réservations : https://pactora.ca/
- **Pactora.brainer.one** est référencé comme logiciel SaaS de réservation et de gestion de studios de bien-être : https://pactora.brainer.one
- **Pactora** est aussi le nom d'une application mobile de suivi de promesses, d'emprunts et de transactions personnelles : https://play.google.com/store/apps/details?id=com.pactora.sooubh

Les offres sont différentes, mais elles recouvrent plusieurs classes et marchés proches de PACTORA (gestion d'entreprise, finance, contrats, productivité, opérations, IA et réservation). Cela augmente le risque de confusion de marque, de référencement, de comptes sociaux et de disponibilité de nom.

**Décision actualisée : ne pas acheter pactora.net ni une autre extension proche pour le moment.** Le contrôle de disponibilité du registrar, même positif, ne confère aucun droit sur la marque. L'option la plus sûre est de choisir un nom distinctif avant la sortie commerciale, puis de faire la recherche d'antériorité OAPI et les vérifications de domaines et réseaux sociaux sous ce nom. Une recherche web seule ne remplace pas la décision officielle de l'OAPI ni un avis juridique.


## Vérification technique complémentaire — 30 décembre 2026

Contrôle de disponibilité en lecture seule effectué auprès du registrar intégré à Vercel. Résultats au moment de la consultation :

| Domaine | Résultat |
|---|---|
| `pactora.bf` | Indisponible |
| `pactora.net` | Disponible — 13,50 USD pour 1 an ; renouvellement affiché : 13,50 USD |
| `pactora.africa` | Indisponible |
| `getpactora.com` | Indisponible |
| `pactora.app` | Indisponible |
| `pactora.io` | Indisponible |

Aucun domaine n'est enregistré dans le compte Vercel de l'équipe au moment de ce contrôle.

**Conclusion opérationnelle :** `pactora.net` est le seul candidat de cette liste que le registrar Vercel propose actuellement à l'enregistrement. Ce n'est toutefois **pas une validation de nom** : l'historique d'usage de ce domaine pour un logiciel d'automatisation contractuelle et les usages commerciaux homonymes décrits plus haut maintiennent un risque élevé de confusion. La disponibilité du registrar peut aussi différer de l'état RDAP du registre.

L'OAPI précise que la recherche d'antériorité payante peut être effectuée à l'identique et en similarité, selon les classes de produits et services. Il faut donc effectuer cette recherche avant l'achat ou le lancement commercial : https://oapi.int/proteger-la-pi/recherche-danteriorite/

- Aucun achat, réservation, transfert, ajout au projet Vercel ou changement de marque n'a été effectué.
- Prix exprimé en USD, hors éventuelles taxes/frais affichés au paiement ; il peut changer.
- Résultat de disponibilité observé le 30 décembre 2026, non garanti après cette date.
