const en={interaction:'Interaction',target:'Target',link:'Link objects',activates:'Activates',damages:'Damages',unlocks:'Unlocks',collects:'Collects',closePanel: 'Close inspector', title:'Level editor',objects:'Scene objects',select:'Select an object in the scene',move:'Move',rotate:'Rotate',scale:'Scale',snap:'Snap',position:'Position',rotation:'Rotation',assets:'Saved assets',emptyAssets:'Generate an object to add it here.',placeHint:'Select an asset, then click the level to place it. You can also drag it onto a surface.',regenerate:'Regenerate selection',prompt:'Describe the replacement…',scope:'Only this selection changes. Its position and size are retained.',busy:'Regenerating selection…',undo:'Undo',redo:'Redo',instance:'Instance',allInstances:'All instances',save:'Save level',saved:'Level saved',open:'Edit level',cancel:'Cancel placement',error:'Could not update the level',ready:'Level ready',working:'Updating level…',savedLocally:'Changes saved on this device',chooseLevel:'Choose a level to edit',newLevel:'Generate a level',gameplay:'Gameplay',noSelection:'Select a group, mesh or instance to move it or regenerate it.'};
const fr={closePanel:'Fermer l’inspecteur',interaction:'Interaction',target:'Cible',link:'Relier les objets',activates:'Active',damages:'Endommage',unlocks:'Déverrouille',collects:'Collecte',title:'Éditeur de niveau',objects:'Objets de la scène',select:'Sélectionnez un objet dans la scène',move:'Déplacer',rotate:'Pivoter',scale:'Échelle',snap:'Aligner',position:'Position',rotation:'Rotation',assets:'Objets enregistrés',emptyAssets:'Générez un objet pour l’ajouter ici.',placeHint:'Sélectionnez un objet, puis cliquez dans le niveau pour le placer. Vous pouvez aussi le glisser sur une surface.',regenerate:'Régénérer la sélection',prompt:'Décrivez le remplacement…',scope:'Seule cette sélection change. Sa position et ses dimensions sont conservées.',busy:'Régénération de la sélection…',undo:'Annuler',redo:'Rétablir',instance:'Instance',allInstances:'Toutes les instances',save:'Enregistrer le niveau',saved:'Niveau enregistré',open:'Modifier le niveau',cancel:'Annuler le placement',error:'Impossible de modifier le niveau',ready:'Niveau prêt',working:'Mise à jour du niveau…',savedLocally:'Modifications enregistrées sur cet appareil',chooseLevel:'Choisissez un niveau à modifier',newLevel:'Générer un niveau',gameplay:'Règles du jeu',noSelection:'Sélectionnez un groupe, un maillage ou une instance pour le déplacer ou le régénérer.'};
en.saveFailed='The level could not be saved to history. Your local draft is still available.';
fr.saveFailed='Le niveau n’a pas pu être enregistré dans l’historique. Votre brouillon local reste disponible.';
en.stop='Cancel generation';en.cancelled='Generation cancelled. The level is unchanged.';
fr.stop='Annuler la génération';fr.cancelled='Génération annulée. Le niveau est inchangé.';
en.role='Role';en.remove='Remove from level';
fr.role='Rôle';fr.remove='Retirer du niveau';
en.start='Start position';en.finish='Finish position';
fr.start='Position de départ';fr.finish='Position d’arrivée';
Object.assign(en, { physics: 'Physics', physicsArcade: 'Arcade', physicsRealistic: 'Realistic', physicsArcadeHint: 'Props stay where you put them.', physicsRealisticHint: 'Props fall, stack, and can be pushed or knocked over. Applies to every level of the game.' });
Object.assign(fr, { physics: 'Physique', physicsArcade: 'Arcade', physicsRealistic: 'Réaliste', physicsArcadeHint: 'Les accessoires restent là où vous les posez.', physicsRealisticHint: 'Les accessoires tombent, s’empilent et peuvent être poussés ou renversés. S’applique à tous les niveaux du jeu.' });
Object.assign(en, { inspector: 'Inspector', rules: 'Rules & Goals', scene: 'Scene', selectedObject: 'Selected object', pickObject: 'Pick an object', deselect: 'Deselect object', browseObjects: 'Browse scene objects', findObject: 'Find an object…', findAsset: 'Find an asset…', noMatches: 'No matching objects.', clickObject: 'Click an object in the scene or choose one above.', redesign: 'Redesign with AI', clickToPlace: 'Click a surface to place your asset.', dragToPlace: 'Drag into the scene or click to place.' });
Object.assign(fr, { inspector: 'Inspecteur', rules: 'Règles et objectifs', scene: 'Scène', selectedObject: 'Objet sélectionné', pickObject: 'Choisissez un objet', deselect: 'Désélectionner l’objet', browseObjects: 'Parcourir les objets', findObject: 'Rechercher un objet…', findAsset: 'Rechercher une création…', noMatches: 'Aucun objet correspondant.', clickObject: 'Cliquez sur un objet dans la scène ou choisissez-en un ci-dessus.', redesign: 'Recréer avec l’IA', clickToPlace: 'Cliquez sur une surface pour placer votre objet.', dragToPlace: 'Glissez dans la scène ou cliquez pour placer.' });
Object.assign(en, { makePlayable: 'Make It Playable', winConditions: 'Win Conditions', surviveSeconds: 'Seconds to survive', collectCount: 'Collectibles required', reachHint: 'Reach the finish marker to complete this level.', addObjective: 'Add objective', collectHint: 'Set placed objects to Collectible in the object inspector.', noObjectives: 'No win condition yet. You can still playtest freely.', complete: 'Complete', allObjectives: 'All objectives', anyObjective: 'Any objective', startFinish: 'Start & Finish', markerHint: 'Select an object in the scene, then use its position as a marker.', setStart: 'Set start here', setFinish: 'Set finish here', levelSettings: 'Level settings', levelName: 'Level name', exactCoordinates: 'Exact coordinates', customGameplay: 'Describe custom gameplay', reachObjective: 'Reach the finish', collectObjective: 'Collect objects', surviveObjective: 'Survive' });
Object.assign(fr, { makePlayable: 'Créez les règles', winConditions: 'Conditions de victoire', surviveSeconds: 'Secondes de survie', collectCount: 'Objets à collecter', reachHint: 'Atteignez le point d’arrivée pour terminer ce niveau.', addObjective: 'Ajouter un objectif', collectHint: 'Définissez le rôle des objets à collecter dans l’inspecteur.', noObjectives: 'Aucune condition de victoire. Vous pouvez déjà tester librement.', complete: 'Terminer', allObjectives: 'Tous les objectifs', anyObjective: 'Un des objectifs', startFinish: 'Départ et arrivée', markerHint: 'Sélectionnez un objet dans la scène pour utiliser sa position comme repère.', setStart: 'Départ ici', setFinish: 'Arrivée ici', levelSettings: 'Réglages du niveau', levelName: 'Nom du niveau', exactCoordinates: 'Coordonnées exactes', customGameplay: 'Décrire les règles du jeu', reachObjective: 'Atteindre l’arrivée', collectObjective: 'Collecter des objets', surviveObjective: 'Survivre' });
en.instant='Instant';en.instantRules='Game rules';en.instantLevel='Build level';en.instantGame='Build and play';
en.template_collect='Collect and escape';en.template_hunt='Clear the area';en.template_survive='Survive';en.template_escape='Reach the exit';
en.instantLevelReady='Level built in {seconds} s. Open Edit level to change it.';en.instantGameReady='Playable in {seconds} s. Choose Back to Build to change the level or its rules.';
fr.instant='Instantané';fr.instantRules='Règles du jeu';fr.instantLevel='Créer le niveau';fr.instantGame='Créer et jouer';
fr.template_collect='Collecter et s’échapper';fr.template_hunt='Nettoyer la zone';fr.template_survive='Survivre';fr.template_escape='Atteindre la sortie';
fr.instantLevelReady='Niveau créé en {seconds} s. Ouvrez « Modifier le niveau » pour le changer.';fr.instantGameReady='Jouable en {seconds} s. Choisissez « Back to Build » pour changer le niveau ou ses règles.';
en.addPieces='Add game pieces';
fr.addPieces='Ajouter des pièces de jeu';
Object.assign(en, { production: 'Production', detailObjects: 'Detail objects', detailObjectsHint: 'Build each thing standing in a level again on its own, at the detail of a single object. Adds a generation per thing.',
  paintTextures: 'Paint textures', paintTexturesHint: 'Paint signs, pictures and custom surfaces with the Turbo image model on this device.',
  paintSize: 'Texture resolution', paintPixels: '{pixels} px', paintSizeAbout: 'About {minutes} min a painting on this device.',
  paintSizeHint_512: 'Quickest to paint and lightest to draw. Soft seen from close.', paintSizeHint_1024: 'Sharp at walking distance. Four times the painting work and memory of 512 px.',
  paintSizeHint_2048: 'Sharp seen from close. Sixteen times the painting work and memory of 512 px.',
  gameSound: 'Sound', gameSoundHint: 'Sound effects and music in games, with a soundtrack from the music model on this device.',
  skipStage: 'Skip',
  musicUnavailable: 'A generated soundtrack needs the music model. Install it in Audio to use it; composed music plays instead.',
  retryHint: 'Generate again from the same prompt and replace this result', retryKeepHint: 'Generate again from the same prompt. This result is tokenized, so it is kept and the new one is added',
  rebuild: 'Rebuild', rebuildHint: 'Build this result again with the current engine and update its preview', rebuildingShort: 'Rebuilding…', rebuilding: 'Rebuilding the scene with the current engine…',
  rebuilt: 'Rebuilt with the current engine. The preview is updated.', rebuildFailed: 'Could not rebuild this result: {reason}', rebuildNoPicture: 'no picture could be taken of the scene', rebuildGone: 'the result is no longer in the history', rebuildInterrupted: 'another scene was opened before its picture was taken',
  exportWeb: 'Web', exportWebHint: 'Save as one web page (.html) that plays in any browser', exportPreparing: 'Preparing the web page…',
  exportDone: 'Saved {name} ({size} MB). It plays from a file or any static host.', exportFailed: 'Web export failed: {reason}',
  publish: 'Publish', publishHint: 'Publish to IPFS and get a link to play', publishSetup: 'Set up IPFS storage in Ownership → Web3 Guide → Decentralized Storage to publish.',
  publishConfirm: 'Publish “{title}” ({size} MB) to IPFS? Anyone with the link can play it, and a published page cannot be taken back.',
  publishing: 'Publishing…', published: '“{title}” is published. It can take a minute to appear:', publishFailed: 'Publishing failed: {reason}', copyLink: 'Copy link', linkCopied: 'Copied', fullScreen: 'Full screen', exitFullScreen: 'Exit full screen',
  exploreClick: 'Click the scene to look around · W A S D to walk · Shift to run · Space to jump · C to crouch',
  exploreLocked: 'Mouse to look · W A S D to walk · Shift to run · Space to jump · C to crouch · Esc frees the mouse',
  exploreFlying: 'No ground to walk on here, so you fly · W A S D to move · Q / E down / up · Shift faster' });
