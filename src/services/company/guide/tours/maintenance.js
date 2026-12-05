/** Guided tours: maintenance. Targets are `data-tour` attributes in CompanyGmao.vue (tab targets: CompanyGmaoSettings.vue). */
export default {
  "today": {
    steps: [
      { target: "today-brief", title: "Le point du jour", text: "Ce qui vous attend aujourd’hui : les décisions à prendre et les points à surveiller. Chaque chiffre ouvre les dossiers qu’il compte." },
      { target: "today-client-filter", title: "Un client ou tous", text: "Choisissez un client pour ne voir que ses dossiers, ou gardez « Tous les clients » pour une vue d’ensemble." },
      { target: "today-metrics", title: "Les chiffres clés", text: "Interventions ouvertes, à planifier, en attente de pièces ou de preuve du client. Un clic sur un chiffre ouvre la liste correspondante." },
      { target: "today-actions", title: "Actions à traiter", text: "Les dossiers qui demandent une action, avec leur prochaine étape. « Analyser » relance les contrôles et prépare des propositions à vérifier." },
      { target: "today-agenda", title: "À l’agenda", text: "Les interventions planifiées aujourd’hui, puis ce qui attend votre accord : messages préparés et documents reçus." },
    ],
  },
  "schedule": {
    steps: [
      { target: "schedule-route-planner", title: "Planifier une tournée", text: "Dépliez ce bloc pour enchaîner plusieurs interventions d’un technicien dans la journée, avec les temps de trajet entre chacune." },
      { target: "schedule-toolbar", title: "Période et filtres", text: "Changez de période, filtrez par site ou par intervenant, affichez le mois, la semaine ou une liste. Un bouton prépare les visites préventives des 90 prochains jours." },
      { target: "schedule-legend", title: "Le code couleur", text: "Chaque couleur correspond à l’avancement d’une intervention. Vous la retrouvez sur les créneaux du calendrier." },
      { target: "schedule-calendar", title: "Le calendrier", text: "Chaque intervention apparaît à sa date, avec son heure et son intervenant. Cliquez sur un créneau pour ouvrir le dossier." },
      { target: "schedule-unplanned", title: "À planifier", text: "Les dossiers ouverts qui n’ont pas encore de créneau. Cliquez sur l’un d’eux pour lui donner une date et un intervenant." },
    ],
  },
  "work-orders": {
    steps: [
      { target: "work-orders-new", title: "Nouvelle intervention", text: "Créez ici un dossier d’intervention pour un client et un site, qu’il s’agisse d’une panne ou d’une visite prévue." },
      { target: "work-orders-filters", title: "Rechercher et filtrer", text: "Retrouvez une intervention par numéro, client, site ou équipement. Filtrez par état, ou séparez le préventif du correctif." },
      { target: "work-orders-table", title: "Toutes vos interventions", text: "Chaque ligne indique le client, le site, la date, l’intervenant et l’avancement. Cliquez sur une ligne pour ouvrir le dossier complet." },
      { target: "work-orders-register", title: "Le registre", text: "Ce bouton exporte le registre hebdomadaire de vos interventions dans un fichier." },
    ],
  },
  "clients": {
    steps: [
      { target: "clients-add", title: "Vos clients", text: "Le nombre de clients suivis, et le bouton pour en ajouter un nouveau." },
      { target: "clients-list", title: "Une fiche par client", text: "Contact, sites, contrats et interventions ouvertes de chaque client. Depuis sa fiche, ajoutez un site ou un contrat, ou ouvrez ses dossiers." },
      { target: "clients-empty", title: "Aucun client pour l’instant", text: "Ajoutez votre premier client : ses contacts, ses contrats et ses sites seront ensuite accessibles depuis chaque intervention." },
      { target: "clients-site-names", title: "Les noms de sites", text: "Dépliez ce bloc pour indiquer les autres noms sous lesquels un site apparaît dans vos documents, afin qu’il soit toujours reconnu." },
      { target: "clients-pricing", title: "Les tarifs des contrats", text: "Dépliez ce bloc pour consulter et préparer les tarifs de chaque contrat, version par version, avec leur période de validité." },
    ],
  },
  "parts": {
    steps: [
      { target: "parts-heading", title: "Demandes de pièces", text: "Toutes les pièces demandées pour vos interventions sont suivies ici, de la demande jusqu’à la réception." },
      { target: "parts-board", title: "Quatre étapes", text: "Chaque demande avance de colonne en colonne : à prendre en charge, devis et commande, en approvisionnement, puis prête pour le terrain." },
      { target: "parts-supplier", title: "Ajouter un fournisseur", text: "Enregistrez un fournisseur pour pouvoir le choisir ensuite lorsque vous traitez une demande." },
    ],
  },
  "operations-settings": {
    steps: [
      { target: "operations-settings-automation", title: "Ce que l’équipe fait seule", text: "Rien n’est automatique sans votre autorisation. Décidez ici ce que l’équipe peut faire sans vous consulter." },
      { target: "operations-settings-routing", title: "Qui reçoit les demandes de pièces", text: "Choisissez l’équipe et la personne qui reçoivent les nouvelles demandes de pièces, ou gardez une affectation à la main." },
      { target: "operations-settings-controls", title: "Contrôles du contrat", text: "Choisissez un site pour voir les contrôles que son contrat impose et ce qui reste à faire." },
      { target: "operations-settings-reference", title: "Vos données de référence", text: "Équipements, visites préventives, conformité, astreintes, tarifs, fournisseurs : chaque rubrique se choisit dans le menu de gauche." },
      { target: "operations-settings-tab-plans", title: "Le préventif", text: "Cliquez sur « Préventif » : une gamme définit les contrôles, les équipements concernés et la fréquence des visites.", click: true },
      { target: "operations-settings-tab-rates", title: "Les tarifs", text: "Cliquez sur « Tarifs » : vos montants, franchises et coefficients de référence, à vérifier pour chaque contrat et chaque devis.", click: true },
    ],
  },
};
