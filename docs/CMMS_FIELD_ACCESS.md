# GMAO : accès terrain des techniciens

Référence d’ingénierie. Un technicien reçoit un lien révocable. Sur son téléphone, il y voit les
interventions ouvertes qui lui sont attribuées et renvoie un compte rendu de visite (temps sur
site, travaux, contrôles de la gamme, état et mesures des équipements, pièces, fluide, photos,
signature du représentant du site) ou la photo d’une plaque signalétique. À la réception,
l’appareil contrôle le compte rendu contre ce que l’intervention demande : complet, il est classé
sans que personne le lise ; incomplet, il attend le propriétaire avec ce qui lui manque.

## Ce que c’est, et ce que ce n’est pas

| | Page client (`/c/…`) | Page technicien (`/t/…`) |
| --- | --- | --- |
| Sens | lecture, plus une demande saisie si le propriétaire l’a permis | lecture et écriture |
| Scripts | aucun | un script fixe et un worker, même origine uniquement |
| Politique de contenu | `default-src 'none'`, formulaires vers soi | `script-src 'self'`, `connect-src 'self'`, aucun envoi de formulaire |
| Liens | `gmao_client_links` | `gmao_technician_links` |
| Périmètre | la vue fermée d’un client | les interventions ouvertes dont le technicien est celui du lien |

Les deux sont servies par le même écouteur local (`src/main/gmao/clientPortalServer.js`), qui ne
tourne que lorsqu’un lien de l’un ou l’autre type est utilisable et n’est joignable de l’extérieur
que par le tunnel ou le reverse proxy du propriétaire. Les deux sortes de secret ne sont pas
interchangeables.

## Règles tenues

- **Ouvrir un accès est une décision du propriétaire** : un technicien nommé, un responsable nommé,
  une confirmation explicite, de 1 à 366 jours. Le secret fait 256 bits et n’est affiché qu’une
  fois ; seul son SHA-256 est conservé. La révocation est immédiate ; un lien inconnu, expiré ou
  révoqué répond de la même façon.
- **Le périmètre est vérifié à chaque requête**, sur les enregistrements : réattribuer ou clôturer
  une intervention la ferme aussitôt au lien. Une intervention ne porte ni prix, ni contrat, ni
  travail d’un autre technicien. Seule exception, et dans un seul sens : le compte rendu d’une
  visite faite quand l’intervention était encore la sienne est reçu, pour la lecture du
  propriétaire (« Arrivé après que le bureau a bougé »).
- **Le lieu d’un envoi vient du lien et des enregistrements**, jamais de ce que dit le téléphone :
  technicien, intervention et site sont fixés par l’appareil.
- **Tout envoi est une entrée non fiable** : JSON seulement, 12 Mo au plus, chaque champ borné et
  typé (`src/shared/fieldReport.js`), six photos au plus, JPEG ou PNG vérifiés sur leurs premiers
  octets, 2,5 Mo chacune, 40 envois par heure et 30 requêtes par minute et par lien.
- **Un envoi devient un original et une proposition** : le compte rendu est conservé en fichier
  texte, ses photos en blobs, et une proposition `maintenance_document` est créée. Classée (par le
  code quand le compte rendu est complet, par le propriétaire sinon : voir « Contrôle à la
  réception »), la visite, les pièces, le fluide et les signatures rejoignent le dossier sous le
  modèle de révision du casework, et les photos deviennent des documents de l’intervention. Une
  photo de plaque est mise en file de lecture et propose un équipement sur le site de
  l’intervention.
- **Rien de ce qu’un technicien envoie n’atteint un client ni ne touche à l’argent** : ni
  changement d’état, ni message, ni devis, ni facture, que le compte rendu soit classé par le code
  ou par le propriétaire. La réception est tracée au journal.

## Un lien, un téléphone

Un lien appartient au premier téléphone qui s’en sert.

- Sur un lien sans téléphone, un échange (liste des interventions, envoi, question sur la
  documentation) qui ne présente pas de secret reçoit **le secret et rien d’autre** : réponse `428`,
  en-tête `X-Link-Phone: new`, aucune intervention, aucune recherche, et le corps d’un envoi n’est
  pas lu. Le secret est tiré par l’appareil et remis dans un cookie `HttpOnly`, `SameSite=Lax`,
  limité au chemin du lien, `Secure` derrière un tunnel HTTPS. Seul son SHA-256 est conservé
  (`device_hash`, migration 0040).
