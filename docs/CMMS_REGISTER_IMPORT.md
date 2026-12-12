# GMAO : import des classeurs de suivi et des rapports d’intervention

Référence d’ingénierie. Complète [preuves terrain et reprise d’archives](CMMS_CASEWORK.md) ; la restitution au client est décrite dans [vue client](CMMS_CLIENT_VIEW.md). Les classeurs client restent locaux et ne font pas partie des fixtures : `test/fixtures/company/maintenance-workbooks.mjs` en reproduit la structure avec des données inventées.

## Principe

Un classeur `.xls`, `.xlsx` ou `.xlsm` déposé dans **Réception documentaire** est lu sur l’appareil, sans modèle et sans envoi. Chaque ligne renseignée a exactement une issue : enregistrée, retenue avec son motif, ou reconnue vide (total de colonne, résidu de formule). Un classeur de suivi reprend l’historique et l’en-cours d’une entreprise : chaque ligne localisée devient une intervention, **préventive** ou **corrective**, et ce qui manque pour la porter est créé — client, site, bâtiment, local, équipement, facture. Ce que le registre dit sans le prouver (devis, bon de commande, service fait, montants) reste structuré comme **déclaré**.

Une équipe en démonstration reçoit les fichiers comme les autres : seule la relève des boîtes mail est suspendue.

Les cellules de date Excel sont converties en `AAAA-MM-JJ` avant lecture. Le format court par défaut d’Excel s’affiche selon la langue du lecteur (`11/10/26`) et ne se distingue pas d’une date saisie en texte au format jour/mois.

## Feuilles reconnues

| Feuille | Reconnue par | Résultat |
| --- | --- | --- |
| Registre de suivi | colonnes localisation, demande, et état ou intervention | une issue par ligne, voir ci-dessous |
| Registre de campagne préventive | localisation, technicien, état, sans colonne demande | une intervention **préventive** par bâtiment, toujours datée : le jour du passage, sinon la fin du semestre de la campagne ; bâtiment restant : tâche « Planifier » ; facture contractuelle : tâche de rapprochement pour la facturation |
| Bon d’intervention | formulaire avec `BON N°` et `INTERVENTIONS` | le passage est archivé, référence `BON` typée par émetteur et année |
| Fiche équipement | formulaire avec `Référence` et `OBSERVATION(S) AVANT PRISE EN CHARGE` | l’action à mener devient une intervention **corrective** sans date ; l’équipement reste à confirmer quand son code ne se retrouve pas dans l’inventaire |
| Inventaire | `Identification Bâtiment` | les équipements sont importés ; un site nommé et inconnu est créé |
| Gamme | matrice de fréquences | la gamme est affectée, après l’inventaire, aux équipements du bâtiment du bon du même classeur ; première échéance = date du bon + périodicité |

Toute autre feuille conserve la lecture existante (colonnes simples, sinon modèle local).

## Lecture immédiate et sens des onglets

Un classeur (`xlsx`, `xlsm`, `xls`, `csv`, `tsv`) est lu dès son import par le processus principal (`src/main/gmao/readWorkbook.js`), que l’équipe soit en marche ou en pause : la lecture des feuilles reconnues suit des règles fixes et n’utilise ni modèle ni réseau. La lecture s’arrête au premier onglet non reconnu, qui reste en file pour l’analyse de l’équipe.

Avant l’import d’un classeur à plusieurs onglets, ou dont un onglet n’est pas reconnu, l’écran d’import demande le sens de chaque onglet : suivi correctif, campagne préventive, bon d’intervention, fiche équipement, inventaire, gamme, « ne pas importer », ou automatique. Le choix est inscrit dans les données de l’import (`SHEET_ROLES`, `stampSheetRoles`) et prime sur la détection. Tant qu’un import n’a créé aucun dossier, il peut être relu avec d’autres choix (`rereadTables`).

## Suppression d’un import

`removalPreview` puis `removeSource` (confirmation obligatoire, action du propriétaire uniquement, jamais d’un agent). Sans option, l’import quitte la liste avec ses propositions et ses lectures archivées ; les dossiers créés restent, et chaque intervention conservée garde les lignes de registre et les références que le fichier lui donnait (détachées de l’import, non supprimées) : son état reste le même pour le responsable et pour le client. Avec l’option « supprimer aussi ce qu’il a créé », sont supprimés les interventions, tâches, équipements, sites et clients que cet import a fait naître (liste tenue par import dans `created`). Sont toujours conservés : ce qui existait avant, ce qu’un autre import a confirmé, une intervention portant un document d’une autre source, un site ou un équipement encore utilisé, et toute pièce financière. La suppression est tracée dans le journal d’audit.

