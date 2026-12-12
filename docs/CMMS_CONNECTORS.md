# GMAO : du courrier du client à la visite dans l’agenda

Référence d’ingénierie. La route complète d’une demande : elle arrive par courrier, devient une
intervention sur accord du propriétaire, l’équipe propose un accusé de réception et un créneau, le
message approuvé part par email et SMS, et l’agenda connecté tient la visite. Ce document dit quel
code fait chaque étape, ce que l’agenda reçoit, ce que couvre l’essai enregistré sur des serveurs
de remplacement, et les étapes pour brancher les vrais comptes.

## La route

| Étape | Code | Fournisseur |
| --- | --- | --- |
| 1. Le courrier est relevé | `src/services/company/mailIntake.js` (`syncMailbox`), règles de tri `src/shared/mailRouting.js` | Gmail ou Outlook, lecture seule |
| 2. Il devient une intervention | lecture par le modèle local (`intakeRunner.js`), proposition `work_order`, accord du propriétaire (`companyIntake.review`) | aucun |
| 3. Accusé de réception et créneau proposés | consignes permanentes (`src/shared/maintenancePolicies.js`), `gmaoActions.propose` | aucun |
| 4. Le message approuvé part | `gmaoActions.decide`, puis `src/main/gmao/delivery.js` (`sendStatusMails`, `sendOutbox`) | SendGrid (email), Twilio (SMS) |
| 5. L’agenda tient la visite | `src/main/gmao/calendar.js` (`holdVisits`), `src/main/db/repos/gmaoCalendar.js`, `src/shared/calendarHold.js` | Google Agenda |

Rien ne part et rien n’est réservé avant l’accord du propriétaire : la proposition de l’étape 3
n’écrit rien. Le message de l’étape 4 part seul uniquement si le contrat du client autorise ce
moment-là (« Messages d’état au client ») ; sinon il attend dans les messages à envoyer.

## L’agenda

**Une consigne, donnée une fois.** Dans les réglages de la maintenance, sous « Automatisation »,
carte « Agenda » :
le propriétaire écrit son nom, coche « J’autorise l’équipe à inscrire les visites planifiées dans
cet agenda. » et active. La consigne vaut pour un compte Google Agenda connecté, et pour un agenda
de ce compte (le principal, ou celui dont il écrit l’identifiant). Elle est inscrite au journal
(`gmao.calendar`, `approved` puis `withdrawn`), se reprend par un second geste sous son nom, et
disparaît avec le compte s’il est retiré d’Outils. Une copie d’équipe restaurée repart sans la
consigne et sans ce que l’agenda tenait.

**Ce qui est écrit.** Pour chaque intervention ouverte dont le créneau est à venir : le numéro et
l’objet, le site et son adresse, le client, le technicien, le début et la fin (la durée du dossier,
une heure à défaut). Aucun invité, et `sendUpdates=none` : l’agenda n’invite et ne prévient
personne. Le client apprend une visite par le message que le propriétaire a approuvé, jamais par
l’agenda.

**Quand.** Après chaque changement du travail de l’équipe (une intervention créée ou modifiée, une
proposition approuvée, une semaine acceptée) et à l’activation de la consigne. La passe lit ce qui
est dû dans les fiches : la relancer ne récrit rien.

| Situation | Requête | Journal du dossier |
| --- | --- | --- |
| Visite planifiée, pas encore à l’agenda | `POST …/events` avec l’identifiant du dossier | `calendar_held` |
| Créneau déplacé | `PATCH …/events/{id}` | `calendar_moved` |
| Objet, site, technicien ou durée changés | `PATCH …/events/{id}` | `calendar_updated` |
| Intervention annulée ou créneau retiré | `DELETE …/events/{id}` | `calendar_released` |
| Intervention terminée | rien : la visite reste à l’agenda | |

**Un événement par dossier.** L’identifiant de l’événement est calculé depuis le dossier. Une
écriture demandée deux fois, ou dont la réponse s’est perdue, finit en un seul événement : l’agenda
répond 409 à la seconde insertion, qui est suivie d’une mise à jour.

**Un refus.** Il est gardé sur la fiche de l’agenda du dossier (`gmao_calendar_holds`, état
`failed`, avec le motif), dit dans le point du jour (« n’est pas à l’agenda », sous « À
surveiller ») et réessayé au prochain changement de l’équipe, pas avant quinze minutes. Le dossier
garde son créneau : l’agenda est une copie du planning, pas sa source.