Object.assign(fr, { production: 'Production', detailObjects: 'Détailler les objets', detailObjectsHint: 'Reconstruit chaque élément du niveau séparément, avec le détail d’un objet seul. Ajoute une génération par élément.',
  paintTextures: 'Peindre les textures', paintTexturesHint: 'Peint enseignes, images et surfaces sur mesure avec le modèle d’image Turbo de cet appareil.',
  paintSize: 'Résolution des textures', paintPixels: '{pixels} px', paintSizeAbout: 'Environ {minutes} min par peinture sur cet appareil.',
  paintSizeHint_512: 'La plus rapide à peindre et la plus légère à afficher. Floue vue de près.', paintSizeHint_1024: 'Nette à distance de marche. Quatre fois le travail de peinture et la mémoire de 512 px.',
  paintSizeHint_2048: 'Nette vue de près. Seize fois le travail de peinture et la mémoire de 512 px.',
  gameSound: 'Son', gameSoundHint: 'Effets sonores et musique dans les jeux, avec une bande-son du modèle musical de cet appareil.',
  skipStage: 'Passer',
  musicUnavailable: 'Une bande-son générée nécessite le modèle musical. Installez-le dans Audio ; une musique composée est jouée à la place.',
  retryHint: 'Générer à nouveau avec la même demande et remplacer ce résultat', retryKeepHint: 'Générer à nouveau avec la même demande. Ce résultat est tokenisé : il est conservé et le nouveau est ajouté',
  rebuild: 'Reconstruire', rebuildHint: 'Reconstruire ce résultat avec le moteur actuel et mettre à jour son aperçu', rebuildingShort: 'Reconstruction…', rebuilding: 'Reconstruction de la scène avec le moteur actuel…',
  rebuilt: 'Reconstruit avec le moteur actuel. L’aperçu est à jour.', rebuildFailed: 'Impossible de reconstruire ce résultat : {reason}', rebuildNoPicture: 'aucune image de la scène n’a pu être prise', rebuildGone: 'le résultat n’est plus dans l’historique', rebuildInterrupted: 'une autre scène a été ouverte avant la prise de vue',
  exportWeb: 'Web', exportWebHint: 'Enregistrer en une page web (.html) jouable dans tout navigateur', exportPreparing: 'Préparation de la page web…',
  exportDone: '{name} enregistré ({size} Mo). Jouable depuis un fichier ou tout hébergement statique.', exportFailed: 'Échec de l’export web : {reason}',
  publish: 'Publier', publishHint: 'Publier sur IPFS et obtenir un lien pour jouer', publishSetup: 'Configurez le stockage IPFS dans Ownership → Web3 Guide → Decentralized Storage pour publier.',
  publishConfirm: 'Publier « {title} » ({size} Mo) sur IPFS ? Toute personne ayant le lien pourra y jouer, et une page publiée ne peut pas être retirée.',
  publishing: 'Publication…', published: '« {title} » est publié. L’affichage peut prendre une minute :', publishFailed: 'Échec de la publication : {reason}', copyLink: 'Copier le lien', linkCopied: 'Copié' , fullScreen: 'Plein écran', exitFullScreen: 'Quitter le plein écran',
  exploreClick: 'Cliquez dans la scène pour regarder autour · Z Q S D pour marcher · Maj pour courir · Espace pour sauter · C pour s’accroupir',
  exploreLocked: 'Souris pour regarder · Z Q S D pour marcher · Maj pour courir · Espace pour sauter · C pour s’accroupir · Échap libère la souris',
  exploreFlying: 'Pas de sol où marcher ici : vous volez · Z Q S D pour avancer · A / E pour descendre / monter · Maj pour aller plus vite' });
