# GMAO : point du jour et revue par exception

Référence d’ingénierie. La page d’accueil de l’équipe maintenance n’est plus une liste à parcourir : c’est un point de situation. Les listes, le planning et les dossiers restent à un clic, comme preuves de ce que le point affirme.

## Principe

- Chaque ligne du point est un **compte produit par une requête fixe** (`src/main/db/repos/gmaoBrief.js`), accompagné des enregistrements comptés. Aucun modèle n’écrit ni ne calcule un chiffre ; l’écran (`CompanyMaintenanceBrief.vue`) ne fait que formuler la ligne dans la langue de l’utilisateur.
- Une ligne s’ouvre sur ses dossiers. Une décision qui revient au propriétaire se prend sur place.
- Le point se met à jour seul quand un import ou une revue a lieu ailleurs dans l’application.

## Sections

| Section | Lignes |
| --- | --- |
| À décider | propositions prêtes à confirmer (par groupe), actions préparées par les consignes (accusé de réception, créneau, date de visite), classement automatique proposé, demandes soumises par un client, messages client en attente d’accord, messages client non partis (à renvoyer) ou non confirmés par le fournisseur (à vérifier), chacun avec sa raison, interventions prêtes à facturer, demandes de pièces à arbitrer |
| À surveiller | écarts aux consignes permanentes, constats (voir plus bas), préventif en retard, demandes correctives sans créneau depuis plus de deux jours, interventions du jour, préventif des 30 prochains jours |
| Non classé | propositions que l’application n’a pas pu rattacher (avec la raison), documents illisibles |
| Arrivé | documents reçus, documents qui attendent l’analyse de l’équipe |
| Fait par l’équipe | interventions correctives et visites préventives classées depuis les documents, enregistrements classés automatiquement (annulables), actions menées sans consultation, clôtures, messages préparés |

**Période.** « Arrivé » et « Fait » couvrent la période depuis le dernier passage du propriétaire sur le point (`gmao_brief_views`), bornée entre 24 heures et 30 jours ; l’en-tête dit laquelle. Quitter le point enregistre le passage (`briefSeen`).

**Filtre client.** Filtré sur un client, le point ne compte que les interventions de ses sites. Les documents et propositions qui n’appartiennent à aucun client ne sont pas comptés, et l’écran le dit avec leur nombre (`hidden`).

## Revue par exception

`companyIntake.reviewGroups` regroupe les propositions en attente, tous imports confondus, par nature d’enregistrement, origine (lecteur ou modèle) et raison de blocage. `decideGroup` applique une seule décision à un groupe :

- la décision est explicite (`confirmed`) et porte sur le nombre que le propriétaire a vu (`expected`) : un groupe qui a changé entre-temps est refusé ;
- l’écran montre un échantillon de cinq propositions avec leur preuve, et n’active la confirmation qu’une fois l’échantillon déclaré vérifié ;
- les lignes bloquées ne se confirment jamais en groupe : elles se corrigent une par une, ou s’écartent ensemble ;
- chaque décision de groupe est tracée dans le journal d’audit (`intake.group`).

## Classement automatique, sur autorisation, annulable

La règle de `CMMS_CASEWORK.md` reste la règle par défaut : rien de ce qui attend une revue n’est appliqué avant la décision du propriétaire.