Tables : `gmao_calendar_link` (la consigne) et `gmao_calendar_holds` (un par dossier), migration
`0059_gmao_calendar_holds.sql`.

## L’essai enregistré

`test/fixtures/company/connector-road.js` parcourt la route sur le code du produit, contre des
serveurs de remplacement qui n’écoutent que sur `127.0.0.1`
(`test/fixtures/company/stand-in-providers.js`) : une boîte Gmail, SendGrid, Twilio et Google
Agenda. Aucun fournisseur réel ni aucun compte n’est contacté ; les identifiants sont tirés au
hasard au démarrage et n’existent nulle part ailleurs.

```bash
node --test --test-name-pattern="arrives by mail" test/maintenance-register.test.mjs
```

Le parcours écrit son compte rendu, et le compare à celui qui est gardé dans le dépôt :
[`test/fixtures/company/connector-road.record.md`](../test/fixtures/company/connector-road.record.md).
On y lit chaque étape, puis chaque requête telle que le produit l’a construite (méthode, adresse
réelle du fournisseur, corps) avec la réponse du serveur de remplacement. Un changement dans ce que
le produit demande à un fournisseur fait échouer l’essai et se lit comme un diff de ce fichier.

- Ce qui change d’un passage à l’autre y est écrit par un mot stable : le port (`<port>`), les
  instants (`<instant-1>`, et `<instant-1+1h>` ou `<instant-1+1d>` pour la fin d’une visite ou un
  créneau déplacé), les identifiants générés (`<event-1>`, `<id-1>`, `<sms-1>`, `<digest-1>`,
  numérotés à leur première apparition, si bien qu’une même clé renvoyée se reconnaît), le jour
  (`<today>`), l’année d’un numéro d’intervention et le compte Twilio.
- **Aucun identifiant de connexion n’y figure** : seulement le schéma (`Bearer`, `Basic`) suivi de
  `<credential>`. Ceux de l’essai sont tirés au hasard et ne valent nulle part.
- Après un changement voulu, garder le nouveau compte rendu, puis relire son diff :

```bash
BONZAI_RUN_RECORD=test/fixtures/company/connector-road.record.md node --test --test-name-pattern="arrives by mail" test/maintenance-register.test.mjs
```

Avec `BONZAI_RUN_RECORD=<autre fichier>`, le compte rendu du passage est écrit là, et toujours
comparé à celui du dépôt.

Ce qui est le code du produit : la construction des adresses et des corps de requête, le contrôle
de lecture seule du courrier, le tri, l’enregistrement du document, l’accord, les propositions, la
boîte d’envoi et ses reçus, la passe de l’agenda et ses reprises.

Ce qui est remplacé, et dit comme tel :

- **La lecture du message.** Dans l’application, le modèle local de l’équipe lit le courrier ; dans
  l’essai, sa lecture est donnée.
- **Le dernier saut.** Dans l’application, `performConnectorRequest` (`src/main.js`) lit le secret
  dans le trousseau, vérifie `https` et l’hôte du fournisseur, signe et envoie. L’essai applique la
  même règle depuis une copie (hôtes comparés à ceux de `main.js` par
  `test/calendar-hold.test.mjs`), signe de la même façon, puis envoie à cette machine.
- **Le déclencheur.** L’essai appelle la relève du courrier, l’envoi et la passe de l’agenda
  lui-même ; dans l’application ils suivent le rythme de l’équipe et chaque changement.

**Un essai ne se lit jamais comme un envoi.** La réponse d’un serveur de remplacement porte
`standIn`, que le produit garde avec ce qu’il enregistre : le reçu du message (`gmao_outbox.receipt`),
le journal du dossier et la fiche de l’agenda. L’écran le dit partout où il le montre : « Essai sur
un serveur local de remplacement : rien n’est parvenu à un fournisseur. » Le produit installé ne
produit jamais cette marque.

## Brancher les vrais comptes

À faire par le propriétaire, dans l’ordre. Chaque compte se connecte dans **Outils**, groupe
« Communication ». Un seul compte SendGrid et un seul compte Twilio actifs par équipe : au-delà,
l’envoi est refusé (« Configurez un seul compte … actif pour les envois maintenance. »).