- La page refait aussitôt la même requête, cette fois avec le cookie : c’est cette requête qui
  prend le lien, et elle seule est servie. Les données et les envois ne passent donc jamais que
  par le téléphone qui tient le lien. Un appareil qui ne renvoie jamais le secret (un script, un
  navigateur qui refuse les cookies) n’obtient rien, aussi souvent qu’il demande, et le lien reste
  « Pas encore de téléphone ».
- Une réponse perdue en route ne prend rien : le téléphone redemande, autant de fois qu’il faut.
  Un rechargement immédiat n’est pas compté comme un autre appareil.
- Deux téléphones qui ont chacun reçu un secret : le premier qui renvoie le sien a le lien ;
  l’autre reçoit la réponse d’un lien inconnu.
- La page envoie ses échanges l’un après l’autre : deux échanges partis ensemble avant que le
  téléphone ait son secret en recevraient chacun un, et le second serait pris pour un autre appareil.
- Un navigateur qui ne garde pas le cookie reçoit `428` une seconde fois : la page s’arrête là et
  l’écrit (« Ce navigateur refuse les cookies… », dans les sept langues), sans redemander en
  boucle. Les envois en attente restent sur le téléphone.
- Un envoi mis en file hors réseau et répondu `428` (cookie effacé, lien libéré) n’est ni perdu ni
  refusé : il reste en attente et part à la répétition.
- `Lax` et non `Strict` : le technicien ouvre le lien depuis un courriel ou une messagerie, et
  cette navigation venue d’un autre site doit porter le cookie, sinon son propre téléphone serait
  refusé. Les envois (`POST`) ne partent jamais avec lui depuis un autre site.
- Afficher la page ne prend pas le lien : l’aperçu d’une messagerie ne doit pas le prendre.
- Une fois le lien pris, tout autre appareil reçoit la réponse d’un lien inconnu, octet pour octet.
  Les tentatives sont comptées sur le lien, signalées en tête du panneau pendant un jour et notées
  au journal une fois par jour (`gmao.technicianLink.otherDevice`).
- « Libérer ce lien » est l’acte nommé du responsable, tracé (`gmao.technicianLink.release`) : le
  prochain téléphone prend le lien. Un téléphone qui avait déjà son secret le garde : s’il revient
  le premier, ses envois en attente partent. Si un autre téléphone passe avant lui, ses envois
  restent sur lui et ne partent plus.
- Un lien ouvert avant ce changement n’a pas de téléphone : il prend le prochain qui s’en sert.

Ce que cela coûte : navigation privée, données du site effacées, changement de navigateur ou de
téléphone ferment le lien jusqu’à sa libération. Ce que cela n’empêche pas : la copie du cookie
avec le lien, ou une messagerie dont l’aperçu exécute les scripts de la page.

## La documentation de la machine, sur place

Sur une intervention qui porte un équipement, le technicien peut poser une question : il reçoit
des passages des documents importés par le bureau pour ce modèle, chacun avec son document et sa
page, reproduits tels quels. Rien n’est rédigé. Le fichier reste sur l’appareil du bureau, la
question part en `POST` (pas dans l’adresse), et il faut du réseau. Une intervention d’un autre
technicien répond `not_assigned`.

## Contrôle à la réception

Un compte rendu complet n’a pas besoin d’être lu par le propriétaire ; seules les exceptions lui
arrivent. Le contrôle est du code (`fieldReportCheck`, `src/shared/fieldReport.js`), fait par
l’appareil au moment où il reçoit l’envoi (`submit`, `src/main/db/repos/gmaoTechnicianLinks.js`).
Il porte sur les trois choses que la clôture d’une intervention demande (`validateCompletion`,
`src/services/company/gmaoDomain.js`) :

| Ce qui est demandé | Tenu quand | Sinon, il manque |
| --- | --- | --- |
| Le compte rendu | les travaux réalisés sont écrits (trois caractères au moins) | `report` |
| La photo, quand le contrat en demande une | la gamme de l’intervention liste `photo` dans ses preuves (`gmao_maintenance_plans.evidence_requirements`) et une photo au moins accompagne l’envoi ; une intervention sans gamme n’en demande pas | `photo` |
| L’acceptation | le représentant du site est nommé et sa signature tracée accompagne l’envoi | `acceptance` |

