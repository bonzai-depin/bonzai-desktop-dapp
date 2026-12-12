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
  travail d’un autre technicien.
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
  mesures, le jour de la visite au regard du jour prévu. Un constat de panne dans un compte rendu
  complet est classé avec lui et demande son devis dans le point du jour (« Du constat au devis »).
- **Le téléphone n’apprend pas le résultat** : l’appareil lui répond `received` dans les deux cas,
  et la page dit « Envoyé. Le bureau l’a reçu. ». Dire au technicien, sur place, ce qui manque
  n’est pas fait.
- **Revenir en arrière** : un compte rendu classé par le code est le même enregistrement que celui
  que le propriétaire aurait classé ; il se corrige dans le dossier, ou se retire en supprimant
  son import dans les documents entrants. Pour revenir à la lecture systématique, retirer la
  branche `complete` de `finishChunk` (`src/main/db/repos/companyIntake.js`).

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
   sur le téléphone, marqué refusé avec son motif, et ne repart pas.
4. Sans réponse, appareil occupé (`429`) ou défaut de l’appareil (`5xx`) : l’envoi reste en attente ;
   le téléphone réessaie au retour du réseau, à l’affichage de la page et toutes les 30 secondes,
   dans l’ordre de saisie.
5. Un lien terminé arrête tout : les envois non partis restent sur le téléphone, et la page le dit.

Il n’y a pas de fusion : un envoi est la déclaration d’un technicien à un instant, jamais la
modification d’un enregistrement. Deux comptes rendus pour la même intervention sont deux
propositions, et le propriétaire classe ce qui est juste.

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

`test/field-report.test.mjs` (bornes, proposition, contrôle à la réception, page et script), le jeu
`technician-page.js` de `test/maintenance-register.test.mjs` (périmètre, doublons, refus, limites,
révocation, compte rendu complet classé une fois, incomplet remonté avec ce qui manque, aucun effet
côté client), `test/technician-page.browser.test.mjs` (navigateur réel : sans réseau, rechargement,
renvoi, réponse perdue, refus, lien terminé), `test/field-report-arrival.browser.test.mjs` (la vraie
page dans un navigateur contre le code de l’appareil et sa base : sans réseau, puis réseau, reçu et
classé une fois malgré une réponse perdue, incomplet remonté au point du jour) et
`test/maintenance-field-reports.browser.test.mjs` (les lignes du point du jour, en sept langues). Le jeu `schema-upgrade.js` vérifie qu’une base
d’avant la refonte reçoit toutes les migrations suivantes sans rien perdre.