1. **Google, une fois pour Gmail et Agenda.** Dans Google Cloud, un projet avec l’API Gmail et
   l’API Google Agenda activées, et un identifiant OAuth de type « Application de bureau ». Dans
   BonzAI, la fenêtre de connexion a une section « Administrator setup » : « Desktop application
   ID », et « Desktop client secret (if provided) ». (Ou les variables
   `BONZAI_GOOGLE_OAUTH_CLIENT_ID` et `BONZAI_GOOGLE_OAUTH_CLIENT_SECRET` au lancement.) La
   connexion se fait dans le navigateur ; le mot de passe n’est jamais saisi dans BonzAI.
2. **La boîte de réception.** Outils → Gmail → « Continue with Google ». Droit demandé : lecture
   seule (`gmail.readonly`) ; BonzAI n’envoie, ne supprime et ne marque rien dans la boîte.
3. **L’import du courrier.** Boîte de réception de l’équipe → « Fichiers et emails » → « Boîtes
   email » → « Activer l’import ». Seul le courrier arrivé après ce moment est relevé. Filtre
   facultatif : une recherche Gmail.
4. **Le tri.** Réglages de la maintenance → « Automatisation » → « Tri du courrier » :
   « Destinataire » =
   l’adresse de dépannage, « Que faire du message » = « L’importer », « Type de document » =
   « Demande », puis « Ajouter la règle ».
5. **L’email sortant.** Outils → SendGrid : « Sender email » (une adresse d’expéditeur vérifiée
   chez SendGrid) et « API key », puis « Connect ».
6. **Le SMS.** Outils → Twilio : « Account SID » (`AC` suivi de 32 caractères) et « Auth token ».
7. **Ce que le contrat laisse partir.** Fiche du contrat du client → « Messages d’état au
   client » : les canaux, les moments annoncés, « Adresse d’expédition », « Numéro d’expédition des
   SMS » (un numéro Twilio, `+…`), « Responsable qui autorise », et la case d’autorisation. Sans
   cela, chaque message attend dans les messages à envoyer et part sur « J’autorise l’envoi réel de
   cette version à ce destinataire ».
8. **L’agenda.** Outils → Google Calendar → « Continue with Google » (droits : liste des agendas,
   événements, disponibilités). Puis la carte « Agenda » décrite plus haut.
9. **Les consignes.** Même écran : « Délai de prise en compte » et « Délai de planification », avec
   « Préparer aussi l’action », pour que l’équipe prépare l’accusé de réception et le créneau.

Premier passage réel, avec ses propres adresses : s’écrire un courrier à l’adresse de dépannage,
laisser l’équipe le relever (elle doit être active, avec un modèle local pour lire ; la relève suit
son rythme, trente minutes par défaut), approuver l’intervention, puis l’accusé et le créneau dans
le point du jour. À vérifier chez chaque fournisseur : l’activité SendGrid, le journal des messages
Twilio (un SMS est facturé), l’événement dans l’agenda. Le reçu de chaque message et la ligne du
journal du dossier ne portent alors aucune mention d’essai.

## Non couvert

- **Ce que des serveurs de remplacement ne prouvent pas** : les écrans de consentement OAuth de
  Google et les droits réellement accordés, les quotas et limites de débit des fournisseurs, la
  délivrabilité (un courrier accepté par SendGrid peut finir en indésirable, un SMS accepté par
  Twilio peut ne pas être remis), la vérification d’un expéditeur ou d’un numéro, et la forme exacte
  des refus réels. Le premier passage réel ci-dessus est fait pour cela.
- **Quand un fournisseur ne prend pas un message**, l’essai enregistré le parcourt sur un avis
  d’annulation envoyé sous l’accord permanent du contrat. Ce que lit le responsable dans les
  messages à envoyer :
  - 401 (ou un autre refus 4xx) : le message reste « Échec », « Le fournisseur a refusé la demande
    (HTTP 401). Vérifiez sa configuration. » ;
  - 429 : « Échec », « Le fournisseur limite les envois pour le moment (HTTP 429). Rien n’est
    parti : réessayez plus tard. » ;
  - 5xx ou 408 : rien n’est tranché, le fournisseur a peut-être pris le message. Il reste « À vérifier », « Le fournisseur n’a pas confirmé l’envoi (HTTP 503). Vérifiez auprès de lui avant
    tout nouvel envoi. », et n’est pas envoyé une seconde fois ;
  - connexion coupée, sans réponse : « La connexion a été interrompue. Vérifiez le fournisseur
    avant de réessayer. » (`test/fixtures/company/gmao-operations.js`, sur un transport simulé).

  Dans tous les cas rien n’est marqué envoyé, le journal de l’intervention ne dit pas que le client
  a été prévenu, et le passage suivant ne redemande rien au fournisseur.