- Chaque décision est enregistrée sur la proposition (`decision` : confirmée telle quelle, corrigée, écartée, automatique, annulée).
- Quatre catégories peuvent être classées seules : fiches **clients, sites, équipements**, et **demandes d’intervention**. Après 20 confirmations de suite sans correction ni rejet, le point propose le classement automatique de la catégorie. Le propriétaire se nomme et confirme (`setAutonomy`, table `gmao_autonomy`, journal `intake.autonomy`). Les messages, achats, factures et tout ce qui part vers un client ne sont jamais concernés.
- Activé, une proposition de cette catégorie est appliquée sans revue si elle n’est ni bloquée, ni issue d’un import historique, ni sous le seuil de confiance (0,5). Elle apparaît dans « Fait par l’équipe ».
- Une demande d’intervention n’est classée seule que si les trois conditions tiennent : son message est arrivé par une **règle de tri du courrier** encore active du propriétaire ; la lecture atteint 0,7 ; elle est classée à l’état « signalée ». Un état plus avancé préparerait un avis au client : il attend donc toujours la revue. Les lignes d’un registre reconnu ne passent pas par ce circuit : le lecteur déterministe les classe déjà directement.
- `undoAction` annule un classement automatique : les enregistrements qu’il a créés sont supprimés, la proposition revient en revue, et **le classement automatique de la catégorie est désactivé**. C’est tout ou rien : si un enregistrement est déjà utilisé, l’annulation est refusée et il se corrige là où il se trouve.
- Pour une demande d’intervention, « déjà utilisée » veut dire : état changé, événement, créneau, message, avis client, devis, achat, facture, document, bon ou preuve terrain ajoutés depuis, ou tâche de suivi déjà prise par l’équipe. Intacte, elle part entière : l’intervention, sa tâche de planification, ses échéances et ses exceptions.

## Consignes permanentes

`Maintenance > Réglages > Consignes permanentes`. Une consigne est un code et un nombre entier (`src/shared/maintenancePolicies.js`) : prise en compte sous N heures, créneau sous N jours, préventif dans le mois de l’échéance, client prévenu N jours avant la visite ; pour tous les clients ou pour un seul.

- Le propriétaire peut l’écrire en une phrase (français ou anglais). `parsePolicy` la lit par motifs fixes et **ne devine pas** : non reconnue, la règle se choisit dans la liste.
- La règle est relue à l’écran sous la forme de sa propre phrase, construite à partir du code et du nombre ; elle n’est enregistrée qu’après confirmation nommée (`gmao.policy` au journal).
- Une consigne **signale** les interventions qui s’en écartent (`policy_breach`, avec les dossiers). Aucun modèle ne l’interprète.
- Si le propriétaire le lui demande, elle **prépare aussi l’action** à décider dans le point : voir [Consignes qui agissent](CMMS_ACTIONS.md).

## Tri du courrier

`Réglages > Tri du courrier`, table `company_mail_routes`, `src/shared/mailRouting.js`. Les règles sont essayées dans l’ordre et la première qui correspond décide : expéditeur, domaine, destinataire, objet contenant, dossier. Comparaison de texte exacte sur l’enveloppe, jamais sur le contenu. Issue : importer (type de document, travail en cours ou historique) ou ne pas importer.

- « Ne pas importer » exige une confirmation : le message n’est ni stocké ni lu, seul le nombre de messages écartés est inscrit au journal.
- Sans règle, tout message est importé comme avant. Le relevé de la boîte reste en lecture seule.

## Constats

`src/main/db/repos/gmaoNotices.js` compare les enregistrements entre eux, par requêtes fixes, et nomme les dossiers concernés :

| Constat | Ce qui est comparé |
| --- | --- |
| Dossier ouvert alors que le bon signé est classé | signature présente d’une personne autre que le technicien, sur un dossier non clôturé |
| Constat sans suite | équipement laissé dégradé ou hors service sur un dossier clôturé, sans intervention de suite |
| Demandes probablement en double | même numéro de demande client, ou même site, même nature et même intitulé, sur des dossiers ouverts |
| Contrat échu ou à échéance sous 60 jours | date de fin du contrat |
| Client sans coordonnées, site sans client | fiches incomplètes avec du travail ouvert |

« Préparer la suite » crée une intervention corrective en attente (`backlog`, aucune horloge contractuelle), une seule fois par constat ; le client n’est pas informé.

### Ce que l’historique montre

Trois constats lisent l’historique par des règles fixes (`src/shared/maintenanceHistory.js`), sans
modèle et sans prédiction ; chacun cite ses dossiers et porte une étape suivante déjà préparée :