// The viewer's renderer pill: why the scene shown is drawn with WebGPU or WebGL. The same English is in `gen3d/gpu.js`
// (`backendNote`) for a viewer mounted outside the app.
Object.assign(en, { rendererDrawn: 'This view is drawn with {name}.', rendererPartial: 'WebGPU was asked for and cannot draw all of this scene ({detail}).',
  rendererAsked: 'This view always uses WebGL.', rendererUnavailable: 'This device has no WebGPU graphics adapter, so WebGL draws.',
  rendererFailed: 'WebGPU did not start on this device, so WebGL draws until the app is restarted ({detail}).',
  rendererScene: 'This scene brings shaders that only WebGL can draw ({detail}).' });
Object.assign(fr, { rendererDrawn: 'Cette vue est dessinée avec {name}.', rendererPartial: 'WebGPU a été demandé et ne peut pas dessiner toute cette scène ({detail}).',
  rendererAsked: 'Cette vue utilise toujours WebGL.', rendererUnavailable: 'Cet appareil n’a pas de carte graphique compatible WebGPU : WebGL dessine.',
  rendererFailed: 'WebGPU n’a pas démarré sur cet appareil : WebGL dessine jusqu’au redémarrage de l’application ({detail}).',
  rendererScene: 'Cette scène apporte des shaders que seul WebGL sait dessiner ({detail}).' });
