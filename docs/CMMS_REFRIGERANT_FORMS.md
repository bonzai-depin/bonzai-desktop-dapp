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