- **Pannes à répétition** : trois demandes correctives sur le même équipement en 180 jours, ou cinq
  sur un site sans équipement désigné. Étape : « Confier l’analyse à l’équipe », qui pré-remplit une
  consigne relue avant envoi.
- **Délai contractuel proche** : demande ouverte dont le délai tombe sous 48 h, sans visite prévue
  avant. Étape : fixer le créneau proposé par les règles de créneau, s’il reste un jour ouvré avant
  l’échéance ; sinon l’écran le dit. Le client n’est pas informé par ce geste.
- **Prises en compte tardives** : un client pour lequel au moins trois demandes, et la moitié de ses
  demandes sur 90 jours, ont été prises en compte après le délai de **la consigne du responsable**.
  Sans consigne, il n’y a pas de retard à mesurer et rien n’est signalé. Étape : faire préparer les
  accusés par cette consigne (chacun attend ensuite l’accord).

Les seuils sont des constantes du module ; ils ne sont pas réglables à l’écran.

## Brouillon de compte-rendu

Dans un dossier, « Rédiger le compte-rendu » (`draftReport`) assemble, dans un ordre fixe et mot pour mot, ce qui est consigné : passages, état laissé de chaque équipement, pièces, fluides, points bloquants, signatures. Rien n’est inventé, rien n’est envoyé. Un compte rendu de terrain classé (ou une archive) y est lu comme les autres enregistrements ; l’estimation du technicien (heures, pièces à prévoir) n’y figure pas : elle sert au devis.

« Enregistrer dans le dossier » (`saveReportDraft`) le range parmi les documents du dossier :

- catégorie `report_draft`, état `draft`, fichier texte dans le stockage local, empreinte SHA-256 ;
- `metadata.revision`, `metadata.supersedes` (la révision remplacée) et `metadata.sourceRecordIds` (les enregistrements dont le texte est tiré) ; chaque enregistrement est inscrit au journal (`gmao.reportDraft`) ;
- un texte identique à la dernière révision n’en crée pas de nouvelle ;
- un brouillon n’est **jamais** proposé comme preuve terrain, devis, commande ou pièce transmise aux achats, et n’est joint à aucun message : il est listé à part dans le dossier. Il ne part jamais tel quel chez un client.

« Produire le compte-rendu (PDF) » (`produceReport`), sur la dernière révision enregistrée, imprime ce texte mot pour mot dans un document A4 (`src/shared/interventionReport.js` : entreprise, client, site, numéro, révision ; aucun prix, aucune ressource distante, aucun script) et le range parmi les documents du dossier :

- catégorie `intervention_report`, `metadata.fromDraft` et `metadata.revision` ; journal `gmao.reportDocument` ;
- une révision ne donne qu’un document : le produire deux fois rend le même ;
- si le dossier a changé depuis l’enregistrement du brouillon, la production est refusée : il faut enregistrer le brouillon de nouveau, donc le relire ;
- rien n’est envoyé. Le document se joint ensuite à un message comme toute autre pièce du dossier, et ce message attend sa validation.

## Questions

Une question devient la description d’une requête sur un schéma fixe
(`src/shared/maintenanceQueries.js`) : un type d’enregistrement (interventions, devis, factures,
pièces et commandes, contrats, équipements), un état, des filtres (client, site, équipement,
fournisseur…), une période, un regroupement, et un compte ou la somme d’un montant enregistré.

- La description vient de motifs de mots (sans modèle) ou, si ces motifs ne lisent pas la question,
  d’un modèle de texte chargé. Le modèle reçoit le schéma, la date du jour et la question : aucun
  enregistrement, aucun nom, aucun chiffre de l’entreprise.
- Dans tous les cas la description est validée par du code fixe contre le schéma et contre les noms
  de l’entreprise, puis exécutée par du code fixe. Le modèle n’écrit jamais de SQL et ne donne jamais
  de nombre : tout champ ajouté à côté de la description est ignoré.
