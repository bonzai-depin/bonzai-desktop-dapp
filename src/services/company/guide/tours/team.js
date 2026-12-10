/** Guided tours: team. Targets are `data-tour` attributes in CompanyDashboard.vue, CompanyMission.vue and AgentWorkersPanel.vue. */
export default {
  "org": {
    steps: [
      { target: "org-count", title: "Les membres en poste", text: "Le nombre de membres qui tiennent un rôle dans cette équipe." },
      { target: "org-actions", title: "Agrandir l’équipe", text: "Ajoutez un membre à un rôle encore libre." },
      { target: "org-hire", title: "Faire appel à un spécialiste", text: "Ouvre, sous les rôles, les spécialistes proposés par d’autres personnes connectées. Vous payez à la tâche approuvée ; les membres de l’équipe restent gratuits." },
      { target: "org-specialists", title: "Spécialistes engagés", text: "Les spécialistes extérieurs auxquels l’équipe a déjà fait appel. Un clic sur l’un d’eux rouvre leurs missions." },
      { target: "org-members", title: "Une carte par membre", text: "Son rôle, son réglage et le nombre de tâches qui l’attendent. Le bouton de lecture lui fait prendre tout de suite la tâche suivante." },
    ],
  },
  "register": {
    steps: [
      { target: "register-head", title: "Un registre pour toute l’entreprise", text: "Le nombre de faits tirés des fiches de vos équipes. Le code les lit dans les dossiers ; aucun modèle n’en écrit." },
      { target: "register-disputes", title: "Quand deux dossiers ne s’accordent pas", text: "Les deux valeurs restent, avec leur source. Choisissez la bonne : d’ici là, aucune équipe n’utilise l’une ou l’autre." },
      { target: "register-filter", title: "Trier et chercher", text: "Affichez un seul type de fiche, ou tapez un nom, une adresse, un numéro." },
      { target: "register-list", title: "Chaque valeur et sa source", text: "Sous chaque valeur : l’équipe, la fiche et la date de sa dernière modification." },
      { target: "register-teams", title: "Les équipes de cette entreprise", text: "Les équipes qui facturent sous le même SIREN lisent un seul registre. Réunissez une autre équipe ici ou séparez-la : deux entreprises ne sont jamais comparées." },
    ],
  },
  "mission": {
    steps: [
      { target: "mission-objective", title: "La mission", text: "L’objectif général de l’équipe. Le coordinateur s’en sert pour organiser le travail." },
      { target: "mission-instructions", title: "Consignes permanentes", text: "Les priorités, les contraintes et les exigences à respecter dans chaque tâche." },
      { target: "mission-save", title: "Enregistrer ou annuler", text: "Rien ne change tant que vous n’avez pas enregistré. Le second bouton revient au dernier texte enregistré." },
      { target: "mission-outcomes", title: "Objectifs en cours", text: "Les objectifs que l’équipe poursuit en ce moment. Le bouton en dessous ouvre la liste des tâches." },
    ],
  },
  "issues": {
    steps: [
      { target: "issues-head", title: "Compter et créer", text: "Le nombre de tâches de l’équipe, et le bouton pour en créer une nouvelle." },
      { target: "issues-planning", title: "Travail récurrent", text: "Programmez une tâche qui revient chaque jour, chaque semaine ou chaque mois. C’est aussi ici que vous confirmez qu’un objectif terminé est bien atteint." },
      { target: "issues-search", title: "Rechercher", text: "Tapez un mot pour retrouver une tâche." },
      { target: "issues-filters", title: "Filtrer par état", text: "Affichez toutes les tâches, celles en cours, celles qui demandent votre attention ou celles qui sont terminées. Le chiffre indique combien il y en a." },
      { target: "issues-list", title: "La liste des tâches", text: "Chaque ligne montre l’état, le responsable et l’avancement. À droite, lancez la tâche, annulez-la, rouvrez-la ou ouvrez son résultat." },
    ],
  },
  "domain": {
    steps: [
      { target: "domain-brief", title: "À quoi sert cette file", text: "Le type de travail rangé dans ce domaine." },
      { target: "issues-head", title: "Compter et créer", text: "Le nombre de tâches affichées ici, et le bouton pour en créer une nouvelle." },
      { target: "issues-filters", title: "Filtrer par état", text: "Gardez seulement les tâches en cours, celles qui demandent votre attention ou celles qui sont terminées." },
      { target: "issues-list", title: "Les tâches du domaine", text: "L’état, le responsable et l’avancement de chaque tâche. Le menu à droite la déplace vers un autre domaine ou vers la liste générale." },
    ],
  },
  "deliverables": {
    steps: [
      { target: "deliverables-tabs", title: "Les types de résultats", text: "Passez des créations et fichiers à l’historique des tâches. Certaines équipes ont aussi leurs documents et fiches." },
      { target: "deliverables-tab-assets", title: "Créations et fichiers", text: "Cliquez ici pour voir tout ce que l’équipe a produit et enregistré.", click: true },
      { target: "deliverables-library", title: "La bibliothèque", text: "Cherchez un résultat, filtrez par type, puis choisissez-le dans la liste pour l’afficher." },
      { target: "deliverables-tab-work", title: "Historique des tâches", text: "Cliquez ici pour voir les tâches que l’équipe a terminées.", click: true },
      { target: "deliverables-history", title: "Le détail d’une tâche terminée", text: "Ouvrez une ligne pour lire l’objectif, ce qui a été fait étape par étape, et télécharger les résultats enregistrés." },
      { target: "deliverables-tab-documents", title: "Documents et fiches", text: "Cliquez ici pour retrouver les documents et les fiches de l’activité.", click: true },
    ],
  },
  "charter": {
    steps: [
      { target: "charter-nav", title: "Les catégories de réglages", text: "Chaque catégorie regroupe quelques réglages. La première, ouverte à l’arrivée, contient le nom de l’équipe." },
      { target: "charter-tab-style", title: "Façon de travailler", text: "Cliquez pour choisir le ton de l’équipe, sa langue de travail et le niveau de détail de ses réponses.", click: true },
      { target: "charter-tab-money", title: "Garde-fous financiers", text: "Cliquez pour fixer la devise, la réserve à ne pas entamer et le plafond de dépense à chaque passage.", click: true },
      { target: "charter-tab-autonomy", title: "Autonomie et mémoire", text: "Cliquez pour régler la liberté laissée à l’équipe, ce qu’elle retient des conversations, le fuseau horaire et le point quotidien.", click: true },
      { target: "charter-tab-cadence", title: "Rythme de travail", text: "Cliquez pour régler, en minutes, à quelle fréquence le coordinateur et les membres reprennent leur travail.", click: true },
      { target: "charter-actions", title: "Enregistrer les réglages", text: "Vos changements ne s’appliquent qu’après l’enregistrement. Le second bouton rétablit les derniers réglages enregistrés." },
    ],
  },
  "market": {
    steps: [
      { target: "market-offers", title: "Le marché des agents", text: "Les spécialistes proposés par d’autres personnes connectées. Vous payez à la tâche approuvée ; les membres de votre équipe restent gratuits." },
      { target: "market-actions", title: "Chercher ou proposer", text: "Lancez une recherche des agents disponibles, ou proposez votre propre agent aux autres." },
      { target: "market-search", title: "Trouver une compétence", text: "Tapez un besoin pour filtrer les offres. Choisissez-en une pour voir ce qu’elle comprend et rédiger votre demande." },
      { target: "market-empty", title: "Aucune offre pour l’instant", text: "Seules les offres vérifiées de personnes connectées apparaissent ici. Connectez-vous au réseau, puis relancez la recherche." },
      { target: "market-provider", title: "Travailler pour d’autres", text: "Dépliez ce bloc pour autoriser cet appareil à rendre service, avec les seules capacités que vous choisissez. Vos données privées restent chez vous." },
      { target: "market-jobs", title: "Missions et paiements", text: "Les missions payantes : ce qui a été confié, livré et payé. Ce bloc n’apparaît que si un portefeuille est connecté." },
    ],
  },
};
