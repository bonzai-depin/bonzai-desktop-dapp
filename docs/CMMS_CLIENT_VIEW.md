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
- Lecture seule : `GET` et `HEAD` uniquement. Quatre adresses existent par lien : la page, `planning.csv`, `interventions.csv`, `suivi.xlsx`.
- La page ne charge aucun script ni ressource externe ; les réponses portent `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, une politique de contenu `default-src 'none'` et `X-Robots-Tag: noindex`.
- Après 30 adresses refusées en une minute, le serveur répond `429` pendant une minute.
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

### Ce qui quitte l’appareil

Uniquement les réponses demandées avec un lien valide : la vue d’un client et ses trois fichiers. Aucune copie n’est déposée ailleurs, et la révocation coupe l’accès sans rien avoir à effacer chez un tiers.

## Implémentation et tests

- `src/shared/clientPortal.js` : colonnes, CSV, feuilles du classeur, page autonome.
- `src/main/db/repos/gmaoClientPortal.js` : vue limitée aux sites du client, export.
- `src/main/ipc/db.js`, `src/preload.js` : lecture seule `db:gmao:clientView` ; liens `db:gmao:clientLinks`, `createClientLink`, `revokeClientLink`, `saveClientPortal`.
- `src/main/db/migrations/0031_gmao_client_links.sql`, `src/main/db/repos/gmaoClientLinks.js` : liens, empreintes, expiration, révocation, journal.
- `src/main/gmao/clientPortalServer.js` : écoute locale, démarrée et arrêtée selon les liens utilisables.
- `src/components/company/CompanyGmao.vue` : bouton et dialogue « Vue client ».

```sh
node --test --test-name-pattern="a client" test/maintenance-register.test.mjs
```