### Tâches issues d’un import

Chaque tâche créée par un import porte son origine (`issues.origin`, migration `0044_issue_origin.sql`, `src/shared/taskOrigin.js`) : le sujet (facture à rapprocher, facturation d’une intervention, demande libre, suite d’un dossier), le fichier, la feuille, la ligne et les valeurs de cette ligne.

- **Un sujet, une tâche.** Une facture se rapproche une fois, la facturation d’une intervention se prépare une fois : réimporter le registre (après suppression du premier import, ou une copie plus récente du fichier) retrouve la tâche existante, quel que soit son état, et n’en crée pas d’autre. La tâche retrouvée est rattachée au nouveau fichier.
- **Une tâche conservée garde sa preuve.** Les valeurs de la ligne sont dans la tâche. À la suppression du fichier, la tâche conservée est marquée (`fileDeleted`) et sa description dit à l’agent de ne plus chercher à lire le fichier.
- **La carte du responsable** (`src/services/company/taskPresentation.js`) est écrite depuis l’origine, dans sa langue : le sujet, puis « Origine : fichier, feuille, ligne ». Les consignes destinées à l’agent et les identifiants internes n’y figurent pas ; une tâche créée avant ce changement montre son résultat attendu, sans ces consignes.

## Lignes d’un registre de suivi

| État saisi | Issue |
| --- | --- |
| vide, sans passage consigné | intervention **réceptionnée**, stade `to_schedule`, tâche pour la planification |
| `DEVIS…` | intervention **qualifiée**, stade `quote_to_do` (ou `awaiting_order` si un n° de devis est noté « TRANSMIS », `works_to_schedule` si un bon de commande `EJ…` est saisi) |
| `ATTENTE BdeC`, `DEVIS ENVOYE`, `TRANSMIS` | qualifiée, stade `awaiting_order`, tâche pour le responsable de contrat |
| `A PLANIFIER`, `EN COURS`, `EN TRAVAUX`, `EN ATTENTE` | qualifiée, stades `works_to_schedule`, `in_progress`, `waiting` |
| `TERMINER`, `CLOTURER`, `FINI`, ou facture `FA…` | intervention **clôturée** à la date du registre ; la facture `FA…` et ses montants sont enregistrés |
| `FACTURER`, `FACTURATION` sans n° de facture | intervention **terminée, à facturer**, et tâche « Préparer la facturation » |
| `ANNULER` | intervention **annulée**, conservée dans l’historique |
| vide avec passage consigné, ou libellé inconnu | intervention ouverte ; le doute est écrit en tête de sa description |
| ligne sans site ni localisation | facture seule : tâche de rapprochement ; sinon retenue |

Le site est le code en tête de localisation (`FMD-BAT 0200 - …`, `LAC-0012 - …`, `FMD 0001 …`), à défaut la colonne site. Il est reconnu par son trigramme, son nom ou un alias. **Un site inconnu est créé**, rattaché au client du registre (à défaut au seul client de l’équipe) et marqué `metadata.source = register_import` ; ses bâtiments et locaux sont consignés dans `metadata.buildings`, et l’équipement nommé par la ligne est créé une fois par site, bâtiment, local et libellé (`metadata.registerKey`).

Une intervention reprise comme clôturée, à facturer ou annulée l’est par `gmao.recordRegisterHistory` : l’événement `history_imported` porte `declared: true`, aucun message client n’est préparé et aucune échéance contractuelle ne démarre. Réimporter le même classeur ne crée rien en double (clé `register:<site>:<feuille>:<référence ou ligne>:<objet>`).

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
- Une seconde ligne portant un n° OI déjà utilisé avec un autre objet rejoint l’intervention existante comme équipement supplémentaire, y compris quand le registre l’a reprise clôturée.
- Un site créé reçoit un code libre : les premières lettres du nom, sinon ses initiales, sinon un code numéroté. Un site d’abord connu par son seul code prend son nom complet quand un fichier ultérieur l’écrit en toutes lettres et que ses initiales sont ce code.
- Une tâche « Planifier » porte l’étiquette `campaign:<site>:<bâtiment>`. Si un passage préventif de moins de 150 jours est déjà archivé pour ce bâtiment, la ligne est retenue ; si l’archive arrive ensuite, la tâche ouverte est annotée.

### Suite donnée à chaque dossier ouvert

La tâche de suivi est confiée au rôle que le stade appelle, à défaut au suivant pourvu : devis à établir → `BillingController` ; attente de commande et attente → `MaintenanceContractManager` ; en cours → `DispatchCoordinator` ; sinon `MaintenancePlanner`. Sa description cite le stade déclaré et l’étape attendue.