- Le chiffre affiché est le compte ou la somme des enregistrements cités avec lui ; un regroupement
  additionne aux mêmes totaux. L’écran relit ce qui a été compris à partir de la requête validée.
- Une question hors schéma, un nom inconnu ou ambigu sont refusés avec leur raison, sans chiffre.
  « Ce n’est pas ma question » redemande la lecture au modèle chargé.
- Les questions simples sur les interventions (nature, état, période, client, site) restent lues par
  `src/shared/maintenanceQuestions.js`.

Limites : les montants sont affichés en euros comme dans le reste de l’écran ; les heures passées
ne sont pas un montant enregistré et ne peuvent pas être additionnées ; la traduction par un modèle
réel n’a pas été rejouée dans l’application, seule sa validation l’est par les tests.

## Point rédigé et résumé du matin

En tête du point, quelques phrases résument les lignes. Le texte de base est composé par du code à
partir des lignes les plus pressantes, et s’affiche tout de suite. Un modèle de texte local peut
ensuite le rédiger (`src/shared/maintenanceSummary.js`) : il reçoit les lignes telles qu’elles sont
à l’écran (un compte et une phrase), aucun enregistrement. Son texte ne remplace le texte de base
que si le contrôle fixe passe : chaque nombre est le compte d’une ligne, dans une phrase qui parle
de cette ligne, et aucun nom, date ou référence étranger aux lignes n’apparaît. Sinon il est écarté
et l’écran le dit. Avec un modèle distant configuré, rien n’est envoyé sans clic sur « Rédiger avec
le modèle ». Limite connue du contrôle : un nombre écrit en toutes lettres n’est pas vu.

Le résumé du matin (`src/main/gmao/morningDigest.js`) est une notification de cet ordinateur, une
fois par jour à partir de 7 h, pour une équipe dont le responsable l’a activé dans les réglages. Il
est désactivé par défaut. Son texte est fixe : le nom de l’équipe, le nombre de décisions en attente
et le nombre de points à surveiller, comptés comme dans le titre du point. Aucun client, site ou
intitulé n’est transmis au système d’exploitation, et rien n’est envoyé ailleurs. Il ne part pas
quand rien n’attend, ni quand la fenêtre de l’application est déjà au premier plan.

## Semaine proposée

Le point du jour propose la semaine à venir (lundi à vendredi suivants) pour le travail ouvert sans
créneau : demandes correctives, et visites préventives dont l’échéance tombe avant la fin de cette
semaine. La mise en place est faite par des règles fixes (`src/shared/maintenanceWeek.js`) :

- journée de 8 h à 17 h, pause de 12 h à 13 h, et entre deux sites différents le trajet estimé
  (voir « Trajets entre sites » ci-dessous) ;
- un technicien est libre quand aucune de ses visites planifiées ne chevauche et qu’aucune
  absence n’est enregistrée pour ce moment (voir « Disponibilité des techniciens ») ;
- le correctif passe d’abord, par priorité puis délai contractuel, au plus tôt ; le préventif est
  réparti sur les jours les moins chargés ; un jour qui amène déjà le même technicien sur le même
  site est préféré, puis un jour qui le laisse près d’une de ses visites ; un travail déjà attribué
  reste à son technicien ;
- ce qui ne tient pas est listé avec sa raison, jamais forcé.

### Disponibilité des techniciens

Le responsable enregistre, par son nom, les absences datées (un jour, une période, une demi-journée)
et les jours non travaillés chaque semaine (`gmao_technician_absences`, migration 0041 ;
`src/shared/technicianAvailability.js`, `src/main/db/repos/gmaoAvailability.js` ; écran
`CompanyTechnicianAvailability.vue`). Rien n’est deviné : sans entrée, chacun est disponible.

- La semaine proposée laisse ces moments libres et affiche les absents de chaque jour. Un travail
  attribué à un absent attend son retour ; il n’est pas donné à quelqu’un d’autre. S’il est absent
  toute la semaine, la raison affichée est celle-là (`technician_away`), pas le manque de place.