Object.assign(en, { generationLog: 'Generation log', logSaved: 'Saved to history', logFailed: 'failed: {reason}', logRunning: 'not finished', logCut: 'stopped at the context limit',
  logTokens: '{count} tokens', logSpeed: '{speed} tok/s', contextSize: '{size} context', previewMissing: 'No preview yet. Open this result to take one.' });
Object.assign(fr, { generationLog: 'Journal de génération', logSaved: 'Enregistré dans l’historique', logFailed: 'échec : {reason}', logRunning: 'non terminé', logCut: 'arrêté à la limite du contexte',
  logTokens: '{count} jetons', logSpeed: '{speed} tok/s', contextSize: 'contexte de {size}', previewMissing: 'Pas encore d’aperçu. Ouvrez ce résultat pour en prendre un.' });
// The viewer's edit mode (gen3d/SceneEditor.vue): what a click selects, and what is offered for it.
Object.assign(en, { editScene: 'Edit', editBackground: 'Background', editUndo: 'Undo last edit', editClose: 'Close', editStop: 'Stop', editOptions: 'Suggestions',
  editHint: 'Click an object, a surface or the sky to change it.', editHintObject: 'Click the object or one of its surfaces to change it.',
  editKind_object: 'Object', editKind_surface: 'Surface', editKind_background: 'Around the level', editUnnamed: 'Object',
  editRepaint: 'Repaint surface', editRepaintHint: 'Paint this surface again with the image model on this device', editRegenerate: 'Regenerate',
  editPromptObject: 'What should stand here?', editPromptBackground: 'What should surround the level?',
  editNeedsModel: 'Available once the language model is downloaded.', editNoPaint: 'Nothing here can be repainted.',
  editWriting: 'Writing {what}…', editBuilding: 'Building {what} in place…', editPainting: 'Painting the surface…', editPaintingAbout: 'Painting the surface, about {minutes} min…', editSaving: 'Saving the scene…',
  editSaved: 'Saved. The scene in your history carries this edit.', editUndone: 'Edit undone.', editStopped: 'Stopped. The scene is unchanged.',
  editFailed: 'This edit could not be made: {reason} The scene is unchanged.', editPaintModel: 'Repainting needs the Turbo image model. It is listed under Download Required.',
  editPaintRefused: 'The image model did not return a surface. Try again.', editPaintBusy: 'Another image is being generated. Try again when it ends.', editPaintSlow: 'The image model on this device did not finish the painting in time and was stopped. The scene is unchanged.',
  editTask: 'Edit: {what}', editTaskRepaint: 'Repaint: {what}', editTaskPaint: 'Paint the scene',
  editPaintWaiting: 'Paint {count} surface | Paint {count} surfaces', editPaintWaitingHint: 'Paint what waits for it at {pixels} px, with the image model on this device. Nothing is painted in edit mode until you ask.',
  editSavedUnpainted: 'Saved. What is new is not painted yet: choose Paint when you want it.', editPainted: 'Painted. The scene in your history carries its new picture.',
  editPaintingAll: 'Painting the scene…', editPaintingOf: 'Painting {index} of {total}…', editPaintingOfAbout: 'Painting {index} of {total}, about {minutes} min…',
  editOption_oak: 'Old oak', editOption_palm: 'Palm tree', editOption_pine: 'Tall pine', editOption_blossom: 'Cherry tree in blossom', editOption_deadTree: 'Dead tree', editOption_willow: 'Weeping willow',
  editOption_cottage: 'Stone cottage', editOption_watchtower: 'Watchtower', editOption_windmill: 'Windmill', editOption_lighthouse: 'Lighthouse', editOption_shrine: 'Small shrine', editOption_marketStall: 'Market stall',
  editOption_statue: 'Weathered statue', editOption_well: 'Stone well', editOption_campfire: 'Campfire', editOption_standingStones: 'Standing stones', editOption_crystal: 'Crystal outcrop', editOption_ruin: 'Ruined wall',
  editOption_rowBoat: 'Rowing boat', editOption_sailBoat: 'Sailing boat', editOption_cart: 'Hay cart', editOption_raft: 'Log raft', editOption_wreck: 'Shipwreck',
  editOption_lantern: 'Hanging lantern', editOption_streetLamp: 'Street lamp', editOption_brazier: 'Iron brazier', editOption_barrels: 'Stack of barrels', editOption_crates: 'Pile of crates',
  editOption_chest: 'Treasure chest', editOption_bench: 'Wooden bench', editOption_fountain: 'Stone fountain', editOption_stoneArch: 'Stone arch', editOption_woodenBridge: 'Wooden footbridge', editOption_signpost: 'Signpost',
  editBackground_openSea: 'Open sea to the horizon', editBackground_coralAtoll: 'Coral reef atoll', editBackground_mountains: 'Mountain range', editBackground_snowyPeaks: 'Snowy peaks',
  editBackground_cityskyline: 'City skyline', editBackground_forest: 'Dense forest', editBackground_desertDunes: 'Desert dunes', editBackground_rollingHills: 'Rolling hills', editBackground_nightSky: 'Dark hills under a night sky' });
