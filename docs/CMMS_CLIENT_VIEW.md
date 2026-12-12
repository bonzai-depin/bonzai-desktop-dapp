# GMAO : vue client et export

Référence d’ingénierie. Le client d’une entreprise de maintenance suit ses propres sites : le planning préventif et la liste de ses interventions avec leur état.

## Ce que la vue contient

`gmaoClientPortal.clientView(companyId, clientId)` construit la vue à partir d’une liste fermée de champs. Ajouter une colonne à une intervention n’élargit donc jamais ce qu’un client voit.

| Montré | Jamais montré |
| --- | --- |
| nom du client et du prestataire, sites du client | autres clients, leurs sites et dossiers |
| référence, n° OI du client, nature (préventif ou correctif) | identifiants internes |
| site, bâtiment / local, équipement, objet | description, notes internes, demandeur |
| dates de demande, prévue, de fin, de clôture | noms des techniciens, heures passées |
| état du dossier | prix, devis, factures, marges |

L’état est celui du tableau de l’équipe (`interventionProgress`), avec les mêmes couleurs et un libellé destiné au client (`CLIENT_STATES`). Le planning est la liste des interventions préventives datées et non annulées, de la plus proche à la plus lointaine. Une intervention corrective peut ne pas avoir de date.

La page s’ouvre sur le point du client (en attente de sa part, en retard, prévu, en cours, terminé), calculé à partir de cette même vue : voir [point du jour](CMMS_BRIEF.md#point-du-client).

Deux précisions sur ce que le client lit :

- **Le nom du prestataire est celui de l’entreprise**, sans le libellé du modèle d’équipe que
  l’application ajoute à la création (`src/shared/providerName.js`). Il en va de même sur la page
  technicien, les avis et les messages préparés pour un client.
- **`requested_on` reste vide quand le registre ne donne pas de date de demande** (une visite
  préventive, le plus souvent) : le jour de l’import n’est pas une date de demande
  (`request_date_unknown`, migration 0043). Pour les dossiers importés avant cette marque, une date
  de demande postérieure à la visite n’est pas affichée.

## Aperçu et export dans l’application

`Maintenance > Clients > Vue client` affiche la page telle que le client la verrait (`clientPortalHtml` : une page autonome, sans script ni ressource externe, affichée dans un cadre isolé) et propose trois fichiers :

| Fichier | Usage |
| --- | --- |
| Planning préventif (CSV) | import du planning dans la GMAO du client |
| Interventions (CSV) | import de la liste des interventions |
| Classeur complet (XLSX) | les deux feuilles dans un seul fichier, pour une lecture ou un import par tableur |

Le CSV est le format que toute GMAO sait importer ; le classeur sert aux outils qui attendent Excel et aux personnes. Les deux portent les mêmes colonnes (`CLIENT_EXPORT_COLUMNS`) :

- en-têtes stables en anglais technique (`reference`, `client_reference`, `type`, `status_code`, `status`, `site_code`, `site`, `location`, `equipment`, `title`, `requested_on`, `planned_on`, `finished_on`, `closed_on`), à faire correspondre une seule fois ;
- `type` vaut `preventive` ou `corrective` ; `status_code` vaut `received`, `working`, `finished`, `quote_needed`, `quote_ready`, `approval`, `order`, `service`, `billing`, `closed` ou `cancelled` ; `status` en est le libellé lisible ;
- dates au format `AAAA-MM-JJ` ;
- CSV RFC 4180, séparateur virgule, UTF-8 avec marque d’ordre, fins de ligne CRLF ; une cellule qui commencerait par `=`, `+`, `-` ou `@` est préfixée d’une apostrophe pour qu’un tableur ne l’exécute pas.

Lire la vue ou l’exporter depuis l’application n’envoie rien : le fichier est écrit sur l’appareil et transmis par la personne qui l’a exporté.

## Accès à distance par lien révocable

Le client consulte sa vue depuis l’extérieur par un lien. Rien n’est hébergé : la page est servie par l’ordinateur où tourne BonzAI, à partir de la base locale, au moment de la demande.

### Ce qui est ouvert, et quand

- **Rien par défaut.** Aucun port n’est en écoute tant qu’aucun lien n’est utilisable. L’écoute démarre à la création du premier lien et s’arrête quand le dernier est révoqué ou expiré.
- **Une décision nommée, par client.** `Maintenance > Clients > Vue client > Accès à distance` : le responsable se nomme, choisit la validité (30 jours, 90 jours, 1 an ; 366 jours au plus) et coche la confirmation. L’ouverture est inscrite au journal d’audit.
- **Sur cet ordinateur seulement.** L’écoute est liée à `127.0.0.1` (port `47831` par défaut, modifiable). Aucune machine du réseau ne peut l’atteindre directement : l’exposition passe par le tunnel ou le serveur mandataire que l’entreprise installe elle-même.
- **L’application doit être ouverte.** Application fermée ou ordinateur en veille, le lien ne répond pas.

### Le lien

- `…/c/<secret>/` où le secret fait 256 bits aléatoires. Seule son empreinte SHA-256 est conservée (`gmao_client_links.token_hash`) : le lien est affiché une fois, à la création, et ne peut pas être relu. Perdu, il se remplace : révoquer, puis créer.
- Chaque lien appartient à un client. Le serveur reconstruit la vue à chaque demande avec `clientView`, donc avec la même liste fermée de champs que l’aperçu : un lien ne peut rien montrer d’un autre client.
- Révocation immédiate, lien par lien. Un lien inconnu, expiré ou révoqué reçoit la même réponse `404`.
- Lecture seule par défaut : `GET` et `HEAD` uniquement. Quatre adresses existent par lien : la page, `planning.csv`, `interventions.csv`, `suivi.xlsx`. La seule écriture possible est la demande décrite ci-dessous, et seulement sur un lien où le responsable l’a ouverte.
- La page ne charge aucun script ni ressource externe ; les réponses portent `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, une politique de contenu `default-src 'none'` et `X-Robots-Tag: noindex`.
- Un lien valide est toujours servi. Seules les adresses qui ne désignent aucun lien utilisable
  sont comptées : après 30 en une minute, celles-là reçoivent `429` pendant une minute. Derrière un
  tunnel tous les visiteurs partagent une même adresse, et un secret de 256 bits ne se devine pas :
  ralentir tout le monde ne protégeait rien et permettait à un inconnu de bloquer les clients.
- Un formulaire d’un lien valide qui n’est pas retenu (accord déjà donné, demande envoyée deux
  fois, formulaire incomplet, trop d’envois) revient sur la page avec sa raison, dans la langue
  du client. Ce n’est pas compté comme une tentative.
- Chaque consultation est comptée sur le lien (nombre, dernière date). Le journal d’audit reçoit l’ouverture, la révocation, la première consultation de chaque jour et chaque fichier téléchargé.

Le secret figure dans l’adresse : quiconque détient le lien voit la vue. Il se transmet au client comme un mot de passe et se révoque au moindre doute.

### Installer le tunnel

BonzAI n’ouvre pas de tunnel et ne modifie ni pare-feu ni box. L’entreprise publie `http://127.0.0.1:47831` sous une adresse `https://` qu’elle contrôle, puis saisit cette adresse dans **Adresse publique de votre tunnel** ; elle ne sert qu’à écrire le lien remis au client. Sans elle, le lien affiché ne fonctionne que sur l’ordinateur lui-même, ce qui permet de l’essayer.

Deux montages courants :

```sh
# Tunnel sortant, sans ouverture de port sur la box (exemple : cloudflared).
# Cette forme donne une adresse temporaire, utile pour un essai ; pour un lien durable,
# configurer un tunnel nommé sur un domaine de l’entreprise (voir la documentation de l’outil).
cloudflared tunnel --url http://127.0.0.1:47831
```

```nginx
# Serveur mandataire déjà exposé en HTTPS sur le même ordinateur
location /c/ {
  proxy_pass http://127.0.0.1:47831;
  proxy_set_header Host $host;
  limit_except GET HEAD { deny all; }
}
```

Règles à respecter quel que soit l’outil :

- HTTPS de bout en bout côté public ; ne jamais publier le port en HTTP simple.
- Ne publier que le chemin `/c/` de ce port, et aucun autre port de l’ordinateur.
- Désactiver la journalisation des adresses complètes sur le mandataire, ou en restreindre l’accès : l’adresse contient le secret.
- Le fournisseur du tunnel voit passer les pages servies. Choisir un outil et un compte que l’entreprise maîtrise.

### Langue de la page

La page, sa phrase de synthèse, le formulaire de demande et la colonne `status` des exports existent dans les sept langues de l’application (anglais, français, chinois, coréen, japonais, espagnol, russe ; `CLIENT_LOCALES` dans `src/shared/clientPortal.js`). Les mots du client lui-même (intitulés, sites, équipements) ne sont jamais traduits, et les clés de colonnes, `type` et `status_code` restent des vocabulaires fixes.

Pour un visiteur distant, la langue est choisie dans cet ordre (`chooseClientLocale`) :

1. son choix sur la page : des liens `?lang=xx` en bas de page, sans script ni cookie ; le choix suit le visiteur vers les fichiers et au retour du formulaire ;
2. sinon les langues préférées de son navigateur (`Accept-Language`), dans l’ordre de préférence qu’il déclare ;
3. sinon le français si le navigateur ne déclare rien, l’anglais s’il ne déclare que d’autres langues.

Dans l’application, l’aperçu suit la langue de l’interface.

### Demande soumise par le client (facultatif, lien par lien)

Fermé par défaut. Dans la liste des liens, « Autoriser les demandes » exige le nom du responsable et une confirmation ; l’ouverture et le retrait sont inscrits au journal.

- Sur un lien ouvert, la page affiche un formulaire (objet, précisions). Il est envoyé par `POST …/request` en `application/x-www-form-urlencoded`, 8 192 octets au plus ; la politique de contenu n’autorise `form-action 'self'` que sur ces liens.
- Une demande **n’est pas une intervention**. Elle est rangée dans `gmao_client_requests` et attend dans le point du jour, marquée « texte saisi par le client, non vérifié ». Le responsable l’accepte (il choisit le site, parmi ceux de ce client, et l’intervention corrective est créée) ou la rejette ; il se nomme dans les deux cas.
- Si le client n’a encore aucun site, la demande ne peut pas être acceptée. La carte le dit une fois, ne dessine aucune liste de sites vide et propose l’étape suivante : « Ajouter un site à {client} » ouvre la fiche d’un nouveau site, ce client déjà choisi. Rien n’est créé par ce bouton ; une fois le site enregistré, la même carte peut être autorisée sur ce site.
- Aucun modèle ne lit la demande et rien n’est envoyé au client en retour : la page confirme seulement la réception.
- Limites : 5 demandes par heure et 20 demandes en attente par lien ; au-delà, la demande est refusée sans rien révéler.
- Le formulaire existe dans les sept langues de la page.

### Historique, agenda, demandes et questions

Tout ce qui suit est calculé depuis la même vue à liste blanche, par des règles fixes, sans
modèle.

- **Historique d’une intervention.** Chaque ligne peut déplier le jour où chaque état a été
  atteint, dans un vocabulaire fixe (`CLIENT_STEPS`). Ni auteur, ni note, ni heure ; un état
  interne inconnu du vocabulaire n’apparaît pas.
- **Agenda.** `planning.ics` contient les passages préventifs planifiés, en journées entières,
  sans organisateur ni participant.
- **Vos demandes.** Une demande envoyée par le lien apparaît avec son jour : « reçue, en cours
  d’examen », puis, une fois acceptée, la référence et l’état de l’intervention créée. Une
  demande non retenue n’est pas listée ; le détail saisi n’est jamais réaffiché.
- **Questions.** Le formulaire « Poser une question » reconnaît des mots fixes dans les sept
  langues (prochain passage, retards, attente de votre accord, en cours, terminé), une référence
  ou un site du client. La réponse est faite de comptes, de jours et de lignes déjà visibles ;
  son chiffre est le nombre de lignes citées. La question n’est ni stockée ni journalisée, et
  n’est pas réaffichée ; vingt questions par minute et par lien au plus.

### Rapport mensuel

Au début de chaque mois, un rapport du mois écoulé est préparé pour chaque client qui a eu une
demande, une intervention terminée ou une intervention en cours. Il est calculé sur l’appareil
depuis la vue à liste blanche (`clientReport`) : demandé sur la période, terminé sur la période,
en cours à la fin, prévu ensuite ; chaque chiffre est la longueur de la liste qu’il annonce.

- Le rapport est une proposition du point du jour. Le responsable le lit, puis le publie (nom et
  confirmation requis) ou l’écarte. Publier fige la page en document et l’ajoute à la page de ce
  client, derrière son lien révocable (`report-AAAA-MM.html`). Ce qui est servi est exactement ce
  qui a été approuvé.
- Après une première approbation à la main, le responsable peut laisser partir les rapports
  suivants de ce client sans être consulté. Retirer un rapport le fait disparaître aussitôt de la
  page et met fin à cette autorisation.
- Rien n’est envoyé par e-mail : la boîte d’envoi est liée à une intervention, pas à un client.

Code : `src/main/db/repos/gmaoClientReports.js` ; tests : `test/fixtures/company/client-reports.js`.

### Ce qui quitte l’appareil

Uniquement les réponses demandées avec un lien valide : la vue d’un client et ses trois fichiers. Aucune copie n’est déposée ailleurs, et la révocation coupe l’accès sans rien avoir à effacer chez un tiers.

## Accord du client sur un devis

Écriture venue d’un client : désactivée sur tous les liens. Le propriétaire l’active lien par lien,
par son nom et avec confirmation (`gmaoQuoteApprovals.setLinkApprovals`), et la retire de même.

- Un lien autorisé montre les devis **envoyés** à ce client et encore valables : numéro, dossier,
  site, totaux HT et TTC, date de validité. Ni brouillon, ni devis d’un autre client. Un lien non
  autorisé ne montre aucun devis.
- Le client saisit son nom et coche la case d’accord. L’accord est enregistré avec le nom, la date,
  le lien et le total affiché (`gmao_client_quote_approvals`), puis tracé au journal. Il ne change
  rien : le devis reste « envoyé », aucun bon de commande n’existe.
- L’accord attend le propriétaire dans le point du jour. L’accepter marque le devis « accepté »,
  avec l’accord pour preuve ; ce n’est jamais « bon de commande reçu », qui exige toujours une
  référence de bon de commande. Ne pas le retenir laisse le devis tel quel.
- Un accord vaut pour le total vu : si le devis a changé, l’acceptation est refusée et le devis doit
  être renvoyé.
- Le nom est saisi par le client et n’est pas vérifié : le lien est la seule preuve d’identité.
  Limites : un accord en attente par devis, dix par heure et par lien ; tout refus répond comme un
  lien inconnu.

Tests : `test/fixtures/company/quote-approvals.js`.

## Implémentation et tests

- `src/shared/clientPortal.js` : colonnes, CSV, feuilles du classeur, page autonome.
- `src/main/db/repos/gmaoClientPortal.js` : vue limitée aux sites du client, export.
- `src/main/ipc/db.js`, `src/preload.js` : lecture seule `db:gmao:clientView` ; liens `db:gmao:clientLinks`, `createClientLink`, `revokeClientLink`, `saveClientPortal`.
- `src/main/db/migrations/0031_gmao_client_links.sql`, `src/main/db/repos/gmaoClientLinks.js` : liens, empreintes, expiration, révocation, journal.
- `src/main/gmao/clientPortalServer.js` : écoute locale, démarrée et arrêtée selon les liens utilisables.
- `src/components/company/CompanyGmao.vue` : bouton et dialogue « Vue client ».
- Demandes : `gmao_client_links.can_request`, `gmao_client_requests` (migration `0032_gmao_ai_native.sql`) ; `setLinkRequests`, `submitRequest`, `decideRequest` ; `test/fixtures/company/maintenance-notices.js` vérifie qu’une demande ne crée rien avant la décision et qu’un site d’un autre client est refusé. La carte d’un client sans site : `test/brief-approval-cards.browser.test.mjs` (une seule phrase, pas de liste vide, le bouton, puis l’accord une fois le site ajouté) et `test/maintenance-request-site.browser.test.mjs` (l’écran ouvre la fiche du site pour ce client, l’enregistre, et la carte peut être autorisée).

```sh
node --test --test-name-pattern="a client" test/maintenance-register.test.mjs
```

## Format d’export propre à un client

Le responsable peut décrire, une fois par client, la mise en forme que ce client attend
(`src/shared/exportMapping.js`, table `gmao_export_mappings`, migration 0037) :

- des colonnes, dans son ordre et sous ses noms : chacune est une donnée de l’export standard,
  ou un texte fixe répété sur chaque ligne (un code prestataire, par exemple) ; 30 au plus ;
- le format des dates (`2026-11-18`, `18/11/2026` ou `11/18/2026`) et le séparateur du CSV ;
- ses mots pour les natures et les états ; un code sans équivalent garde le code standard.

L’export produit alors, en plus des fichiers standard inchangés, le planning et les
interventions dans ce format (CSV et XLSX).

Règles tenues : un format ne fait que réordonner et renommer ce que la vue de ce client montre
déjà (ni prix, ni technicien, ni note interne ne peuvent y être ajoutés) ; il n’apparaît pas dans
la page servie au client ; il appartient à un client d’une équipe ; chaque enregistrement et
chaque suppression sont tracés (`gmao.exportMappingSaved`, `gmao.exportMappingRemoved`).

Aucun format d’import d’un logiciel tiers n’est supposé ni nommé : une cible nommée ne sera
ajoutée qu’après lecture de sa documentation officielle. Les fichiers au format client sont
téléchargés par le responsable ; le lien distant du client sert toujours les fichiers standard.

Tests : `test/export-mapping.test.mjs`, `test/fixtures/company/export-mappings.js`.
