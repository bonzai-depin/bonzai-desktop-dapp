# GMAO : fiche d’intervention fluides frigorigènes (France)

Référence d’ingénierie. À partir des opérations sur fluide enregistrées dans un dossier,
l’application préremplit le formulaire officiel Cerfa n° 15497*04 que le responsable importe.
Le résultat est une **préparation** : il reste un formulaire modifiable, à compléter, relire et
signer par l’opérateur et le détenteur. L’application ne déclare rien et n’envoie rien.

## Ce qui a été vérifié, et quand

Vérifié le 2 décembre 2026 sur les sources officielles :

| Point | Source | Constat |
| --- | --- | --- |
| Formulaire exigé | Arrêté du 29 février 2016, article 11 (Légifrance, version en vigueur depuis le 6 juillet 2024, modifiée par l’arrêté du 29 mai 2024) | « l’opérateur est tenu d’utiliser le formulaire CERFA n° 15497 (4) » pour les interventions de catégorie I à IV ; contenu minimal : coordonnées et attestation de l’opérateur, date et nature de l’intervention, nature, quantité et destination du fluide récupéré, quantité réintroduite |
| Fuites | Même arrêté, article 5 | résultats du contrôle, réparations faites ou à faire, circuits et points de fuite |
| Formulaire servi | formulaires.service-public.gouv.fr | fichier imprimé « N° 15497*04 », cases [1] à [14], 72 champs de saisie dont les noms sont repris dans `src/shared/cerfa15497.js` |
| Évolution annoncée | Page « fluides frigorigènes » du ministère de la transition écologique, mise à jour le 4 novembre 2026 | le contenu des fiches « fera l’objet d’évolutions réglementaires à venir » (règlement (UE) 2024/573) ; une application d’État « Fluides Frigorigènes », facultative, saisit les fiches et alimente Trackdéchets |
| Trackdéchets | Documentation développeurs de Trackdéchets | interface GraphQL ; `createFicheInterventionBsff` (numéro, poids, détenteur, opérateur, code postal, contenants) puis `createBsff` ; environnement d’essai distinct de la production |

Non vérifié : la notice du formulaire (n° 52064, le lien officiel a répondu « introuvable » le
jour de la vérification) ; l’effet de l’arrêté du 21 novembre 2025 sur les catégories citées à
l’article 11 ; le détail des changements Trackdéchets de novembre 2026 sur le lien entre
détenteurs et contenants.

Parce que le formulaire doit changer, rien n’est supposé : un fichier n’est rempli que s’il
porte les 72 champs attendus. Tout autre modèle est refusé.

## Ce qui est écrit, et ce qui ne l’est jamais

Une fiche par équipement du dossier portant des opérations sur fluide.

| Case | Écrit depuis le dossier |
| --- | --- |
| Fiche n° | numéro de l’intervention (suffixe par équipement s’il y en a plusieurs) |
| [1] Opérateur, attestation | saisis par le responsable (SIRET : 14 chiffres) |
| [2] Détenteur | nom et adresse du client du site |
| [3] Équipement, fluide | fiche de l’équipement ; fluide seulement si toutes les opérations nomment le même |
| Contrôlé le | date du dernier contrôle d’étanchéité enregistré |
| [10] Fuites | oui si une fuite est trouvée ou réparée, non si tous les contrôles n’en trouvent pas ; jusqu’à trois localisations, « réalisée » ou « à faire » |
| [11] Quantités | total chargé et total récupéré, sommes des opérations du dossier |
| [14] Observations | suivis enregistrés |
| Signataire opérateur | nom de l’intervenant s’il est unique |

Jamais écrit, et listé à l’écran comme restant à compléter : la nature de l’intervention
(case 4), la charge et le tonnage équivalent CO2, le détecteur et le système permanent, la
fréquence des contrôles, le détail A, B, C, D, E, l’installation de destination et le numéro de
BSFF, la dénomination ADR/RID, le SIRET du détenteur, les signatures.

## Chiffres de l’année

À partir de tous les enregistrements de fluide de l’équipe, l’application compte pour une année
civile le fluide chargé et le fluide récupéré, fluide par fluide, et les contrôles d’étanchéité
faits sur chaque équipement, avec les fuites constatées et réparées. C’est une **préparation**
du registre et de la déclaration annuelle : le responsable vérifie ces chiffres et déclare
lui-même. Rien n’est déclaré ni envoyé.

- Chaque chiffre s’ouvre sur les enregistrements dont il est la somme : jour, dossier, site,
  équipement, circuit, masse. Les masses sont additionnées au milligramme.
- Un enregistrement compte dans l’année de sa date, telle qu’elle a été saisie.
- Un enregistrement qui ne peut pas être compté est nommé avec son motif, jamais compté pour
  zéro : sans date (il est alors nommé sous chaque année), fluide qui n’est pas une désignation
  (« Fréon »), charge ou récupération sans quantité, contrôle sans équipement désigné.
- Ce que les dossiers ne contiennent pas n’est pas un chiffre : fluide acheté, cédé, en stock.
- L’export est un fichier CSV dans la langue du responsable (totaux, puis chaque opération,
  puis les contrôles, puis les enregistrements non comptés), fait sous son nom : la trace
  `gmao.fluidYearPrepared` est écrite avant que le fichier existe. Une cellule qui commencerait
  par `=`, `+`, `-` ou `@` est gardée comme du texte.

Vérifié le 11 décembre 2026 sur EUR-Lex (texte du Journal officiel) : règlement (UE) 2024/573,
article 5, contrôles d’étanchéité à partir de 5 tonnes équivalent CO2 de gaz de l’annexe I ou
de 1 kg de gaz de la section 1 de l’annexe II, et leurs fréquences par seuil de charge. Non
vérifié : les articles du code de l’environnement sur la déclaration annuelle (Légifrance a
refusé la lecture automatisée ce jour-là) et la liste exacte des rubriques déclarées. Les
chiffres ne sont donc pas rangés par rubrique : ils sont donnés par fluide et par équipement.

## Trackdéchets

Aucun envoi n’est construit. Le faire demande un compte et un jeton du responsable, des essais
sur l’environnement d’essai, et une décision du responsable : c’est une action extérieure, à
approuver et à tracer, et la voie officielle (application d’État reliée à Trackdéchets) existe.

## Code et tests

`src/shared/cerfa15497.js` (correspondance), `src/services/company/fluidForms.js` (remplissage,
dans la fenêtre), `src/main/db/repos/gmaoFluidForms.js` (lecture du dossier, trace
`gmao.fluidSheetPrepared`), `src/components/company/CompanyFluidForms.vue`.
Tests : `test/cerfa-15497.test.mjs` (avec un formulaire de substitution portant les mêmes noms
de champs ; le fichier officiel n’est pas dans le dépôt), `test/fixtures/company/fluid-forms.js`.

Chiffres de l’année : `src/shared/refrigerantYear.js` (compte, lignes de l’export, CSV),
`gmaoFluidForms.js` (`year`, `noteYear`), `src/components/company/CompanyRefrigerantYear.vue`.
Tests : `test/refrigerant-year.test.mjs`, `test/refrigerant-year.browser.test.mjs`, et la même
fixture.
