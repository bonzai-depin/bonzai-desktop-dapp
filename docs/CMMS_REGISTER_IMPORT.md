# GMAO : import des classeurs de suivi et des rapports d’intervention

Référence d’ingénierie. Complète [preuves terrain et reprise d’archives](CMMS_CASEWORK.md). Les classeurs client restent locaux et ne font pas partie des fixtures : `test/fixtures/company/maintenance-workbooks.mjs` en reproduit la structure avec des données inventées.

## Principe

Un classeur `.xls`, `.xlsx` ou `.xlsm` déposé dans **Réception documentaire** est lu sur l’appareil, sans modèle et sans envoi. Chaque ligne renseignée a exactement une issue : enregistrée, proposée à la validation, retenue avec son motif, ou reconnue vide (total de colonne, résidu de formule). Un registre dit ce qui a été saisi, pas ce qui est prouvé : devis, bon de commande, service fait, facture et montants sont structurés comme **déclarés**, jamais inscrits comme preuves ni comme clôture.

Les cellules de date Excel sont converties en `AAAA-MM-JJ` avant lecture. Le format court par défaut d’Excel s’affiche selon la langue du lecteur (`11/10/26`) et ne se distingue pas d’une date saisie en texte au format jour/mois.

## Feuilles reconnues

| Feuille | Reconnue par | Résultat |
| --- | --- | --- |
| Registre de suivi | colonnes localisation, demande, et état ou intervention | une issue par ligne, voir ci-dessous |
| Registre de campagne préventive | localisation, technicien, état, sans colonne demande | bâtiment terminé : archive à valider ; bâtiment restant : tâche « Planifier » ; facture contractuelle : tâche de rapprochement pour la facturation |
| Bon d’intervention | formulaire avec `BON N°` et `INTERVENTIONS` | une archive à valider, référence `BON` typée par émetteur et année |
| Fiche équipement | formulaire avec `Référence` et `OBSERVATION(S) AVANT PRISE EN CHARGE` | équipement et action à mener retenus pour confirmation |
| Inventaire | `Identification Bâtiment` | une proposition `inventory_import` : à la validation, l’import d’équipements s’exécute sur la feuille |
| Gamme | matrice de fréquences | une proposition `plan_import` : à la validation, la gamme est affectée aux équipements du bâtiment du bon du même classeur, première échéance = date du bon + périodicité |

Toute autre feuille conserve la lecture existante (colonnes simples, sinon modèle local).

## Lignes d’un registre de suivi

| État saisi | Issue |
| --- | --- |
| vide, sans passage consigné | intervention **réceptionnée**, stade `to_schedule`, tâche pour la planification |
| `DEVIS…` | intervention **qualifiée**, stade `quote_to_do` (ou `awaiting_order` si un n° de devis est noté « TRANSMIS », `works_to_schedule` si un bon de commande `EJ…` est saisi) |
| `ATTENTE BdeC`, `DEVIS ENVOYE`, `TRANSMIS` | qualifiée, stade `awaiting_order`, tâche pour le responsable de contrat |
| `A PLANIFIER`, `EN COURS`, `EN TRAVAUX`, `EN ATTENTE` | qualifiée, stades `works_to_schedule`, `in_progress`, `waiting` |
| `TERMINER`, `CLOTURER`, `FINI`, ou facture `FA…` | proposition d’archive, validée par une personne |
| `FACTURER`, `FACTURATION` sans n° de facture | proposition d’archive et tâche « Préparer la facturation » |
| `ANNULER` | retenue : aucune intervention créée |
| vide avec passage consigné, ou libellé inconnu | retenue : l’état doit être précisé |
| ligne sans site ni localisation | facture seule : tâche de rapprochement ; sinon retenue |

Le site est le code en tête de localisation (`FMD-BAT 0200 - …`, `LAC-0012 - …`, `FMD 0001 …`), à défaut la colonne site. Il doit exister dans l’équipe par son trigramme, son nom ou un alias : un site inconnu retient la ligne, il n’est jamais créé.

