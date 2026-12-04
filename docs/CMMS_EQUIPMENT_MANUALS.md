# GMAO : documentation technique des équipements

Référence d’ingénierie. Le responsable importe les notices, schémas et procédures de ses
équipements. Chaque document est lu sur l’ordinateur, conservé page par page, rattaché aux
références de modèle qu’il couvre, et interrogeable : chaque passage rendu cite son document et
sa page.

## Règles tenues

- **Seuls les documents importés par le responsable.** Rien n’est cherché ni téléchargé ailleurs :
  aucune notice n’est récupérée sur le web, aucun texte ne quitte l’ordinateur.
- **Aucune réponse rédigée par un modèle.** La recherche est du code fixe
  (`src/shared/manualSearch.js`) : les mots de la question sont comparés au texte des pages, les
  passages sont classés, et ce qui est affiché est l’extrait du document, tel quel, avec sa page.
  Une question à laquelle les documents ne répondent pas ne rend rien.
- **Un passage doit porter au moins deux des mots demandés** (ou le seul mot demandé) : un mot
  courant isolé n’est pas une réponse. Cinq passages au plus, deux par page au plus.
- **Le rattachement se fait par référence de modèle**, comparée sans casse, espaces ni tirets
  (`RXS-35 L` vaut `rxs35l`). Une étoile finale couvre une série (`RXS*`). Une étoile seule n’est
  pas un modèle. Depuis un équipement, la recherche ne regarde que les documents qui couvrent son
  modèle ; si aucun ne le couvre, l’écran le dit au lieu de répondre avec la notice d’une autre
  machine.
- **Chaque équipe ne voit que ses documents.** Ajout et retrait sont tracés
  (`gmao.manualAdded`, `gmao.manualRemoved`), avec le nom de la personne.

## Lecture d’un fichier

`src/services/company/manualFiles.js`, dans la fenêtre de l’application :

- PDF : couche texte de chaque page, 800 pages et 60 Mo au plus ;
- texte (`.txt`, `.md`) : une page, ou plusieurs si le fichier contient des sauts de page.

Une page sans texte (numérisation) n’est pas indexée ; le document garde la liste de ces pages et
l’écran en donne le nombre. Un document dont aucune page ne porte de texte est refusé. La lecture
optique de ces pages n’est pas faite dans cette version.

## Données

Migration `0036_gmao_manuals.sql` : `gmao_manuals` (titre, nature, marque, modèles, fichier local,
pages, pages non lues, auteur) et `gmao_manual_pages` (texte par page). Dépôt
`src/main/db/repos/gmaoManuals.js` : `list`, `save`, `remove`, `search`. Canaux
`db:gmao:manuals`, `saveManual`, `removeManual`, `searchManuals`. Écran
`src/components/company/CompanyEquipmentManuals.vue`.

## Recherche par le sens

Avec le modèle d’embedding local de l’application (`src/shared/embeddingModel.js`, 84 Mo, exécuté
sur cet appareil par le worker d’embedding existant), une question trouve un passage même si ses
mots ou sa langue diffèrent de ceux du document.

- À l’import, chaque passage est remis à la file d’embedding (`gmao_manual_passage`, identifiant
  `document|page|rang`). Un document importé avant ce changement y est remis à sa première
  question. Supprimer un document retire ses passages de la file et de l’index.
- `searchByMeaning` fusionne les passages trouvés par les mots et par le sens ; chaque résultat
  reste un extrait du document avec sa page, et porte `by` (`words`, `meaning`, `both`).
- Sans le modèle, la réponse est la recherche par mots, et le modèle est indiqué comme
  téléchargement requis ; le bouton utilise le téléchargement de modèles de l’application et le
  modèle sert aussitôt, sans redémarrage. Si le modèle ne répond pas, la recherche par mots reste.
- Le périmètre ne change pas : un document, les documents d’un équipement, ou ceux de l’équipe ;
  jamais ceux d’une autre équipe.
- La page technicien interroge les documents de la machine de l’intervention (voir
  `docs/CMMS_FIELD_ACCESS.md`).

## Limites connues

- Non vérifié avec le vrai modèle : les tests utilisent un modèle de substitution. Le
  téléchargement n’a pas été exécuté, ni la qualité des réponses mesurée sur de vraies notices.
- L’index vectoriel est commun à l’application : la recherche lit les 400 passages les plus
  proches, tous usages confondus, puis garde ceux du périmètre. Sur un très grand volume, un
  passage pertinent peut ne pas en faire partie ; la recherche par mots le trouve alors.
- « Ouvrir le document » enregistre le fichier d’origine ; il ne s’ouvre pas à la page citée.
- Les schémas sont indexés par leur texte (légendes, repères), pas par leur dessin.

## Tests

`test/manual-search.test.mjs`, `test/fixtures/company/equipment-manuals.js`
(par `test/maintenance-register.test.mjs`).