Il porte aussi sur ses heures, au regard des deux instants que l’appareil connaît avec certitude :

| Ce qui est vérifié | Tenu quand | Sinon |
| --- | --- | --- |
| La visite est terminée quand son compte rendu arrive | l’heure de départ ne dépasse pas la réception de plus de 30 minutes | `visit_ahead` |
| La visite n’est pas datée d’avant son intervention | le jour de la visite n’est pas antérieur au jour d’ouverture de l’intervention | `visit_early` |

Les heures sont lues sur l’horloge où elles ont été tapées : celle du téléphone quand il en nomme
une, sinon celle des sites. Les 30 minutes couvrent l’écart entre deux horloges et le compte rendu
écrit en partant ; une erreur de jour ou de demi-journée se compte en heures. Un compte rendu dont
les heures ne tiennent pas est gardé, n’est pas classé, et remonte sous « À décider »
(`field_reports_times`, « dont les heures sont à vérifier ») avec la phrase qui dit pourquoi. La
page du technicien refuse déjà, avant tout envoi, un départ plus tard que maintenant.

- **Complet** : la proposition est classée aussitôt, sans lecture, avec la décision
  `complete_report`. Le journal dit `gmao.fieldEntry.filed` ; le point du jour le rapporte sous
  « Fait par l’équipe » (`field_reports_filed`) et ne demande rien.
- **Incomplet** : rien n’est classé. Le journal dit `gmao.fieldEntry.received` avec ce qui manque ;
  le point du jour le remonte sous « À décider » (`field_reports_incomplete`), nommé par son
  intervention, avec ce qui lui manque. Le propriétaire le lit, puis le classe tel quel ou demande
  au technicien ce qui manque.
- **Jamais contrôlé** (un compte rendu reçu avant ce contrôle, une saisie depuis une fenêtre) : il
  attend d’être lu, comme avant (`field_reports_to_read`).
- **Seul l’appareil dit qu’un compte rendu a été contrôlé.** Ce que le téléphone dit de la photo
  demandée n’est pas lu : la gamme est un enregistrement de l’appareil. Une saisie venue d’une
  fenêtre ne peut pas se dire contrôlée. Ce qui manque est recalculé à chaque lecture depuis le
  compte rendu et ses fichiers ; une liste enregistrée n’est jamais crue.
- **Reçu une fois, classé une fois** : un envoi répété (réponse perdue, renvoi automatique) porte
  la même clé et reçoit `duplicate` ; ni seconde proposition, ni second classement.
- **Si le classement échoue** (le dossier a changé entre-temps), le compte rendu attend le
  propriétaire avec la raison, comme tout import.
- **Ce que le contrôle ne regarde pas** : les points de la gamme laissés non cochés, la valeur des
  mesures, le jour de la visite au regard du jour prévu, les six points de l’attestation laissés
  vides (voir plus bas). Un constat de panne dans un compte rendu
  complet est classé avec lui et demande son devis dans le point du jour (« Du constat au devis »).
- **Le téléphone apprend ce qui manque à son propre compte rendu, et rien d’autre** : voir
  « Ce qui manque, dit sur place ». Il n’apprend pas si le compte rendu a été classé.
- **Revenir en arrière** : un compte rendu classé par le code est le même enregistrement que celui
  que le propriétaire aurait classé ; il se corrige dans le dossier, ou se retire en supprimant
  son import dans les documents entrants. Pour revenir à la lecture systématique, retirer la
  branche `complete` de `finishChunk` (`src/main/db/repos/companyIntake.js`).

## Ce qui manque, dit sur place

Le technicien apprend ce qui manque avant de quitter le site, là où il peut encore prendre la photo
ou faire signer, et sans réseau.

- **La liste des interventions dit ce que la gamme demande** (`asks`, aujourd’hui `photo` ou rien).
  Le téléphone la garde avec la liste.