- Accepter une semaine modifiée à la main applique la même règle : un jour d’absence est refusé
  (`away`) et rien n’est écrit.
- Les créneaux proposés aux clients sautent les jours où le technicien attribué est absent (ou,
  sans attribution, les jours où personne n’est là), et indiquent le trajet estimé depuis la
  visite la plus proche ce jour-là quand les positions des sites sont connues.
- La note d’une absence reste sur l’appareil ; le journal garde qui, pour qui et quand, pas la
  raison.

Non géré : horaires individuels. Un créneau proposé au client reste à 9 h : une absence le matin
écarte le jour entier pour ce créneau. Les horaires de l’équipe et l’astreinte (ci-dessous) servent
à lire les délais, pas à proposer les créneaux.

### Horaires et astreinte

Un délai contractuel compte toutes les heures, nuits et dimanches compris ; l’équipe ne travaille
pas toutes les heures. Le propriétaire saisit, dans « Horaires et astreinte » sous le point du
jour :

- les horaires de l’équipe : jours travaillés, ouverture et fermeture (ou « jour et nuit »), et les
  jours fermés (fériés, fermeture) ;
- l’astreinte : un nom et une période. Le téléphone et le site restent facultatifs, dans les
  réglages.

Chaque saisie se fait sous son nom et le journal la garde (`gmao.dutyHours`, `gmao.onCall`). Toutes
les heures sont à l’horloge de l’équipe (le fuseau de son contrat, sinon celui de l’entreprise),
nommée à l’écran quand l’appareil en lit une autre.

Chaque délai d’une intervention (début d’intervention, remise en service) est ensuite lu par règles
fixes (`src/shared/dutyHours.js`), au moment qui le décide :

| Délai | Lu au moment | Qui était de service |
| --- | --- | --- |
| Tenu | où le travail a été fait | l’équipe dans ses horaires, sinon la personne d’astreinte |
| Dépassé | de son échéance | idem |
| En cours | de maintenant à son échéance | quiconque est de service d’ici là |

Hors des horaires et sans astreinte saisie, la lecture est « personne de service » : un travail fait
à temps à une heure où personne n’est saisi ne se lit pas « tenu » tant que la période n’est pas
saisie. Tant que les horaires ne sont pas saisis, rien n’est lu contre eux : le délai reste tenu ou
dépassé comme avant, et le point du jour demande les horaires.

La lecture figure sur l’intervention, sous son état. Le point du jour n’en dit que les exceptions :
les délais qui arrivent à échéance sans personne de service (avant qu’ils passent), les délais
dépassés sur une intervention encore ouverte, avec qui était de service, et l’absence d’horaires.

Non géré : horaires différents selon le jour, pause de midi, jours fériés connus d’avance (ils se
saisissent comme jours fermés).

### Trajets entre sites

Le trajet est estimé sur l’ordinateur (`src/shared/siteTravel.js`), à partir de ce que le
responsable a saisi dans la fiche du site. Aucune adresse n’est envoyée à un service extérieur.

| Ce qui est connu des deux sites | Estimation |
| --- | --- |
| Une position (latitude, longitude) | distance à vol d’oiseau × 1,3, à 40 km/h, arrondie aux 5 minutes, 10 minutes au moins |
| Un code postal | même code : 15 min ; mêmes deux premiers caractères : 30 min ; sinon 60 min |
| Rien, ou une position d’un côté et un code postal de l’autre | 30 minutes |

C’est une estimation pour répartir une semaine, pas un itinéraire : elle ne connaît ni les routes
ni la circulation. L’écran indique combien de sites de la semaine n’ont ni code postal ni
position. Une visite placée à 15 minutes ou moins d’une autre porte la raison « proche d’une
visite ce jour-là ». Le géocodage d’une adresse par un service extérieur n’existe pas dans
l’application : il enverrait l’adresse d’un client hors de l’ordinateur, et reste une décision
du responsable.