Object.assign(fr, { editScene: 'Modifier', editBackground: 'Arrière-plan', editUndo: 'Annuler la dernière modification', editClose: 'Fermer', editStop: 'Arrêter', editOptions: 'Suggestions',
  editHint: 'Cliquez sur un objet, une surface ou le ciel pour le modifier.', editHintObject: 'Cliquez sur l’objet ou l’une de ses surfaces pour le modifier.',
  editKind_object: 'Objet', editKind_surface: 'Surface', editKind_background: 'Autour du niveau', editUnnamed: 'Objet',
  editRepaint: 'Repeindre la surface', editRepaintHint: 'Repeindre cette surface avec le modèle d’image de cet appareil', editRegenerate: 'Régénérer',
  editPromptObject: 'Que doit-il y avoir ici ?', editPromptBackground: 'Que doit-il y avoir autour du niveau ?',
  editNeedsModel: 'Disponible une fois le modèle de langage téléchargé.', editNoPaint: 'Rien ici ne peut être repeint.',
  editWriting: 'Écriture de {what}…', editBuilding: 'Construction de {what} à sa place…', editPainting: 'Peinture de la surface…', editPaintingAbout: 'Peinture de la surface, environ {minutes} min…', editSaving: 'Enregistrement de la scène…',
  editSaved: 'Enregistré. La scène de votre historique contient cette modification.', editUndone: 'Modification annulée.', editStopped: 'Arrêté. La scène est inchangée.',
  editFailed: 'Cette modification n’a pas pu être faite : {reason} La scène est inchangée.', editPaintModel: 'Repeindre nécessite le modèle d’image Turbo. Il figure dans « Téléchargement requis ».',
  editPaintRefused: 'Le modèle d’image n’a pas rendu une surface. Réessayez.', editPaintBusy: 'Une autre image est en cours de génération. Réessayez lorsqu’elle sera terminée.', editPaintSlow: 'Le modèle d’image de cet appareil n’a pas terminé la peinture à temps et a été arrêté. La scène est inchangée.',
  editTask: 'Modification : {what}', editTaskRepaint: 'Peinture : {what}', editTaskPaint: 'Peindre la scène',
  editPaintWaiting: 'Peindre {count} surface | Peindre {count} surfaces', editPaintWaitingHint: 'Peindre ce qui attend en {pixels} px, avec le modèle d’image de cet appareil. Rien n’est peint en mode modification sans votre demande.',
  editSavedUnpainted: 'Enregistré. Ce qui est nouveau n’est pas encore peint : choisissez Peindre quand vous le souhaitez.', editPainted: 'Peint. La scène de votre historique porte sa nouvelle image.',
  editPaintingAll: 'Peinture de la scène…', editPaintingOf: 'Peinture {index} sur {total}…', editPaintingOfAbout: 'Peinture {index} sur {total}, environ {minutes} min…',
  editOption_oak: 'Vieux chêne', editOption_palm: 'Palmier', editOption_pine: 'Grand pin', editOption_blossom: 'Cerisier en fleurs', editOption_deadTree: 'Arbre mort', editOption_willow: 'Saule pleureur',
  editOption_cottage: 'Chaumière en pierre', editOption_watchtower: 'Tour de guet', editOption_windmill: 'Moulin à vent', editOption_lighthouse: 'Phare', editOption_shrine: 'Petit sanctuaire', editOption_marketStall: 'Étal de marché',
  editOption_statue: 'Statue patinée', editOption_well: 'Puits en pierre', editOption_campfire: 'Feu de camp', editOption_standingStones: 'Pierres levées', editOption_crystal: 'Affleurement de cristal', editOption_ruin: 'Mur en ruine',
  editOption_rowBoat: 'Barque', editOption_sailBoat: 'Voilier', editOption_cart: 'Charrette de foin', editOption_raft: 'Radeau de rondins', editOption_wreck: 'Épave',
  editOption_lantern: 'Lanterne suspendue', editOption_streetLamp: 'Réverbère', editOption_brazier: 'Brasero en fer', editOption_barrels: 'Pile de tonneaux', editOption_crates: 'Tas de caisses',
  editOption_chest: 'Coffre au trésor', editOption_bench: 'Banc en bois', editOption_fountain: 'Fontaine en pierre', editOption_stoneArch: 'Arche de pierre', editOption_woodenBridge: 'Passerelle en bois', editOption_signpost: 'Poteau indicateur',
  editBackground_openSea: 'Mer ouverte jusqu’à l’horizon', editBackground_coralAtoll: 'Atoll de corail', editBackground_mountains: 'Chaîne de montagnes', editBackground_snowyPeaks: 'Sommets enneigés',
  editBackground_cityskyline: 'Ligne de toits d’une ville', editBackground_forest: 'Forêt dense', editBackground_desertDunes: 'Dunes du désert', editBackground_rollingHills: 'Collines vallonnées', editBackground_nightSky: 'Collines sombres sous un ciel de nuit' });