- **Avant l’envoi, la page applique la règle de l’appareil** (`fieldReportCheck`) : ce qui a été
  fait, la photo quand la gamme la demande, la signature du site nommée et tracée. S’il manque
  quelque chose, elle le dit une fois, dans les mots que lit le bureau (« Il manque : la photo
  demandée par son plan de maintenance, la signature du site. »), et la note suit le formulaire :
  une fois la signature tracée, elle ne nomme plus que la photo ; plus rien ne manque, elle
  disparaît. Le technicien complète, ou envoie tel quel (« Envoyer quand même ») : rien n’est
  bloqué. Une liste gardée avant cette version ne dit rien d’une photo : la page n’en devine pas.
- **L’appareil reste l’autorité.** À la réception il contrôle de nouveau, et sa réponse porte ce
  qu’il a trouvé manquant : `{ status, missing }`, des clés seulement (`REPORT_GAPS`), pour le
  compte rendu de ce lien et rien d’autre. Un envoi déjà pris reçoit la même réponse
  (`duplicate`), de sorte qu’une réponse perdue en route ne laisse pas le technicien sans savoir.
- **« Vos envois » dit où en est chaque compte rendu** : « En attente du réseau · il manque : … »
  tant qu’il n’est pas parti, puis « Reçu, complet » ou « Reçu · il manque : … », et « jour ou
  heures à vérifier » quand l’appareil, seul à connaître l’ouverture de l’intervention, trouve les
  heures dans le désordre.
- **« Compléter »** rouvre le compte rendu tel qu’il a été envoyé : son texte, ses heures, ses
  photos, la signature qu’il avait. Rien n’est retapé. Un compte rendu complété avant d’être parti
  remplace celui qui attendait sur le téléphone : le bureau ne reçoit que le complet.
- **Renvoyé pour le compléter, il prend la place de celui qui attend.** Un compte rendu envoyé de
  nouveau par le même lien pour la même intervention, alors que le précédent attend le
  propriétaire sans avoir été décidé, le remplace dans la relecture : une seule ligne sous « À
  décider », les deux réceptions au journal (la seconde dit qu’elle remplace la première), et le
  premier gardé dans l’historique des documents entrants avec la mention « Remplacé par un envoi
  plus récent du technicien » (décision `replaced_report`, qui n’est pas un refus du
  propriétaire). Complet, le second est classé à la réception. Il ne compte pas comme un envoi de
  plus dans la limite d’un lien.
- **Ce qui est décidé n’est jamais remplacé.** Dès que le propriétaire a classé, écarté ou annulé
  le classement d’un compte rendu, ou que le code l’a classé, un nouvel envoi est un compte rendu
  de plus. Le compte rendu d’un collègue sur la même intervention n’est jamais remplacé.
- **Revenir en arrière** : pour ne plus remplacer, retirer l’appel à `intake.replaceReport` dans
  `submit` (`src/main/db/repos/gmaoTechnicianLinks.js`) ; pour ne plus rien dire sur le téléphone,
  retirer `asks` de `jobs` et `missing` de la réponse.

La page a une version (`TECHNICIAN_PAGE_VERSION`) : sa coquille, ses mots et son script vont
ensemble. Le service worker ne garde que ceux de la version courante, et un script qui trouve les
mots d’une coquille plus ancienne la redemande, une fois. À relever quand le script a besoin d’un
mot nouveau ou lit autrement ce que le téléphone a gardé.

Un jour et un compte sont écrits comme la langue de la page les écrit : « À faire avant le 13 déc.
2026 », « 1 déjà envoyé », « 2 déjà envoyés ». Le jour vient de l’`Intl` du téléphone ; un compte a
une ligne de mots par forme de pluriel que la langue distingue (`sent_one`, `sent_other`), et
jamais de « (s) ».

## L’intervention nommée, et ce qui est refusé

Un envoi nomme une intervention. Elle doit être de cette équipe, ouverte, et attribuée au
technicien du lien **au moment de la réception**. Sinon, et sauf le cas de la section suivante,
l’envoi n’est pas pris, et le téléphone apprend seulement que l’intervention n’est plus la sienne.
Le propriétaire, lui, apprend laquelle et pourquoi : le compte rendu est alors sur un téléphone et
nulle part ailleurs.

