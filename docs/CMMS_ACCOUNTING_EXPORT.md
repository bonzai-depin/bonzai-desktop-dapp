# Écritures de ventes pour Sage et EBP

Les factures déjà transmises sortent en un fichier texte d’écritures que le logiciel de
comptabilité importe. Rien n’est envoyé : le responsable télécharge le fichier et l’importe
lui-même. Aucun connecteur, aucun identifiant, aucun réseau.

## Pourquoi cette structure

Aucun format d’import propre à Sage ou à EBP n’est supposé. Le fichier suit la structure que
fixe l’article A. 47 A-1 du Livre des procédures fiscales (VI, VII et XII) : dix-huit champs
nommés dans un ordre imposé, noms des champs en première ligne, zones séparées par une
tabulation ou « | », dates en AAAAMMJJ, virgule avant les décimales, aucun séparateur de
milliers. Les éditeurs documentent l’import d’un fichier de cette structure.

Vérifié le 3 décembre 2026 :

| Source | Ce qui a été lu |
| --- | --- |
| Légifrance, article A. 47 A-1 du LPF (version en vigueur) | Les dix-huit champs et leur ordre, les séparateurs, le codage (ASCII, ISO 8859-15 ou UTF-8), le format des dates et des nombres |
| BOFiP, BOI-CF-IOR-60-40-20 | Champs « à blanc si non utilisé » laissés vides, débit et crédit toujours numériques, numérotation par écriture |
| Aide Sage, « Importer un Fichier des Écritures Comptables (FEC) », Sage 50 | Fichier `.txt`, tabulation ou trait vertical détecté, encodage ANSI ; un fichier importé deux fois crée des doublons ; les dates doivent être dans la période de saisie |
| Aide Sage, « Importer un fichier FEC », Sage Active | Fichier `.txt` ; comptes, tiers et journaux à créer avant l’import |
| Aide EBP, « Import paramétrable d’un fichier FEC » et « Import d’un fichier FEC avec pièces jointes », EBP Comptabilité | Paramétrage « Format FEC » ; journaux à créer avant l’import ; un fichier par journal conseillé |

Non vérifié : Sage 100 (seules des discussions de forum ont été trouvées, pas de page
officielle), et aucun import n’a été essayé dans un logiciel Sage ou EBP réel.

Ce fichier n’est pas le FEC de l’exercice : celui-ci couvre tous les journaux d’un exercice et
sort du logiciel de comptabilité. Ici, un seul journal, les ventes.

## Règles tenues

- **Les comptes sont ceux du comptable.** Journal, compte clients, compte de ventes, un compte
  de TVA collectée par taux, compte auxiliaire par client (facultatif) : tout est saisi par le
  responsable. Aucun numéro n’est choisi par l’application.
- **Seules les factures transmises** (transmise, acceptée, payée) sont exportées : une facture
  seulement validée peut encore redevenir un brouillon.
- **Une facture, une écriture équilibrée** : le client est débité du TTC, la vente et chaque
  taux de TVA sont crédités, avec les centimes de la facture, jamais recalculés.
- **Une seule fois.** Chaque fichier note les factures qu’il porte ; les suivants les laissent
  de côté. Une facture exportée puis refusée ou modifiée est signalée : l’écriture est à
  corriger en comptabilité.
- **Jamais d’approximation.** Avance imputée, autre devise, taux de TVA sans compte, totaux
  qui ne s’équilibrent pas : la facture est laissée de côté avec son motif.
- **Texte lisible des deux côtés** : les caractères retenus ont le même octet en ISO 8859-15 et
  en ANSI Windows ; « œ », « € » et les guillemets typographiques sont transcrits.
- Chaque enregistrement des comptes et chaque fichier sont tracés (`accounting.settingsSaved`,
  `accounting.entriesExported`). Les agents n’y ont pas accès.

Ne sont pas exportés : les règlements, les avoirs, les achats.

## Code

`src/shared/salesEntries.js`, `src/main/db/repos/companyAccounting.js`, migration 0038,
`src/components/company/CompanyAccountingExport.vue` (écran Facturation, Factures clients).
Tests : `test/sales-entries.test.mjs`, `test/fixtures/company/accounting-export.js`.