Le responsable accepte la semaine telle quelle, change un jour ou un technicien, retire une ligne,
ou refuse. Ses changements sont replacés par les mêmes règles dans le processus principal ; si une
ligne ne tient pas, rien n’est écrit et la raison revient. Accepter ne fait que fixer créneaux et
techniciens dans le planning (`gmaoWeek.accept`, journalisé) : rien n’est envoyé. Prévenir un client
d’une date reste l’affaire des consignes permanentes et de leurs accords
([CMMS_ACTIONS.md](CMMS_ACTIONS.md)). Une semaine acceptée s’annule : les créneaux non modifiés
depuis sont retirés, les autres restent. Une semaine refusée n’est plus proposée.

Aucun modèle ne choisit un jour, une heure ou un technicien. L’explication des arbitrages par un
modèle n’est pas faite : chaque ligne porte ses raisons, lues dans les règles.

## Mises en page apprises

Un onglet de registre que rien ne reconnaît est présenté dans l’import : le propriétaire indique le rôle de l’onglet et la colonne de chaque information (au moins le lieu, et la demande, le travail ou l’état). La mise en page est retenue par sa ligne d’en-têtes (`gmao_sheet_layouts`) ; le fichier est relu aussitôt, et les classeurs suivants du même modèle sont lus sans question. `Réglages > Mises en page apprises` permet de l’oublier.

## Point du client

La page du client (voir [vue client](CMMS_CLIENT_VIEW.md)) commence par son propre point : en attente de sa part, en retard, prévu sous 30 jours, en cours, terminé depuis 30 jours, avec le détail correctif / préventif. `clientBrief` le calcule **à partir de la vue à liste fermée et de rien d’autre** : aucune phrase lue par un client ne peut donc porter un prix, un nom d’intervenant, une note interne ou le travail d’un autre client. Règles fixes, aucun modèle, aucun calcul par requête distante au-delà de la vue elle-même. Sur un lien où le responsable l’a ouvert, le client peut aussi soumettre une demande, qui attend la décision du propriétaire.

## Premiers pas

Une équipe sans intervention voit, au-dessus du point du jour, quatre étapes (`CompanyMaintenanceFirstRun.vue`, règle dans `src/shared/maintenanceFirstRun.js`, lecture dans `src/main/db/repos/gmaoFirstRun.js`) :

1. apporter le registre (l’import habituel) ;
2. dire une fois ce que veulent dire les colonnes, seulement si un onglet n’a pas été reconnu ;
3. relier la boîte des demandes ;
4. ouvrir un premier lien client.

- Une étape est faite quand les enregistrements le disent (interventions ou sites, onglets non reconnus des douze derniers imports, boîte active, lien client) : aucune case à cocher.
- Chaque étape se passe et se reprend ; le guide se masque. Rien d’autre n’en dépend : tout l’écran fonctionne sans lui. Seuls les étapes passées et le masquage sont conservés (`gmao_first_run`, migration 0042).
- Le guide disparaît de lui-même quand tout est fait ou passé. Une équipe qui avait déjà des interventions lors de la mise à jour ne le voit pas.
- `CMMS_WALK_SHOT=<dossier> npx electron test/cmms-walk-electron.mjs` en garde deux images (large et étroite).

## Volume

`test/fixtures/company/volume.js` monte une année synthétique (12 clients, 40 sites, 320 équipements, 1 000 interventions et leurs enregistrements) et mesure ce qu’un responsable ouvre chaque jour : instantané du tableau, point du jour (tous clients et un client), semaine proposée, dossiers, recherche, vue client, question, premiers pas, brouillon de compte-rendu, état de processus des lignes affichées. Chaque mesure a un budget ; le dépasser fait échouer le test.