| Motif | Quand | Ce que dit le point du jour |
| --- | --- | --- |
| `reassigned` | l’intervention est attribuée à quelqu’un d’autre, ou à personne, et son journal ne dit pas que ce technicien la tenait pendant la visite | à qui elle est attribuée, et comment la rendre |
| `closed` | l’intervention est terminée ou annulée, et ce technicien ne la tenait pas pendant la visite | qu’elle l’est |
| `unknown_order` | elle n’est pas de cette équipe | rien de plus : aucune intervention d’une autre équipe n’est nommée ni gardée |
| `invalid` | jour, heures ou travaux absents ou dans le désordre | que le compte rendu n’a pas pu être lu |
| `photo` | une photo n’est ni JPEG ni PNG, ou dépasse 2,5 Mo | cela |

- Chaque refus est une ligne de `gmao_field_refusals` (migration 0058) : le lien, la clé de
  l’envoi, l’intervention, le motif, l’instant. **Rien de ce que le technicien a écrit n’y est
  gardé.** Un envoi répété est noté une fois ; un lien garde ses 50 derniers refus. Le journal dit
  `gmao.fieldEntry.rejected`.
- Le point du jour les dit sous « Arrivé » (`field_entries_refused`), depuis le dernier passage
  du propriétaire, avec le motif en clair et « Ouvrir le dossier » quand l’intervention est connue.
- **Rendue au technicien, l’intervention reprend son compte rendu** : sur sa page, l’envoi refusé
  porte « Le bureau est prévenu… » et un bouton « Renvoyer ». Le même envoi repart, rien n’est
  retapé ; une fois reçu, il n’est plus un refus.
- Un envoi que l’appareil ne peut pas prendre *pour l’instant* (disque plein, trop d’envois en
  attente) n’est pas un refus : le téléphone le garde et le renvoie seul (« Un lien ne peut pas
  remplir le disque »).

## Arrivé après que le bureau a bougé

Un compte rendu ne doit pas être perdu parce que le bureau a bougé avant le réseau. Le technicien
fait sa visite sans signal ; pendant ce temps le bureau clôt l’intervention, ou la donne à un
collègue. Le refuser laisserait le seul récit d’une visite qui a eu lieu sur un téléphone.

- **La règle.** L’intervention est de cette équipe, et son journal dit que ce technicien la tenait
  quand la visite a eu lieu (le jour et les heures du compte rendu, sur l’horloge où ils ont été
  tapés). Alors le compte rendu est reçu comme un autre (`received`, avec ce qui lui manque) et le
  téléphone n’apprend rien de plus sur l’intervention.
- **Qui la tenait, et quand.** Chaque entrée du journal qui touche au créneau ou à l’attribution
  (`gmao_work_order_events`, `scheduled` et les changements d’état qui nomment un intervenant) dit
  qui la tient ensuite (`assigneeHuman`, personne quand elle est retirée) et qui la tenait jusque-là
  (`previousAssigneeHuman`). Clore une intervention ne la retire pas à son technicien. Une
  intervention dont le journal ne nomme personne est à son technicien actuel depuis son ouverture.
  En dehors de ces périodes, personne n’est prouvé : refus, comme avant.
- **Jamais classé par le code, et rien ne change sur l’intervention.** Complet ou non, il attend
  sous « À décider », sur sa propre ligne (`field_reports_late`), avec le motif : « Arrivé après la
  clôture », « Arrivé après la réattribution à B. Durand », « Arrivé après le retrait de
  l’intervention à son technicien ». Ce qui lui manque est dit à côté. La relecture le redit là où
  le propriétaire décide : le classer joint le récit, les photos et la signature au dossier de
  cette intervention, qui reste dans l’état où le bureau l’a mise ; l’écarter ne garde rien au
  dossier.
- **Le motif est le constat de l’appareil** (`capture.late`, `closed` ou `reassigned`, avec le nom
  seulement pour le second) : rien de ce que dit le téléphone, ni une note saisie dans une fenêtre,
  ne peut le poser. Le journal dit `gmao.fieldEntry.received` avec « arrivé après… ».
- **Toujours refusé** : l’intervention d’une autre équipe, un technicien qui ne l’a jamais tenue,
  une visite datée d’après le moment où elle lui a été retirée, un compte rendu illisible, une
  mauvaise photo, une plaque signalétique. « Renvoyer » reste pour ces cas.
- **Limite.** Une réattribution faite avant cette version n’a pas écrit qui tenait l’intervention
  jusque-là : un compte rendu qui arrive après elle est refusé comme avant, et dit au propriétaire.

