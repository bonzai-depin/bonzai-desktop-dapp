/** Guided tours: business. Targets are `data-tour` attributes in the named components. */
export default {
  // CompanyBilling.vue
  billing: {
    steps: [
      {
        target: "billing-modes",
        title: "Les quatre rubriques",
        text: "La facturation se range en quatre rubriques : les factures clients, les contrats de facturation, la sous-traitance et les clients. Le bouton à droite crée un élément dans la rubrique ouverte.",
      },
      {
        target: "billing-list",
        title: "La liste des factures",
        text: "Cherchez une facture, filtrez par état, puis cliquez sur une ligne : ses montants, ses prochaines étapes et ses justificatifs s’affichent à droite.",
      },
      {
        target: "billing-accounting",
        title: "Le fichier pour la comptabilité",
        text: "Les factures transmises se regroupent ici dans un fichier d’écritures à importer dans votre logiciel de comptabilité. Rien n’est envoyé : vous l’importez vous-même.",
      },
      {
        target: "billing-tab-profiles",
        title: "Contrats de facturation",
        text: "Cliquez ici pour voir les conditions de facturation convenues pour chaque contrat : elles servent à préparer ses factures.",
        click: true,
      },
      {
        target: "billing-tab-subcontractors",
        title: "Sous-traitance",
        text: "Cliquez ici pour suivre les dossiers de vos sous-traitants et ranger leurs justificatifs.",
        click: true,
      },
      {
        target: "billing-tab-customers",
        title: "Clients",
        text: "Cliquez ici pour retrouver la fiche de chaque client que vous facturez.",
        click: true,
      },
    ],
  },

  // CompanyPurchasing.vue
  purchasing: {
    steps: [
      {
        target: "purchasing-sections",
        title: "Les rubriques des achats",
        text: "Les achats se rangent en cinq rubriques : logistique et marge, demandes, stock, matériel et fournisseurs. La recherche à côté porte sur la rubrique ouverte.",
      },
      {
        target: "purchasing-tab-requests",
        title: "Demandes d’achat",
        text: "Cliquez ici pour voir les demandes d’achat. Chacune se suit du besoin jusqu’à la réception : devis des fournisseurs, validation, commande.",
        click: true,
      },
      {
        target: "purchasing-tab-stock",
        title: "Stock",
        text: "Cliquez ici pour voir les articles en stock, les quantités disponibles et ceux qui passent sous leur minimum.",
        click: true,
      },
      {
        target: "purchasing-tab-equipment",
        title: "Matériel",
        text: "Cliquez ici pour voir le matériel de l’entreprise : qui le détient, son échéance, et de quoi l’emprunter, le restituer ou signaler un défaut.",
        click: true,
      },
      {
        target: "purchasing-tab-suppliers",
        title: "Fournisseurs",
        text: "Cliquez ici pour voir vos fournisseurs, leur région et les marques qu’ils distribuent.",
        click: true,
      },
      {
        target: "purchasing-actions",
        title: "Créer, régler, contrôler",
        text: "Le bouton principal crée un élément dans la rubrique ouverte. « Revues » rassemble les points à contrôler, et l’icône de réglage ouvre les paramètres des achats.",
      },
    ],
  },

  // CompanySales.vue
  sales: {
    steps: [
      {
        target: "sales-heading",
        title: "Ouvrir un dossier client",
        text: "Chaque demande, renouvellement ou réclamation devient un dossier. Dites-le en une phrase : l’équipe remplit la fiche, vous confirmez ou corrigez.",
      },
      {
        target: "sales-metrics",
        title: "Où en sont vos ventes",
        text: "Les dossiers ouverts, les relances à effectuer, les devis en cours et les ventes acceptées. Cliquez sur un chiffre pour ne garder que ces dossiers dans la liste.",
      },
      {
        target: "sales-case-list",
        title: "Vos dossiers clients",
        text: "Cherchez un dossier puis cliquez dessus pour l’ouvrir. Chaque ligne rappelle le client, l’étape en cours et la date du prochain suivi.",
      },
      {
        target: "sales-case-form",
        title: "Le dossier ouvert",
        text: "Notez ici la demande du client, le montant du devis, la date du prochain suivi et l’étape atteinte, puis enregistrez.",
      },
      {
        target: "sales-handoff",
        title: "Passer le relais",
        text: "Une fois la vente acceptée, choisissez l’équipe et le membre qui réaliseront les travaux pour leur transmettre ce qui a été convenu.",
      },
    ],
  },

  // CompanyGrants.vue
  grants: {
    steps: [
      {
        target: "grants-sections",
        title: "Trois espaces",
        text: "Les dossiers de subvention, les documents de l’entreprise, et un raccourci vers le dépôt de fichiers et d’e-mails.",
      },
      {
        target: "grants-list",
        title: "Vos dossiers",
        text: "Cherchez un dossier ou créez-en un. Cliquez sur une ligne pour l’ouvrir à droite, avec son avancement et sa prochaine échéance.",
      },
      {
        target: "grant-tab-documents",
        title: "Les pièces du dossier",
        text: "Cliquez ici pour choisir les pièces exigées, joindre celles que vous avez déjà et voir celles qui manquent.",
        click: true,
      },
      {
        target: "grant-tab-followup",
        title: "Le suivi",
        text: "Cliquez ici pour voir les étapes déjà franchies et confirmer la suivante, justificatif à l’appui.",
        click: true,
      },
      {
        target: "grants-tab-documents",
        title: "Documents de l’entreprise",
        text: "Cliquez ici pour ouvrir les documents de l’entreprise, communs à tous vos dossiers.",
        click: true,
      },
      {
        target: "grants-company-documents",
        title: "Des pièces réutilisables",
        text: "Ajoutez ici une pièce depuis votre ordinateur. L’identité et les qualifications de l’entreprise resservent d’un dossier à l’autre ; devis, factures et reçus se rattachent à un dossier.",
      },
    ],
  },

  // CompanyTenders.vue
  tenders: {
    steps: [
      {
        target: "tenders-search-form",
        title: "Chercher un marché public",
        text: "Saisissez des mots-clés, des départements et un type de marché, puis lancez la recherche. Gardez les annonces qui vous intéressent.",
      },
      {
        target: "tenders-tab-notices",
        title: "Annonces gardées",
        text: "Cliquez ici pour retrouver les annonces que vous avez mises de côté.",
        click: true,
      },
      {
        target: "tenders-kept",
        title: "Trier vos annonces",
        text: "Pour chaque annonce gardée : consultez l’avis, écartez-la, ou commencez à préparer une réponse tant que la date limite n’est pas passée.",
      },
      {
        target: "tenders-tab-responses",
        title: "Réponses",
        text: "Cliquez ici pour voir les réponses en préparation.",
        click: true,
      },
      {
        target: "tenders-responses",
        title: "Préparer une réponse",
        text: "Choisissez une réponse pour réunir ses pièces, la faire relire puis l’approuver. Le dépôt reste entre vos mains : vous exportez les fichiers et les déposez vous-même.",
      },
    ],
  },
};