- Mesuré sur un portable, à 1 000 interventions : point du jour ≈ 50 ms, instantané ≈ 25 ms, semaine proposée ≈ 30 ms, le reste sous 20 ms. À 5 000 : point du jour ≈ 250 ms.
- Ce contrôle a trouvé un seul point lent : la semaine proposée recalculait le trajet vers chaque visite du jour à chaque quart d’heure essayé (≈ 140 ms à 1 000, ≈ 780 ms à 5 000). Il est calculé une fois par jour et par technicien essayé.
- Non mesuré : le rendu des écrans dans la fenêtre (les tableaux sont bornés à 30 lignes, la liste « À planifier » ne l’est pas), la file d’import avec des centaines de fichiers, le journal d’audit, la recherche par le sens.
- `VOLUME_REPORT=1`, `VOLUME_PROFILE=1`, `VOLUME_ORDERS=5000` : voir l’en-tête du fichier.

## Limites actuelles

- Le classement automatique couvre les fiches clients, sites et équipements, et les demandes d’intervention arrivées par une règle de tri du courrier ; pas les demandes déposées en fichier.
- Les consignes sont quatre règles fixes.
- Les questions suivent un schéma fixe (voir « Questions ») : interventions, devis, factures, pièces et commandes, contrats, équipements. Les heures passées ne s’additionnent pas, et la lecture d’une question par un modèle réel n’a pas été rejouée dans l’application.
- Le compte-rendu produit reprend le brouillon enregistré sans mise en forme propre à un client (pas de logo, pas de photos) ; il existe en français et en anglais.
- Les absences, les horaires de l’équipe, ses jours fermés et l’astreinte sont saisis à la main ; les horaires individuels ne sont pas gérés, et les jours fériés ne sont pas connus d’avance.
- L’ordre des règles de courrier se change en les montant une à une.

## Implémentation et tests

- Migration `0032_gmao_ai_native.sql`.
- `src/main/db/repos/gmaoBrief.js` (`brief`, `markSeen`), `gmaoAutomation.js` (consignes, règles de courrier, mises en page), `gmaoNotices.js` (constats, suite, brouillon, questions), `companyIntake.js` (`reviewGroups`, `decideGroup`, `autonomy`, `setAutonomy`, `undoAction`). Ces écritures appartiennent au propriétaire : aucune n’est une action d’agent (`src/shared/companyOperations.js`).
- Écrans : `CompanyMaintenanceBrief.vue`, `CompanyMaintenanceAutomation.vue`, `CompanyRegisterLayout.vue`.
- `test/fixtures/company/maintenance-brief.js` : les chiffres viennent des enregistrements et les portent ; un client ne voit que son travail, y compris dans le texte généré ; rien n’est écrit avant la décision ; une décision de groupe exige la confirmation et le compte affiché.
- `test/fixtures/company/maintenance-automation.js` : rien n’est classé seul avant l’autorisation ; un classement automatique s’annule et l’annulation retire l’autorisation ; une consigne signale exactement ce que dit sa phrase ; une règle de courrier écarte ou oriente selon l’enveloppe ; une mise en page apprise relit le classeur suivant.
- Horaires et astreinte : migration `0057_gmao_duty_hours.sql`, `src/shared/dutyHours.js`, `src/main/db/repos/gmaoDuty.js`, `CompanyDutyHours.vue`, `DeadlineReading.vue`. `test/duty-hours.test.mjs` : la règle dans quatre fuseaux, de part et d’autre d’un changement d’heure ; `test/maintenance-duty.test.mjs` : saisies nommées et journalisées, lignes du point du jour ; `test/maintenance-duty.browser.test.mjs` : la même lecture depuis trois fuseaux, la saisie à l’horloge de l’équipe, le point du jour en français et en anglais.
- `test/fixtures/company/maintenance-notices.js` : les constats nomment leurs dossiers ; le brouillon cite les enregistrements ; les réponses citent les dossiers comptés ; une demande client attend le propriétaire.

## Confier une tâche à l’équipe

La zone de saisie du point du jour accepte une question ou une consigne. « Confier à l’équipe »
transforme la consigne en une tâche pour un rôle de l’équipe :