## Les six points de l’attestation d’entretien

Pour une intervention **préventive** sur un équipement de **4 à 70 kW**, la page demande les six
points que l’attestation d’entretien doit indiquer (annexe 3 de l’arrêté du 24 juillet 2020) :
points de contrôle vérifiés, appareils de mesure (marque, référence), résultats des mesures,
défauts constatés, actions menées, conseils donnés. Aucune autre intervention ne les demande.

- Ils sont gardés avec le compte rendu (`report.annex`), tels qu’écrits, 600 caractères chacun ;
  l’original et la visite au dossier les portent.
- L’attestation les imprime dans leurs cases (`gmaoAttestations.reportAnnex`, depuis le dernier
  compte rendu classé de l’intervention). Une case reste blanche là où le technicien n’a rien
  écrit ; un entretien rendu en texte libre garde ses six cases blanches, comme avant.
- Aucun n’est obligatoire : « défauts constatés » peut n’avoir rien à dire. Un compte rendu sans
  eux est complet.

## Du constat au devis

À côté de « Suite à donner », le technicien peut dire ce que la suite demande : des heures et des
pièces avec leur quantité. C’est sa déclaration, conservée telle quelle (`normalizeEstimate`,
`src/shared/fieldReport.js`) : dix pièces au plus, une pièce sans quantité reste sans quantité, et
aucun champ de prix n’existe (un prix envoyé quand même est écarté).

Une fois le compte rendu classé, le constat apparaît dans le point du jour avec cette estimation.
« Préparer le devis » ouvre le devis ordinaire du dossier : les heures y sont reprises, les pièces
sont listées à chiffrer, et les règles tarifaires du client s’appliquent au calcul. Sans
estimation, le devis s’ouvre avec les mots du constat et tout reste à saisir. Aucun montant n’est
proposé et aucun texte n’est rédigé par un modèle ; les forfaits ne sont pas gérés.

## Sans réseau

La page se garde elle-même sur le téléphone (un service worker met en cache la coquille et le
script, rien d’autre), la liste des interventions dans le stockage du navigateur, et chaque envoi
dans la base du navigateur jusqu’à ce que l’appareil ait répondu. Un compte rendu en cours de
saisie est conservé en brouillon au fil de la frappe.

Réconciliation :

1. Chaque envoi reçoit sur le téléphone une clé aléatoire à son enregistrement.
2. L’appareil garde un envoi par lien et par clé : un envoi parti deux fois reçoit `duplicate` et
   compte une fois (la réponse au premier a pu se perdre en route).
3. Un refus motivé (`not_assigned`, `invalid`, `photo`, `too_large`) est définitif : l’envoi reste
   sur le téléphone, marqué refusé avec son motif, et ne repart pas seul. Refusé parce que
   l’intervention n’est plus la sienne, il se renvoie d’un geste une fois l’intervention rendue.
4. Sans réponse, appareil occupé (`429`) ou défaut de l’appareil (`5xx`) : l’envoi reste en attente ;
   le téléphone réessaie au retour du réseau, à l’affichage de la page et toutes les 30 secondes,
   dans l’ordre de saisie.
5. Un lien terminé arrête tout : les envois non partis restent sur le téléphone, et la page le dit.

Il n’y a pas de fusion : un envoi est la déclaration d’un technicien à un instant, jamais la
modification d’un enregistrement. Un compte rendu renvoyé pour la même intervention remplace en
entier celui qui attendait sans décision (« Ce qui manque, dit sur place ») ; sinon deux comptes
rendus pour la même intervention sont deux propositions, et le propriétaire classe ce qui est juste.

## Un lien ne peut pas remplir le disque

- Avant de lire un seul octet d’un envoi, l’appareil vérifie l’espace libre là où il garde ses
  fichiers. Sous 300 Mo, il répond `507` : rien n’est pris, le téléphone garde l’envoi.
- Un lien ne peut pas avoir plus de 60 envois en attente de relecture ; au-delà, `429`, et le
  téléphone garde l’envoi.
- Dans les deux cas le responsable est prévenu : sur le lien (nombre, date, raison), en tête du
  panneau même fermé pendant un jour, et dans le journal une fois par jour et par raison
  (`gmao.fieldEntry.refused`).

## Ce que le tunnel doit laisser passer

