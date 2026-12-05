/** Guided tours: workspace. Targets are `data-tour` attributes in the named components. */
export default {
  // CompanyToday.vue
  "overview": {
    steps: [
      { target: "overview-brief", title: "La mission et vos deux raccourcis", text: "Le rappel de ce que l’équipe doit accomplir. À droite, confiez-lui un document ou écrivez-lui une consigne." },
      { target: "overview-metrics", title: "L’état du travail en quatre chiffres", text: "Le travail en cours, ce qui attend votre validation, ce qui est bloqué et ce qui est terminé. Cliquez sur un chiffre pour ouvrir la liste correspondante." },
      { target: "overview-next-actions", title: "Les prochaines actions", text: "Les tâches à suivre en priorité : d’abord celles qui sont bloquées, puis celles en cours et en attente. Cliquez sur une tâche pour l’ouvrir." },
      { target: "overview-workspaces", title: "Les espaces de l’équipe", text: "Un accès direct aux autres écrans de l’équipe, sans passer par les onglets." },
      { target: "overview-recent", title: "Les derniers résultats", text: "Les cinq derniers travaux terminés. Cliquez sur l’un d’eux pour voir ce que l’équipe a produit." },
    ],
  },
  // CompanyInbox.vue (review queue) and CompanyIntake.vue (files and emails)
  "approvals": {
    steps: [
      { target: "inbox-queue", title: "Ce qui attend votre accord", text: "Cliquez sur cet onglet : il réunit ce que l’équipe vous demande de valider avant d’agir.", click: true },
      { target: "approvals-queue-count", title: "Combien de décisions vous attendent", text: "Le nombre d’éléments en attente de votre réponse. Tant que vous n’avez pas répondu, l’équipe ne fait pas l’action demandée." },
      { target: "approvals-queue-layout", title: "Lire, puis décider", text: "Choisissez une demande dans la liste pour lire ce que l’équipe veut faire, puis approuvez ou refusez. Quand rien n’attend, cet espace vous le dit." },
      { target: "inbox-files", title: "Fichiers et emails", text: "Cliquez sur cet onglet : c’est ici que vous confiez des documents à l’équipe et que vous vérifiez ce qu’elle y a lu.", click: true },
      { target: "approvals-files-import", title: "Confier des documents", text: "Importez des fichiers ou un dossier entier, ou reliez une boîte email. Le mode d’import précise s’il s’agit du travail courant ou d’une reprise d’historique." },
      { target: "approvals-files-list", title: "Vos imports", text: "Chaque fichier ou email importé, avec son état. Ouvrez-en un pour vérifier ce que l’équipe en a tiré avant de l’enregistrer." },
    ],
  },
  // CompanyWorkflowStudio.vue
  "studio": {
    steps: [
      { target: "studio-identity", title: "Ce que produit cette équipe", text: "Le nom du travail que l’équipe sait réaliser, et le résultat que vous pouvez en attendre." },
      { target: "studio-new-task", title: "Lancer une nouvelle tâche", text: "Ouvre le formulaire d’une nouvelle tâche : vous y indiquez vos éléments de départ et le résultat que vous attendez." },
      { target: "studio-stages", title: "Les étapes et les compteurs", text: "Le chemin d’une tâche : la demande, la production, puis votre vérification. À côté, le nombre de tâches en cours, en attente de vous et terminées." },
      { target: "studio-work", title: "Le travail en cours", text: "Les tâches ouvertes et leur état. Cliquez sur une tâche pour la poursuivre ou voir où elle en est." },
      { target: "studio-worker", title: "Qui fait le travail", text: "Le membre de l’équipe chargé des nouvelles tâches. Si l’équipe en compte plusieurs, choisissez-le ici." },
      { target: "studio-results", title: "Les résultats enregistrés", text: "Les derniers fichiers produits. Le bouton en dessous ouvre la liste complète, pour les consulter et les télécharger." },
    ],
  },
  // CompanyLiveFeed.vue
  "activity": {
    steps: [
      { target: "activity-stream", title: "Le fil de l’activité", text: "Chaque action de l’équipe, au fil du temps. Cliquez sur une ligne pour en voir le détail." },
      { target: "activity-member-filter", title: "Un seul membre à la fois", text: "Choisissez un membre pour ne voir que ce qu’il a fait." },
      { target: "activity-search", title: "Rechercher dans l’activité", text: "Tapez un mot pour retrouver une action précise." },
      { target: "activity-filters", title: "Trier par type d’événement", text: "Ne gardez qu’un type d’événement : le travail, les actions, les résultats… Le chiffre indique combien il y en a." },
      { target: "activity-export", title: "Garder une trace", text: "Enregistre le journal complet de l’équipe dans un fichier, pour conserver la preuve de ce qui a été fait." },
    ],
  },
  // CompanyGoalRoom.vue
  "command": {
    steps: [
      { target: "command-timeline", title: "La conversation avec l’équipe", text: "Vos demandes, les réponses de l’équipe et l’avancement des tâches qui en découlent. Ses questions pour vous apparaissent ici aussi." },
      { target: "command-composer", title: "Écrire à l’équipe", text: "Décrivez le résultat voulu, le contexte utile et les limites à respecter, puis envoyez. L’équipe organise le travail à partir de votre message." },
      { target: "command-other-team", title: "Demander à une autre équipe", text: "Ouvre un message destiné à une autre de vos équipes, quand le travail dépend d’elle." },
      { target: "command-attention", title: "Ce qui vous attend", text: "Les décisions que l’équipe attend de vous. Ouvrez-les pour les examiner, ou écartez-en une avec la croix." },
      { target: "command-progress", title: "L’avancement", text: "Les objectifs en cours, le travail terminé, les résultats enregistrés et les décisions en attente, en un coup d’œil." },
      { target: "command-team", title: "Les membres de l’équipe", text: "Qui compose l’équipe et à quel poste. Le bouton à droite ouvre l’écran où vous la gérez." },
    ],
  },
  // CompanyConnectors.vue
  "connectors": {
    steps: [
      { target: "connectors-health", title: "L’état de vos connexions", text: "Combien d’outils fonctionnent, attendent une connexion ou sont en panne. Cliquez sur un chiffre pour ne voir que ceux-là." },
      { target: "connectors-suggested", title: "Les outils conseillés", text: "Les outils dont cette équipe a besoin pour son travail et qui ne sont pas encore ajoutés." },
      { target: "connectors-list", title: "Les outils déjà ajoutés", text: "Chaque outil de l’équipe et son état. Connectez votre compte, retirez l’accès ou supprimez l’outil depuis sa ligne." },
      { target: "connectors-search", title: "Chercher un outil", text: "Tapez le nom d’un outil pour le retrouver dans la liste ci-dessous." },
      { target: "connectors-categories", title: "Parcourir par domaine", text: "Affichez seulement les outils de finance, de relation client, de communication ou d’exploitation." },
      { target: "connectors-catalog", title: "Tous les outils disponibles", text: "Choisissez un outil pour l’ajouter à l’équipe, puis connectez votre compte. Une coche signale ceux qui sont déjà ajoutés." },
    ],
  },
};
