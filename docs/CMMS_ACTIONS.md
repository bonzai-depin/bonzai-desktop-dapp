# GMAO : consignes qui agissent et contrôle des textes

Le point du jour signale ; ici l’équipe prépare le travail. Une consigne permanente à qui le propriétaire a demandé d’agir prépare l’action qu’elle appelle, la présente avec ses preuves, et attend une décision. Un type d’action approuvé assez souvent sans modification peut ensuite se faire sans consultation. Les chiffres, les dates et les créneaux viennent de règles fixes ; aucun modèle ne décide.

## Contrôle des textes (`src/shared/grounding.js`)

Tout texte destiné à quelqu’un d’extérieur est vérifié contre les enregistrements dont il est tiré avant d’être présenté comme prêt, qu’il vienne d’un gabarit, d’un modèle ou d’une modification.

- `groundingFacts({ dates, texts, amounts, vocabulary })` rassemble ce que le texte a le droit d’affirmer : dates et heures du dossier, mots et numéros de ses propres champs, montants, et la liste des noms connus de l’équipe (clients, sites, équipements, personnes).
- `checkGrounding(texte, faits)` renvoie `{ grounded, issues }`. Chaque écart est nommé : `date`, `time`, `number`, `reference`, `name`, `empty`.
- Sont contrôlés : les dates (ISO, `jj/mm/aaaa`, mois en lettres en français, anglais, espagnol et russe, formes chinoise, japonaise et coréenne), les heures, tout nombre, toute référence (lettres et chiffres, ou chiffres séparés), tout nom connu de l’équipe absent du dossier, tout mot à majuscule à l’intérieur d’une phrase.
- Le contrôle refuse dans le doute : un faux écart fait relire un texte, jamais l’inverse.
- Ce qu’il ne voit pas : un nombre écrit en lettres, un nom inconnu placé en début de phrase, un nom dans une écriture sans majuscules s’il ne figure pas dans la liste des noms connus.

Un texte qui échoue est affiché « À relire » avec ce qu’il cite à tort. Il ne peut être approuvé qu’après lecture déclarée, il n’est jamais compté comme une approbation sans modification, et il ne part jamais sous une autorisation permanente : ni celle d’un type d’action, ni celle du contrat (`sendStatusMails` l’écarte).

Sans modèle chargé, le texte proposé est le gabarit fixe : rien ne dépend de la présence d’un modèle.

## Consignes qui agissent

`Maintenance > Réglages > Consignes permanentes`, bouton « Préparer l’action » (ou la case du formulaire). Tant que ce n’est pas demandé, une consigne signale seulement.

| Consigne | Action préparée | Décision |
| --- | --- | --- |
| Prise en compte sous N heures | accusé de réception (texte et objet), échéance = réception + N h | approuver (le dossier passe « pris en compte » et le message est préparé), modifier le texte, écarter |
| Créneau sous N jours | créneau proposé avant l’échéance | retenir, changer la date, écarter |
| Préventif dans le mois | date de visite dans le mois de l’échéance | retenir, changer la date, écarter |

- **Depuis quand.** Une consigne agit sur le travail reçu depuis qu’on le lui a demandé (`params.actAt`) : l’activer ne remonte pas dans un registre repris. Une visite préventive est proposée à partir du mois qui précède son échéance.
- **Créneaux** (`src/shared/maintenanceSlots.js`) : jours ouvrés du lundi au vendredi, 09 h, jamais le jour même. Un jour où l’équipe est déjà sur le site est préféré ; ensuite le premier jour (correctif) ou le moins chargé (préventif). S’il ne reste aucun jour ouvré avant l’échéance, le premier jour possible est proposé et dit en retard.
- **Une proposition par dossier et par type.** Décidée, elle n’est pas proposée de nouveau. Si le dossier est traité à la main entre-temps, ou si la consigne cesse d’agir, elle est retirée.
- **Ce que fait une approbation.** Exactement ce qu’un clic aurait fait : `transitionWorkOrder` vers « pris en compte » et une notification client préparée, ou `updateWorkOrder` avec le créneau. L’accusé de réception ne part seul que si le contrat du client autorise les messages d’état « prise en compte » ; sinon il attend dans la boîte d’envoi. Aucun nouveau chemin d’envoi.

## Sans consultation, sur autorisation gagnée

`Maintenance > Réglages > Actions sans vous consulter`, ou l’offre du point du jour.

- Offert après **10 approbations de suite sans modification** d’un type d’action ; une modification, une lecture forcée, un rejet ou une annulation remet le compte à zéro. Le compte est tenu par type, et à part pour un client quand l’autorisation ne vise que lui.
- Donnée par une personne nommée, pour tous les clients ou pour un seul ; inscrite au journal (`gmao.actionAutonomy`).
- Ne vaut que pour les propositions préparées après l’autorisation ; celles qui attendaient restent au propriétaire.
- Chaque action menée ainsi apparaît dans « Fait par l’équipe » avec le nom de qui l’a autorisée (`gmao.action`, statut `auto`). Un créneau s’annule depuis le point tant que personne ne l’a déplacé, et l’annulation retire l’autorisation. Un accusé de réception ne s’annule pas : l’autorisation s’arrête dans les réglages.
- Ce qu’une règle du dossier refuse reste une proposition, avec la raison.

## Limites actuelles

- Trois types d’action : accusé de réception, créneau, date de visite.
- Le texte proposé est le gabarit, en français ou en anglais selon la langue de l’écran ; la réécriture par le modèle local passe par `setDraft` et le même contrôle, mais aucun écran ne la déclenche encore.
- Le créneau ne tient pas compte des disponibilités des techniciens ni des trajets.
- Fenêtre fermée, les propositions continuent d’être préparées (moniteur du processus principal) ; un accusé autorisé part au prochain affichage du point ou à la prochaine écriture.
- Rien de cela n’a été exercé dans l’application Electron avec de vrais connecteurs.

## Implémentation et tests

- Migration `0033_gmao_actions.sql` (`gmao_actions`, `gmao_action_autonomy`).
- `src/main/db/repos/gmaoActions.js` (`propose`, `decide`, `setDraft`, `undo`, `autonomy`, `setAutonomy`), `src/shared/maintenancePolicies.js` (`actionFor`), IPC `db:gmao:actions`.
- `test/grounding.test.mjs` : un texte qui ne reprend que son dossier est prêt, dans les sept langues ; une date, une heure, un montant, une référence ou un nom absents sont nommés.
- `test/fixtures/company/maintenance-actions.js` : une consigne n’agit pas avant qu’on le lui demande et agit exactement comme elle se lit ; un texte non fondé n’est jamais prêt et ne part pas, même sous l’autorisation du contrat ; l’autorisation se gagne, se nomme, se limite à un client et se retire par une annulation.