## Revue

- Les lignes lues sans réserve par le lecteur de classeurs s’appliquent sans attendre ; en fin de fichier, celles qui dépendaient d’une autre (gamme après inventaire) sont rejouées.
- **Valider ensemble** (`companyIntake.reviewBatch`) applique en une décision les propositions restantes sans réserve. Les lignes retenues avec un motif se décident une à une ; le lot ne peut pas les confirmer.
- **Réessayer** (`companyIntake.reapply`) rejoue les lignes certaines qui n’ont pas pu être écrites. Les lignes retenues par le lecteur ne sont pas rejouées.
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

Chaque validation prépare un message d’état. Il dit au client ce qui est arrivé à son intervention, à partir des seules valeurs du dossier (référence, objet, site) : objet « OT-2026-00004 : intervention annulée », texte « Votre intervention OT-2026-00004 (Fuite groupe froid, ENTREPÔT NORD) a été annulée. », et de même pour la prise en compte, la planification, le technicien en route ou sur site, l’attente, la fin des travaux et la clôture (`stateNotice`, `src/services/company/notificationPresentation.js`). Ni date, ni excuse, ni promesse ; un état que la liste ne connaît pas se dit « état mis à jour », jamais par son code. Un message encore en attente dans l’ancienne formulation (« état validé ») n’est pas préparé une seconde fois : il prend la nouvelle. Par défaut il attend un envoi explicite dans la boîte d’envoi. Un contrat peut porter une autorisation permanente (`settings.statusMail`, donnée par un responsable nommé) qui choisit **les canaux** — email (connecteur SendGrid) et SMS (connecteur Twilio), proposés seulement quand le connecteur est actif — et **les moments annoncés** (prise en compte, planification, technicien en route, attente, fin des travaux, document, clôture ; `src/shared/statusUpdates.js`). `delivery.sendStatusMails` envoie alors, une seule fois par canal, les messages préparés après l’autorisation, sans pièce jointe, à la seule adresse ou au seul numéro enregistrés du client, et trace l’autorisation et le canal sur le dossier. Élargir les canaux ou les moments demande une nouvelle confirmation. Un refus du fournisseur laisse le message dans la boîte d’envoi. Devis, bons de commande signés, demandes de service fait et factures restent validés un à un.

La demande de proforma se prépare depuis la demande d’achat du dossier vers l’adresse du fournisseur choisi, sans équipe Achats ; elle part par la même boîte d’envoi.

## Inventaire client

Les registres d’actifs portant une colonne `Actif Code Maître` sont lus depuis la réception (proposition `inventory_import`) ou depuis `Maintenance > Équipements > Importer` : la ligne de comptage par bâtiment (« 35 unités intérieures ») fournit le contexte des lignes détaillées et ne crée pas d’équipement ; le code maître devient la référence ; un code répété reçoit le suffixe `-L<ligne>` et conserve le code d’origine ; le site peut venir du préfixe du bâtiment. Une puissance en BTU reste une puissance frigorifique : `metadata.coolingCapacityBtu` et son équivalent `metadata.coolingCapacityKw`, sans jamais renseigner la puissance électrique `powerKw`.

## Implémentation et tests

`test/fixtures/company/import-control.js` couvre la lecture immédiate sur une équipe en pause, le sens des onglets, la relecture et la suppression.

- `src/shared/maintenanceRegister.js` : reconnaissance des feuilles et issue de chaque ligne.
- `src/shared/intakeTables.js` : point d’entrée commun au moteur de réception et au processus principal, qui recalcule les lignes.
- `src/services/company/intakeFiles.js` : dates, formulaires en un seul bloc, en-tête précédé d’un titre.
- `src/services/company/intakeRunner.js` : les blocs reconnus sont traités dans le même cycle.
- `src/services/company/inventoryImport.js` : registre d’actifs à code maître.
- `src/shared/maintenanceEvidence.js` : `normalizeRegisterLine`, référence `EUREKA`, fin de jour civil.
- `src/main/db/repos/intakeRecords.js` : stade, date de demande, rapprochements, imports de feuilles entières.
- `src/main/db/repos/companyIntake.js` : application directe des lignes certaines, `reviewBatch`, `reapply`.
- `src/main/db/repos/gmao.js` : `recordRegisterHistory`, nature et date obligatoire du préventif dans `createWorkOrder`.

```sh
node --test test/maintenance-register.test.mjs test/company-intake.test.mjs test/maintenance-rules.test.mjs
```