Un compte rendu avec six photos pèse quelques mégaoctets et part souvent d’un sous-sol ou d’une
toiture. L’appareil lui laisse un quart d’heure au total, tant que des octets arrivent (un envoi
muet pendant une minute est abandonné, et le téléphone le renverra). Les pages et les
formulaires gardent leur limite courte de 15 secondes.

Le tunnel ou le reverse proxy du propriétaire doit donc, pour les adresses `/t/…/entry` :

- accepter un corps de requête de 12 Mo ;
- ne pas couper une requête avant 15 minutes, ou la mettre en tampon avant de la transmettre ;
- transmettre les codes `429`, `507` et `5xx` tels quels : le téléphone garde alors l’envoi.

Un tunnel qui coupe plus tôt ne perd rien (l’envoi reste sur le téléphone), mais le compte rendu
n’arrivera que depuis une meilleure connexion.

## Limites à connaître

- Le lien et le téléphone qui l’a pris sont la seule preuve d’identité : qui tient ce téléphone
  déverrouillé peut envoyer des comptes rendus au nom de ce technicien.
- Les interventions déjà livrées à un téléphone y restent lisibles après révocation, jusqu’à ce que
  la page rejoigne de nouveau l’appareil.
- La relecture d’un compte rendu en attente montre ses photos et la signature du site, lues par
  la source de l’équipe (`fieldPhotos`) ; elles ne rejoignent le dossier qu’au classement.
- Non exercé sur un vrai téléphone ni à travers un vrai tunnel. Dans Electron, le parcours est
  exercé par `npx electron test/cmms-walk-electron.mjs` (profil, base et port temporaires, données
  synthétiques) : mise à niveau d’une base arrêtée à 0031, import d’un registre, décision de
  groupe, consigne permanente, lien client et lien technicien lus en HTTP, compte rendu envoyé puis
  classé, révocation. Ce parcours passe par le preload et les gestionnaires IPC de l’application,
  mais pas par son processus principal complet ni par le tableau de bord entier.

## Tests

`test/field-report.test.mjs` (bornes, proposition, contrôle à la réception, heures, six points,
page et script ; la règle du téléphone tenue à celle de l’appareil cas par cas, ses mots à ceux du
bureau, la version de la page), le jeu `field-report-checks.js` (intervention nommée, refus et leur
motif, heures, six points jusqu’à l’attestation, sur une vraie base), le jeu
`field-report-resend.js` (ce que la gamme demande, la réponse de l’appareil, le remplacement d’un
compte rendu en attente, jamais d’un compte rendu décidé ni de celui d’un collègue), le jeu
`field-report-late.js` (clos pendant que le technicien était hors réseau, réattribué, retiré,
jamais attribué, autre équipe, visite datée d’après le retrait, illisible, mauvaise photo, plaque ;
rien de classé, rien de changé sur l’intervention, puis classé par le propriétaire), le jeu
`technician-page.js` de `test/maintenance-register.test.mjs` (périmètre, doublons, refus, limites,
révocation, compte rendu complet classé une fois, incomplet remonté avec ce qui manque, aucun effet
côté client), `test/technician-page.browser.test.mjs` (navigateur réel : sans réseau, rechargement,
renvoi, réponse perdue, refus, lien terminé ; ce qui manque dit avant l’envoi et qui suit le
formulaire, complété avant d’être parti, coquille d’une version plus ancienne),
`test/field-report-arrival.browser.test.mjs` (la vraie page dans un navigateur contre le code de
l’appareil et sa base : sans réseau, puis réseau, reçu et classé une fois malgré une réponse perdue ;
ce qui manque dit sans réseau, envoyé tel quel, remonté au point du jour, complété depuis le
téléphone, remplacé et classé ; puis une intervention annulée par le bureau pendant la visite,
dont le compte rendu est reçu et gardé pour le propriétaire),
`test/maintenance-field-reports.browser.test.mjs` et `test/company-intake.browser.test.mjs` (les
mots du point du jour et de la relecture pour un compte rendu arrivé après, dans les sept langues
pour le premier) et
`test/maintenance-field-reports.browser.test.mjs` (les lignes du point du jour, en sept langues). Le jeu `schema-upgrade.js` vérifie qu’une base
d’avant la refonte reçoit toutes les migrations suivantes sans rien perdre.