- **Ce que le responsable en fait.** Un message resté n’est pas une impasse :
  - le point du jour le remonte dans « À décider » (« 2 messages client ne sont pas partis : à
    renvoyer », « 1 envoi non confirmé par le fournisseur : à vérifier »), chaque ligne avec sa
    raison ;
  - « Échec » : il ouvre le message, autorise cette version, se nomme et l’envoie de nouveau. C’est
    une nouvelle tentative. Un envoi réel sans nom est refusé, à l’écran comme dans le processus
    principal, avant toute demande au fournisseur ;
  - « À vérifier » : rien ne propose de renvoyer. Il dit ce qu’il a vérifié, sous son nom et avec sa
    preuve : « Vérifié : il est parti » (le message est clos comme envoyé et lu « Déclaré parti par
    Camille », jamais « accepté par le fournisseur » ; le devis ou la facture qu’il portait est
    marqué envoyé ; le reçu du fournisseur est gardé s’il l’a, sans être exigé) ou « Vérifié : il
    n’est pas parti, à renvoyer » ;
  - chaque tentative qui n’est pas partie (« Message non parti », avec sa raison) et chaque
    déclaration sont au journal de l’intervention, sous le nom de celui qui a agi : le responsable
    à l’écran, ou celui dont l’accord permanent couvre le passage de l’équipe.
- **La langue.** `src/main/gmao/delivery.js` garde sur le message la cause et le code du
  fournisseur (`receipt.failure`), à côté de la phrase française gardée pour un lecteur sans écran
  (un export, un journal technique). L’écran dit la cause dans sa langue, dans les sept langues
  (`src/services/company/sendFailure.js`) : sur la ligne du message, dans sa relecture, dans le
  point du jour et au journal. Un message d’avant ce changement n’a que sa phrase, affichée telle
  qu’elle a été écrite.
- Outlook pour le courrier suit le même chemin dans le produit ; l’essai ne le parcourt pas. Aucun
  agenda Microsoft.
- L’envoi à la main depuis les messages à envoyer (avec pièce jointe) n’est pas dans l’essai ; il
  l’est dans `test/fixtures/company/gmao-operations.js`.
- Un événement supprimé à la main dans l’agenda n’est pas recréé : la mise à jour suivante est
  refusée, et le point du jour le dit.
- Une intervention supprimée laisse son événement dans l’agenda.
- Arrêter la consigne laisse à l’agenda ce qu’il contient déjà.
- Les heures d’un événement sont des instants ; l’agenda les affiche sur le fuseau de son lecteur.

## Tests

- `test/calendar-hold.test.mjs` : ce qu’un événement contient, les trois requêtes, les hôtes du
  dernier saut, le branchement de la passe.
- `test/fixtures/company/connector-road.js` (dans `test/maintenance-register.test.mjs`) : la route
  entière, les déplacements, un refus, une réponse perdue, une annulation, la consigne reprise, le
  compte retiré, la copie d’équipe ; un appel construit pour un hôte qui n’est pas celui du
  connecteur est refusé avant tout envoi ; le compte rendu du passage est comparé à celui du dépôt
  (identique sous cinq fuseaux de la machine).
- `test/fixtures/company/gmao-operations.js` (dans `test/gmao-operations.test.mjs`) : ce qu’une
  réponse 401, 429 ou 503 laisse sur un message (état, cause, phrase, journal sous un nom), le
  renvoi, et la déclaration du responsable dans les deux sens.
- `test/maintenance-outbox.browser.test.mjs` : les raisons en français et en anglais sur la ligne
  du message, le renvoi et la déclaration sous un nom, les deux lignes du point du jour et la
  ligne du journal.
- `test/maintenance-calendar.browser.test.mjs` : la carte « Agenda » et les lignes du point du
  jour, en français et en anglais, sombre et clair.