### Faits structurés d’une ligne

Chaque ligne produit un enregistrement `register` (`normalizeRegisterLine`), porté par l’intervention (preuve de dossier de nature `register`) ou par le document d’archive. Il est marqué `declared: true` : ce sont des saisies, pas des preuves.

| Champ | Source | Règle |
| --- | --- | --- |
| `stage`, `state`, `kind` | état, n° devis, n° bon de commande | stade dérivé ; libellé d’origine conservé ; `preventive` pour une campagne, `corrective` sinon |
| `requestedOn` | date de la demande | date civile ; l’intervention est réceptionnée à la fin de ce jour dans le fuseau du fichier (`receivedAt`) |
| `building`, `location`, `category`, `contact` | localisation, statistique, contact | recopiés aussi dans `location_detail`, `predicted_category`, `requester_name` de l’intervention |
| `visitedOn[]`, `technicians[]`, `sheetNumbers[]` | date, technicien, fiche d’attachement | toutes les dates d’une cellule (`03-04/11/2026`, `a --- b`) ; noms séparés sur `-`, `/`, `,`, `+` |
| `quoteNumber`, `purchaseOrder`, `serviceAcceptance`, `invoiceNumber`, `invoicedOn` | colonnes commerciales | retenus seulement si le format est celui attendu (`D…`, `EJ…`, `SF…`, `FA…`) ; sinon le texte reste dans la description |
| `amountExclTaxCents`, `taxCents`, `amountInclTaxCents` | coûts | centimes entiers |

Un dossier importé avec une date de demande passée garde son ancienneté mais ne démarre aucune échéance contractuelle rétroactive (`backlog`) : `intervention_due_at`, `restoration_due_at` et `max_unavailability_at` restent vides. Aucun devis, bon de commande, service fait ou facture n’est écrit dans les colonnes probantes de l’intervention.

### Rapprochements

- Le n° EUREKA (type de référence `EUREKA`, émetteur = client) et la fiche d’attachement (type `BON`) indexent le dossier. Un bon est rapproché par numéro et année sur le site, quel que soit l’émetteur imprimé : une ligne de registre et le bon d’intervention de même numéro complètent le même dossier.
- Une seconde ligne portant un n° OI déjà utilisé avec un autre objet rejoint l’intervention existante comme équipement supplémentaire, avec sa propre ligne `register`.
- Une tâche « Planifier » porte l’étiquette `campaign:<site>:<bâtiment>`. Si un passage préventif de moins de 150 jours est déjà archivé pour ce bâtiment, la ligne est retenue ; si l’archive arrive ensuite, la tâche ouverte est annotée.

### Suite donnée à chaque dossier ouvert

La tâche de suivi est confiée au rôle que le stade appelle, à défaut au suivant pourvu : devis à établir → `BillingController` ; attente de commande et attente → `MaintenanceContractManager` ; en cours → `DispatchCoordinator` ; sinon `MaintenancePlanner`. Sa description cite le stade déclaré et l’étape attendue.

## Revue

- **Valider ensemble** (`companyIntake.reviewBatch`) applique en une décision toutes les propositions sans réserve d’un fichier (archives, feuilles de référentiel). Les lignes retenues avec un motif se décident une à une ; le lot ne peut pas les confirmer.
- **Réessayer** (`companyIntake.reapply`) rejoue les lignes certaines qui n’ont pas pu être écrites (site ou client ajouté depuis). Les lignes retenues par le lecteur ne sont pas rejouées.
- Un modèle ne peut ni émettre les champs déterministes (`register`, `stage`, `requestedOn`…) ni les types `inventory_import` et `plan_import`.

## Dossiers repris en cours de route

Le tableau des interventions suit les états du processus (`gmaoProcess.js`). Un dossier importé ne prouve que sa prise en compte : son stade déclaré colore la ligne en pointillé, libellé « déclaré », tant qu’aucun fait du dossier ne le dépasse.

