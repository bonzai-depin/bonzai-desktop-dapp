# GMAO : attestation d’entretien tous les deux ans (France)

Référence d’ingénierie. Pour chaque équipement de 4 à 70 kW, l’application lit dans les
interventions préventives terminées le dernier entretien, calcule l’échéance du suivant et
prépare l’attestation à remettre au commanditaire. Le résultat est une **préparation** : une
page A4, à compléter, relire et signer par la personne qui a fait la visite. L’application
n’envoie rien et ne déclare rien.

## Ce qui a été lu, et quand

Lu le 12 décembre 2026 :

| Point | Source | Constat |
| --- | --- | --- |
| Contenu de l’attestation | Arrêté du 24 juillet 2020 relatif à l’entretien des systèmes thermodynamiques dont la puissance nominale est comprise entre 4 kW et 70 kW (NOR TRER2014735A), annexe 3, tel que reproduit par l’[Ineris (AIDA)](https://aida.ineris.fr/reglementation/arrete-240720-relatif-a-lentretien-systemes-thermodynamiques-dont-puissance-nominale) | Treize éléments « a minima », repris ci-dessous dans l’ordre du texte |
| État du texte | Même page | Indiqué « en vigueur », modifié par l’arrêté du 21 novembre 2022 (annexes 1 et 2) |
| Une attestation par système | Annexe 3 | Dans un bâtiment équipé de plusieurs systèmes, une attestation par système entretenu |
| Remise | Annexe 3 | L’original est remis au commanditaire, éventuellement sous forme dématérialisée |
| Copie | Annexe 3 | La personne ayant fait l’entretien peut en conserver une copie deux ans |
| Signature | Annexe 3 | Seule signature citée : celle de la personne ayant effectué la visite |

**Non lu dans le texte officiel** : la périodicité de deux ans, le délai de quinze jours pour
remettre l’attestation et le caractère inclusif des bornes 4 kW et 70 kW. Ils relèvent du code
de l’environnement (décret n° 2020-912 du 28 juillet 2020), que Légifrance n’a pas servi à une
lecture automatisée. L’application reprend ces trois règles telles que les citent
[TEAM_OUTCOMES.md](TEAM_OUTCOMES.md) et les fiches professionnelles ; elles sont à confirmer
sur Légifrance. La page de l’Ineris n’affiche pas de date de consolidation. Les annexes 1
(points à vérifier, mesures) et 2 (conseils) n’ont pas été reprises point par point.

Avant de s’en servir, le responsable compare donc la page au texte officiel ou au modèle de
son organisation professionnelle.

## Ce que porte la page

| Élément de l’annexe 3 | Sur la page |
| --- | --- |
| 1. Nom et adresse du commanditaire | Le client du site et son adresse ; ligne vide si le site n’a pas de client |
| 2. Adresse de l’installation et local | Le site, son adresse et sa commune ; le bâtiment et l’emplacement de l’équipement, ligne vide sinon |
| 3. Marque, modèle, énergie, numéro de série, date de mise en service, puissance | Marque, modèle, numéro de série et puissance depuis la fiche de l’équipement ; **énergie** et **date de mise en service** toujours vides : la fiche ne les contient pas |
| 4. Date du dernier entretien, si disponible | La précédente intervention préventive terminée du même équipement, sinon « Aucun au dossier » |
| 5. Nom et coordonnées de la personne ayant fait l’entretien | L’entreprise saisie par le responsable (raison sociale, adresse, SIRET) |
| 6. Date de la visite | Le jour où l’intervention a été terminée, à l’heure du site, et son numéro |
| 7. Nom et signature | Le technicien de l’intervention, et un cadre pour signer |
| 8. Points vérifiés | Cadre vide |
| 9. Instruments de mesure | Cadre vide |
| 10. Résultats des mesures | Cadre vide |
| 11. Défauts constatés | Cadre vide |
| 12. Actions menées | Cadre vide |
| 13. Conseils | Cadre vide |

Le compte rendu enregistré pour l’intervention est recopié au-dessus des cadres, pour aider à
les remplir. Un élément que le dossier ne contient pas reste une ligne ou un cadre vide : il
n’est jamais remplacé par une valeur supposée. La page indique aussi l’échéance du prochain
entretien, qui n’est pas demandée par l’annexe.

## Règles

- Compte comme entretien une intervention **préventive**, **terminée**, rattachée à un
  équipement. Une intervention ouverte, annulée, corrective ou sans équipement ne compte pas.
- Le jour retenu est celui du site (`sitesZone`) : une visite close à 23 h 30 appartient à ce
  jour-là, quelle que soit l’heure de l’ordinateur.
- Échéance du prochain entretien : 24 mois après le dernier, jour pour jour. Elle est signalée
  une fois dépassée.
- Un équipement sans entretien terminé au dossier est nommé comme tel. Il n’a ni date ni
  échéance, et aucune attestation ne peut être préparée pour lui.
- Un équipement de moins de 4 kW ou de plus de 70 kW n’est pas listé. Un équipement **sans
  puissance renseignée** est listé à part, dans un groupe fermé par défaut : l’application ne
  conclut ni qu’il relève de la règle, ni qu’il y échappe.
- La fiche d’un équipement ne dit pas s’il est thermodynamique. La liste l’écrit : au
  responsable de laisser de côté ce que la règle ne concerne pas, une chaudière par exemple.
- Chaque ligne dit si une attestation a été préparée ici pour cet entretien (date et nom), ou
  la date limite de remise (15 jours après la visite).
- Préparer une attestation exige un nom. C’est noté au journal (`gmao.attestationPrepared`,
  avec l’équipement et l’intervention). Rien d’autre n’est écrit, rien n’est mis en file
  d’envoi. Le PDF est fabriqué sur l’ordinateur du responsable, sans ressource distante.
- La page tient sur une feuille A4 dans les sept langues de l’application.
- Elle est composée dans la police de l’application (Fira Sans), que la page porte en elle : l’écran
  remet à l’impression le fichier embarqué (`src/services/company/pageTypeface.js`), et rien d’autre
  n’est accepté à sa place (ni adresse, ni autre contenu). Aucune ressource n’est demandée au
  réseau ; sans la police, la page s’imprime dans celle du système. L’impression la remet aussi d’elle-même
  (`src/main/gmao/pageFace.js`), comme à tout document imprimé par l’application.
- **Avant d’imprimer**, chaque ligne dit ce que le compte rendu classé du technicien remplit déjà :
  « 4 rubriques sur 6 renseignées par le technicien », ou « Le compte rendu de la visite ne
  renseigne aucune des 6 rubriques : elles sont à écrire à la main ». Le propriétaire sait ainsi ce
  qu’il lui reste à écrire. Seul un compte rendu classé compte ; celui qui attend sa lecture ne
  remplit rien. Le point du jour ne lit pas ce décompte (`listed` le calcule pour le bloc seul).
- **Rubriques écrites en entier** (600 caractères chacune) : la page passe sur une deuxième
  feuille. Aucune rubrique n’est coupée par le saut de page et le cadre de signature reste d’un
  seul tenant ; quand il atteint le bas d’une feuille, il passe entier sur la suivante. Un compte
  rendu libre long en plus peut demander une troisième feuille.

## Ce que dit le point du jour

Le responsable n’a pas à ouvrir les blocs pour apprendre qu’une échéance arrive : le point du
jour le dit, à partir des mêmes lectures (`src/shared/regulatedDue.js`). Chaque ligne nomme
l’équipement et son site, cite la fiche dont elle vient et ouvre le bloc sur cet équipement.

| Ligne | Section | Quand | Ce qu’elle cite |
| --- | --- | --- | --- |
| Entretien en retard | À décider | plus de 24 mois depuis le dernier entretien | dernier entretien, intervention, échéance |
| Entretien à refaire | À décider | échéance dans les 60 jours | les mêmes |
| Équipement sans entretien au dossier | À décider | de 4 à 70 kW, aucun entretien terminé | rien : il n’y a pas de fiche |
| Attestation à préparer | À décider | visite faite ici, dans ses 15 jours, aucune préparée ici | la visite, la date limite |
| Attestation hors délai | À décider | la même, passé le 15ᵉ jour | la visite, la date dépassée |
| Équipement à compléter | À décider | fluide au dossier, puissance ou chiffre de plaque absent | ce qui manque |
| Contrôle d’étanchéité en retard | À surveiller | plaque renseignée, dernier contrôle plus ancien que l’intervalle de sa tranche, ou aucun au dossier | dernier contrôle, intervalle |

- **« Planifier l’entretien »** : sur les trois lignes d’entretien. Le premier clic ouvre une
  étape qui dit ce qui sera créé ; l’intervention préventive n’existe qu’après le nom du
  responsable et sa confirmation (`gmaoRegulated.plan`, journal `gmao.maintenancePlanned`).
  Elle porte l’équipement et son échéance, le jour du site ; sans entretien au dossier,
  l’échéance est à 60 jours. Rien n’est planifié ni envoyé : la proposition de semaine la
  place comme les autres. Un second clic ne crée rien et rend l’intervention déjà ouverte.
  Pour un entretien déjà en retard, l’étape et la confirmation disent « en retard depuis le
  12 novembre 2026 », non « à faire avant le » un jour passé ; l’échéance portée par
  l’intervention reste ce jour.
- **Une intervention préventive déjà ouverte** sur l’équipement retire la ligne « à refaire »
  et « sans entretien ». Un entretien en retard reste dit, avec cette intervention, jusqu’à
  la visite.
- **Attestation** : la ligne ne concerne qu’une visite menée dans le produit, dont
  l’intervention existait avant d’être terminée. Pour une visite classée après coup depuis
  une archive, l’application ne peut pas savoir ce qui a été remis à l’époque : le bloc le
  dit (« aucune préparée ici »), le point du jour ne la réclame pas. Préparer l’attestation
  ici retire la ligne.
- **Contrôle d’étanchéité** : rien n’est dit d’un équipement sans chiffre de plaque. Il n’a
  pas de tranche, donc pas d’intervalle ; le chiffre est demandé à la ligne « à compléter ».
  Une charge ou une récupération n’est pas un contrôle.
- **Puissance** : elle n’est demandée que pour un équipement dont une fiche montre qu’il
  contient du fluide (plaque, ou opération sur fluide). Les autres équipements sans puissance
  restent listés à part dans le bloc, sans ligne au point du jour. Elle se saisit dans le
  bloc, sur la ligne de l’équipement (`gmaoAttestations.savePower`, journal
  `gmao.assetPower`).
- Sous le filtre d’un client, seules les lignes de ses sites sont dites.
- Pour revenir en arrière : retirer les deux `push` de `owed` dans
  `src/main/db/repos/gmaoBrief.js`. Les blocs ne changent pas.

## Non couvert

- Les chaudières et les systèmes de plus de 70 kW, qui relèvent d’autres règles.
- La date limite du premier entretien des installations existantes.
- Les six points de la visite (points vérifiés, appareils, mesures, défauts, actions, conseils)
  quand l’entretien a été rendu en texte libre : leurs cases restent blanches, à compléter à la
  main. Rendus depuis la page du technicien, ils sont imprimés tels qu’écrits
  ([accès terrain](CMMS_FIELD_ACCESS.md), « Les six points de l’attestation d’entretien »).
- L’énergie et la date de mise en service de l’équipement, absentes de sa fiche.

## Code et tests

- `src/shared/maintenanceAttestation.js` : échéances, périmètre de puissance, page à imprimer.
- `src/main/db/repos/gmaoAttestations.js` : lecture des dossiers de l’équipe, journal.
- `src/components/company/CompanyMaintenanceAttestations.vue` : la liste et la préparation.
- `test/maintenance-attestation.test.mjs`, `test/fixtures/company/maintenance-attestations.js`,
  `test/maintenance-attestations.browser.test.mjs` (dont l’impression de la page aux six rubriques
  pleines, lue feuille par feuille, qui ne demande pas de serveur).
- Le décompte des rubriques : `test/fixtures/company/field-report-checks.js`.
- Point du jour : `src/shared/regulatedDue.js` (les règles), `src/main/db/repos/gmaoRegulated.js`
  (lecture, « Planifier l’entretien »), `test/regulated-due.test.mjs`,
  `test/fixtures/company/regulated-brief.js`, `test/maintenance-regulated-brief.browser.test.mjs`.