- le texte de la tâche est celui du responsable, mot pour mot ; rien n’y est ajouté ;
- le rôle est lu dans les mots par des motifs fixes (`src/shared/maintenanceCommands.js`), parmi les
  rôles que l’équipe possède ; il est affiché avant l’envoi et peut être changé. Si aucun motif ne
  correspond, l’écran le dit et propose la planification ;
- la tâche est créée par le chemin existant (`createIssue`) avec l’étiquette `brief:command` et
  exécutée par la boucle de tâches de l’équipe. Il n’existe pas de second chemin d’exécution : les
  mêmes outils, les mêmes validations et le même journal s’appliquent.

Le bloc « Confié à l’équipe » suit ces tâches jusqu’à leur règlement : étapes, question posée par
l’équipe (réponse sur place), validation attendue (lien vers les validations), résumé de fin. Une
tâche qui attend le responsable compte parmi les décisions du titre. Une équipe en pause garde la
tâche en file et l’écran l’indique.

Limite connue : le suivi est vérifié par tests unitaires et dans un navigateur avec des tâches
simulées ; l’exécution d’une consigne par un modèle chargé n’a pas été rejouée dans l’application.

## Depuis le terrain

Sous le point du jour, la carte « Depuis le terrain » prend deux captures. Les deux passent par
la file d’import ordinaire et finissent en une proposition à relire ; aucune ne se classe seule,
même si le classement automatique des équipements est activé.

- **Photo de plaque.** L’auteur choisit le site et le type d’équipement ; la photo est lue par le
  modèle de vision local (`/vision/ocr`). Des règles fixes lisent les lignes étiquetées (marque,
  modèle, numéro de série). Si aucune étiquette n’est lisible, un modèle de langage peut être
  interrogé une fois ; une valeur absente du texte de la photo est écartée dans le processus
  principal. Sans numéro de série, rien n’est proposé et la source le dit. La photo reste le
  fichier original de la proposition. Si le modèle de vision n’est pas sur l’appareil, il est
  listé comme téléchargement requis.
- **Note de technicien.** L’auteur choisit l’intervention, le jour et le technicien ; ces trois
  faits ne viennent jamais de la note ni d’un modèle. La note est gardée telle quelle comme
  fichier original. Des règles fixes lisent un créneau écrit « 9h-11h30 » et les masses de fluide
  écrites « 2 kg de R32 ». Un modèle peut ajouter les pièces et les blocages, uniquement s’ils
  figurent mot pour mot dans la note avec leur quantité. Sans modèle, la lecture fixe suffit.

La dictée vocale n’existe pas : aucun point d’accès local de transcription de la parole n’est
fourni par le service de médias. Code : `src/shared/fieldCapture.js`,
`src/components/company/CompanyFieldCapture.vue` ; tests : `test/field-capture.test.mjs`,
`test/fixtures/company/field-capture.js`.

## Du constat au devis

Un constat classé qui appelle des travaux (défaut constaté, ou équipement laissé dégradé ou hors
service, avec la suite à donner écrite par le technicien) sur un dossier ouvert et sans devis
apparaît dans « À décider » comme devis à préparer (`src/main/db/repos/gmaoQuoteDrafts.js`). La
ligne cite le constat et dit d’où il vient : son jour, son technicien, l’enregistrement classé.
Elle ne porte aucun montant, car aucun n’est au dossier : « Préparer le devis » ouvre le devis
ordinaire de ce dossier, chiffré selon les règles tarifaires de ce client, et le devis reste un
brouillon jusqu’à son envoi par le propriétaire. Écarter un constat est une décision nommée ; un
constat plus récent sur le même dossier repose la question. Seuls les enregistrements classés
comptent : un compte rendu encore en relecture ne propose rien.

Quand un client donne son accord sur un devis depuis sa page (voir
[vue client](CMMS_CLIENT_VIEW.md#accord-du-client-sur-un-devis)), l’accord apparaît dans « À
décider » avec le nom saisi, la date et le montant vu. Le devis n’est accepté que lorsque le
propriétaire accepte cet accord.