| Stade déclaré | Affiché comme | Reprise (`gmao.confirmRegisterStage`) |
| --- | --- | --- |
| `quote_to_do` | Devis à préparer | une confirmation ; la demande de proforma devient l’étape suivante |
| `awaiting_order` | Accord client attendu | n° et montant HT du devis déjà transmis, avec le document conservé ou la référence de son envoi ; le devis est créé « transmis » avec ce montant repris tel quel |
| `works_to_schedule` | Bon de commande reçu | en plus, la référence du bon de commande ; le dossier se place sur « BC à signer » |
| `in_progress`, `waiting` | Intervention en cours / en attente | aucune : le compte-rendu du technicien fait foi |

La reprise est faite une fois, par une personne, et n’envoie rien au client. L’import lui-même ne prépare aucun message client pour les états atteints avant lui.

## Compte-rendu rapporté par le technicien

Sans tablette, le compte-rendu est saisi au bureau depuis le dossier (**Enregistrer le compte-rendu reçu du technicien**, `gmao.recordReturnedReport`) : le fichier rapporté est conservé dans le dossier, les heures réelles d’arrivée et de départ sont celles de la visite, et l’issue (terminé, en attente, réparation avec ou sans devis) fait avancer le dossier. Le client reçoit un seul message, celui du résultat.

## Messages d’état au client

Chaque validation prépare un message d’état. Par défaut il attend un envoi explicite dans la boîte d’envoi. Un contrat peut porter une autorisation permanente (`settings.statusMail`, donnée par un responsable nommé, avec l’adresse d’expédition) : `delivery.sendStatusMails` envoie alors, une seule fois chacun, les messages préparés après l’autorisation, sans pièce jointe, à la seule adresse enregistrée du client, et trace l’autorisation sur le dossier. Un refus du fournisseur laisse le message dans la boîte d’envoi. Devis, bons de commande signés, demandes de service fait et factures restent validés un à un.

La demande de proforma se prépare depuis la demande d’achat du dossier vers l’adresse du fournisseur choisi, sans équipe Achats ; elle part par la même boîte d’envoi.

## Inventaire client

Les registres d’actifs portant une colonne `Actif Code Maître` sont lus depuis la réception (proposition `inventory_import`) ou depuis `Maintenance > Équipements > Importer` : la ligne de comptage par bâtiment (« 35 unités intérieures ») fournit le contexte des lignes détaillées et ne crée pas d’équipement ; le code maître devient la référence ; un code répété reçoit le suffixe `-L<ligne>` et conserve le code d’origine ; le site peut venir du préfixe du bâtiment. Une puissance en BTU reste une puissance frigorifique : `metadata.coolingCapacityBtu` et son équivalent `metadata.coolingCapacityKw`, sans jamais renseigner la puissance électrique `powerKw`.

## Implémentation et tests

- `src/shared/maintenanceRegister.js` : reconnaissance des feuilles et issue de chaque ligne.
- `src/shared/intakeTables.js` : point d’entrée commun au moteur de réception et au processus principal, qui recalcule les lignes.
- `src/services/company/intakeFiles.js` : dates, formulaires en un seul bloc, en-tête précédé d’un titre.
- `src/services/company/intakeRunner.js` : les blocs reconnus sont traités dans le même cycle.
- `src/services/company/inventoryImport.js` : registre d’actifs à code maître.
- `src/shared/maintenanceEvidence.js` : `normalizeRegisterLine`, référence `EUREKA`, fin de jour civil.
- `src/main/db/repos/intakeRecords.js` : stade, date de demande, rapprochements, imports de feuilles entières.
- `src/main/db/repos/companyIntake.js` : `reviewBatch`, `reapply`.

```sh
node --test test/maintenance-register.test.mjs test/company-intake.test.mjs test/maintenance-rules.test.mjs
```