// The two panels over the canvas: what is generated, and how the scene on show is displayed.
Object.assign(en, { panelCreate: 'Generation', panelView: 'Scene display', panelViewHint: 'Applies at once to the scene on show' });
Object.assign(fr, { panelCreate: 'Génération', panelView: 'Affichage de la scène', panelViewHint: 'S’applique aussitôt à la scène affichée' });
// The language model a generation is written with: one choice drives the planner and the code writer.
Object.assign(en, { model: 'Model',
  modelHint_inkling_q2: 'Quickest, and the lightest on memory. {size} download.',
  modelHint_inkling_q4: 'More careful geometry and code than Q2, at about twice the memory. {size} download.',
  modelHint_inkling_q8: 'Inkling at nearly full precision, offered because this device fits it. {size} download.',
  modelHint_qwen4: 'The strongest planner and code writer here, with built-in multi-token prediction for faster writing. Needs about 28 GB of memory; its n-gram table is read from disk. {size} download.' });
Object.assign(fr, { model: 'Modèle',
  modelHint_inkling_q2: 'Le plus rapide, et le plus léger en mémoire. Téléchargement de {size}.',
  modelHint_inkling_q4: 'Géométrie et code plus soignés que Q2, pour environ deux fois la mémoire. Téléchargement de {size}.',
  modelHint_inkling_q8: 'Inkling en précision presque complète, proposé parce que cet appareil le permet. Téléchargement de {size}.',
  modelHint_qwen4: 'Le meilleur planificateur et rédacteur de code proposé ici, avec prédiction de plusieurs jetons intégrée pour écrire plus vite. Demande environ 28 Go de mémoire ; sa table de n-grammes est lue sur le disque. Téléchargement de {size}.' });
export const levelEditorMessages={en:{levelEditor:en},fr:{levelEditor:fr}};
