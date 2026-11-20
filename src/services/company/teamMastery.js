/**
 * What an owner needs to run an agentic team well: how work flows, who does what, what is
 * done already, what to do next, what the team will never do alone, and how teams hand work
 * to each other. Everything shown as "done" is derived from records, never from a click.
 * Copy is [English, French]; plain strings go through the reviewed operations catalog.
 */
import { teamGettingStarted, guideReadiness } from "./gettingStarted.js";

/** The same five beats for every team: only the workspace behind each beat changes. */
const LOOP = [
  ["upload_file", ["1. You bring the source", "1. Vous apportez la source"], ["Drop the file, email or request as it is. You do not retype it or prepare it.", "Déposez le fichier, l’e-mail ou la demande tels quels. Vous ne ressaisissez rien."], "intake"],
  ["rule", ["2. The team reads and files", "2. L’équipe lit et classe"], ["Known layouts are read by fixed rules, the rest by the local model. Every row ends as saved, proposed, or held with its reason.", "Les mises en page connues sont lues par des règles fixes, le reste par le modèle local. Chaque ligne est enregistrée, proposée, ou retenue avec son motif."], "intake"],
  ["assignment_ind", ["3. A member takes each task", "3. Un membre prend chaque tâche"], ["Each record that needs work becomes one task for the role that owns it. Members work their queue while the team is playing.", "Chaque enregistrement à traiter devient une tâche pour le rôle responsable. Les membres avancent leur file quand l’équipe est en lecture."], "issues"],
  ["verified_user", ["4. You decide what matters", "4. Vous décidez l’essentiel"], ["Sending, ordering, paying, publishing and validating history wait for you in Inbox. Nothing leaves the device without it.", "Envoyer, commander, payer, publier et valider l’historique vous attendent dans la Boîte de réception. Rien ne sort de l’appareil sans vous."], "approvals"],
  ["task_alt", ["5. Results stay with their proof", "5. Les résultats gardent leur preuve"], ["Each result links to its source and its evidence. Correct the team in Chat: it keeps the correction for the next time.", "Chaque résultat reste lié à sa source et à ses preuves. Corrigez l’équipe dans le Chat : elle conserve la correction."], "deliverables"],
];

const ROLE_GUIDE = {
  CEO: [["Decides priorities and takes what no other role owns.", "Arbitre les priorités et prend ce qu’aucun autre rôle ne porte."], ["“What is blocked this week and what do you need from me?”", "« Qu’est-ce qui est bloqué cette semaine et qu’attendez-vous de moi ? »"]],
  COO: [["Keeps daily operations moving across roles.", "Fait avancer l’exploitation quotidienne entre les rôles."], ["“Which dossiers have had no movement for 10 days?”", "« Quels dossiers n’ont pas bougé depuis 10 jours ? »"]],
  MaintenancePlanner: [["Turns received requests and preventive campaigns into a schedule.", "Transforme les demandes reçues et les campagnes préventives en planning."], ["“Propose next week’s visits for the open requests of site NRD.”", "« Propose les passages de la semaine prochaine pour les demandes ouvertes du site NRD. »"]],
  DispatchCoordinator: [["Follows visits in progress, technicians and what remains on site.", "Suit les interventions en cours, les techniciens et le reste à faire sur site."], ["“For each dossier in progress, what was done and what is the next visit?”", "« Pour chaque dossier en cours, qu’est-ce qui a été fait et quel est le prochain passage ? »"]],
  MaintenanceContractManager: [["Holds the contract: deadlines, purchase orders awaited, client reminders.", "Tient le contrat : délais, bons de commande attendus, relances client."], ["“List the quotes sent with no purchase order and draft the reminders.”", "« Liste les devis transmis sans bon de commande et prépare les relances. »"]],
  BillingController: [["Prepares quotes and invoices from accepted work and checks each amount against its documents.", "Prépare devis et factures à partir des travaux acceptés et contrôle chaque montant sur pièces."], ["“Which finished dossiers have a service acceptance and no invoice?”", "« Quels dossiers terminés ont un service fait et pas de facture ? »"]],
  DocumentController: [["Keeps reports, slips and evidence attached to the right dossier.", "Rattache rapports, bons et preuves au bon dossier."], ["“Which archived visits have no attachment sheet?”", "« Quels passages archivés n’ont pas de fiche d’attachement ? »"]],
  QHSEManager: [["Checks regulatory controls, refrigerant follow-ups and safety evidence.", "Contrôle les vérifications réglementaires, les suivis de fluides et les preuves de sécurité."], ["“Which leak checks are due this quarter?”", "« Quels contrôles d’étanchéité arrivent à échéance ce trimestre ? »"]],
  PurchasingManager: [["Sources parts, compares supplier offers and tracks receipts.", "Recherche les pièces, compare les offres fournisseurs et suit les réceptions."], ["“Compare the proformas received for this request, freight included.”", "« Compare les proformas reçues pour cette demande, transport compris. »"]],
  BusinessDevelopment: [["Qualifies requests, prepares proposals and follows customer decisions.", "Qualifie les demandes, prépare les propositions et suit les décisions client."], ["“Prepare the quote for this request and tell me what is missing.”", "« Prépare le devis de cette demande et dis-moi ce qui manque. »"]],
  ClientSuccess: [["Follows renewals, complaints and customer feedback.", "Suit les renouvellements, les réclamations et les retours clients."], ["“Which contracts renew within 60 days?”", "« Quels contrats se renouvellent sous 60 jours ? »"]],
  CFO: [["Watches receivables, margins and what is still unpaid.", "Surveille les encours, les marges et les impayés."], ["“What is invoiced and unpaid for more than 30 days?”", "« Qu’est-ce qui est facturé et impayé depuis plus de 30 jours ? »"]],
  AccountingSpecialist: [["Reconciles invoices, payments and bank evidence.", "Rapproche factures, règlements et justificatifs bancaires."], ["“Reconcile this month’s payments with the open invoices.”", "« Rapproche les règlements du mois avec les factures ouvertes. »"]],
};
const ANY_ROLE = [["Works the tasks assigned to this role and reports blockers.", "Traite les tâches confiées à ce rôle et signale les blocages."], ["“What are you working on and what do you need?”", "« Sur quoi travailles-tu et de quoi as-tu besoin ? »"]];

/** One step of the owner's path. `done` reads a record count; null means it cannot be measured. */
const step = (key, title, body, view, done, ask, count) => ({ key, title, body, view, done, ask, count });
const PATHS = {
  hvac: (o) => [
    step("sites", ["Declare your clients and sites", "Déclarez vos clients et vos sites"], ["A site carries a short code (trigram). The team recognises it at the start of a location such as “NRD-BAT 0200”. A row naming an unknown site is held, never invented.", "Un site porte un code court (trigramme). L’équipe le reconnaît en tête d’une localisation comme « NRD-BAT 0200 ». Une ligne citant un site inconnu est retenue, jamais inventée."], "clients", o.sites > 0, ["“Create site NRD for client ACME, and list the site codes found in my last import that do not exist yet.”", "« Crée le site NRD pour le client ACME, et liste les codes de site de mon dernier import qui n’existent pas encore. »"], o.sites),
    step("import", ["Drop your tracking register and reports", "Déposez votre registre de suivi et vos rapports"], ["Excel registers (.xls, .xlsx), intervention slips and client asset registers are read on this device, without a model. Open requests become work orders at their real stage (quote to prepare, order awaited, in progress) with their request date.", "Registres Excel (.xls, .xlsx), bons d’intervention et registres d’équipements sont lus sur cet appareil, sans modèle. Les demandes ouvertes deviennent des interventions à leur vrai stade (devis à établir, commande attendue, en cours) avec leur date de demande."], "intake", o.imports > 0, ["“Summarise my last import: created, proposed, held, and why.”", "« Résume mon dernier import : créé, proposé, retenu, et pourquoi. »"], o.imports),
    step("review", ["Decide what the team held for you", "Tranchez ce que l’équipe vous a réservé"], ["Finished work is proposed as history: validate all proposals without reservation in one decision. Rows with a reservation (no state, cancelled, unknown site) keep their reason and are decided one by one. After adding a site, retry the waiting rows in one click.", "Les travaux terminés sont proposés en historique : validez d’un coup les propositions sans réserve. Les lignes avec réserve (sans état, annulée, site inconnu) gardent leur motif et se traitent une à une. Après l’ajout d’un site, relancez les lignes en attente en un clic."], "intake", o.imports > 0 ? o.intakeReviews === 0 : false, ["“Which imported rows still wait for me, grouped by reason?”", "« Quelles lignes importées m’attendent encore, regroupées par motif ? »"], o.intakeReviews),
    step("assets", ["Load equipment and maintenance checklists", "Chargez les équipements et les gammes"], ["A report workbook carries its asset register and its checklist: confirm both from Files & email. Each machine keeps its client code; the checklist is attached to the machines of the building and its first due date follows the last real visit.", "Un classeur de rapport contient son registre d’équipements et sa gamme : validez-les depuis Fichiers et e-mails. Chaque machine garde son code client ; la gamme est rattachée aux machines du bâtiment et sa première échéance suit le dernier passage réel."], "operations-settings", o.equipment > 0, ["“Which sites have work orders but no equipment recorded?”", "« Quels sites ont des interventions mais aucun équipement enregistré ? »"], o.equipment),
    step("dispatch", ["Let the team plan, then check the schedule", "Laissez l’équipe planifier, puis contrôlez le planning"], ["Each open dossier already has a task for the role its stage calls for. Press Play: the planner proposes visits, the contract manager prepares reminders. A proposed visit is not a visit done.", "Chaque dossier ouvert a déjà une tâche pour le rôle que son stade appelle. Appuyez sur Lecture : la planification propose les passages, le responsable de contrat prépare les relances. Un passage proposé n’est pas un passage réalisé."], "work-orders", o.workOrders > 0 && o.completed > 0, ["“Plan the open requests by site for next week and tell me what blocks each one.”", "« Planifie les demandes ouvertes par site pour la semaine prochaine et dis-moi ce qui bloque chacune. »"], o.workOrders),
    step("handoff", ["Hand quotes and invoices to the right team", "Confiez devis et factures à la bonne équipe"], ["From a work order, request a quote or invoicing: the other team receives that dossier only, takes it into its own records, and each step (quote accepted, invoice validated, paid) comes back into the work order history.", "Depuis une intervention, demandez un devis ou la facturation : l’autre équipe reçoit ce seul dossier, le prend dans ses propres enregistrements, et chaque étape (devis accepté, facture validée, réglée) revient dans l’historique de l’intervention."], "work-orders", o.dossiersOut > 0 || o.invoices > 0, ["“Send the dossiers marked “to invoice” to the billing team and tell me which ones lack a service acceptance.”", "« Transmets à la facturation les dossiers “à facturer” et dis-moi lesquels n’ont pas de service fait. »"], o.dossiersOut),
  ],
  revenue: (o) => [
    step("cases", ["Record each customer request as a case", "Enregistrez chaque demande client comme un dossier"], ["One case per request, renewal or complaint, with its scope and the next follow-up date. Files and emails dropped in Files & email open cases for you.", "Un dossier par demande, renouvellement ou réclamation, avec son périmètre et la prochaine relance. Les fichiers et e-mails déposés ouvrent les dossiers pour vous."], "sales", o.sales > 0, ["“Open a case for this request and tell me what is missing to quote it.”", "« Ouvre un dossier pour cette demande et dis-moi ce qui manque pour chiffrer. »"], o.sales),
    step("incoming", ["Take the quote requests sent by maintenance", "Prenez les demandes de devis de la maintenance"], ["A maintenance team can hand you a work order for a quote. Read the dossier and open the customer case in one click: the site, the request and the declared work are already there.", "Une équipe de maintenance peut vous transmettre une intervention pour devis. Lisez le dossier et ouvrez le dossier client en un clic : le site, la demande et les travaux déclarés y sont déjà."], "sales", o.dossiersIn > 0 ? o.dossiersWaiting === 0 : null, ["“Which quote requests from other teams are waiting, oldest first?”", "« Quelles demandes de devis d’autres équipes attendent, les plus anciennes d’abord ? »"], o.dossiersIn),
    step("decision", ["Record the customer’s real decision", "Enregistrez la décision réelle du client"], ["Proposal, accepted or lost: each stage change is returned to the originating work order. “Accepted” needs the customer’s evidence (signed quote, purchase order).", "Devis, accepté ou perdu : chaque changement d’étape est renvoyé à l’intervention d’origine. « Accepté » exige la preuve du client (devis signé, bon de commande)."], "sales", null, ["“List the proposals older than 15 days and draft the follow-ups.”", "« Liste les devis de plus de 15 jours et prépare les relances. »"]),
    step("handoff", ["Hand accepted work to maintenance", "Transmettez les travaux acceptés à la maintenance"], ["An accepted case is shared with the maintenance team, which chooses the site and creates exactly one work order. You keep the commercial evidence.", "Un dossier accepté est partagé avec l’équipe de maintenance, qui choisit le site et crée une seule intervention. Vous conservez la preuve commerciale."], "sales", o.threadsOut > 0, ["“Which accepted cases have not been handed to maintenance?”", "« Quels dossiers acceptés n’ont pas été transmis à la maintenance ? »"], o.threadsOut),
  ],
  finance: (o) => [
    step("customers", ["Check the customers you invoice", "Vérifiez les clients que vous facturez"], ["Each invoice belongs to one customer of this team. A dossier received from another team reuses the customer of the same name or creates it.", "Chaque facture appartient à un client de cette équipe. Un dossier reçu d’une autre équipe réutilise le client du même nom ou le crée."], "billing", o.clients > 0, ["“Which customers have no billing address or registration number?”", "« Quels clients n’ont pas d’adresse de facturation ou de numéro d’immatriculation ? »"], o.clients),
    step("incoming", ["Take the invoicing requests sent by maintenance", "Prenez les demandes de facturation de la maintenance"], ["Read the dossier: quote, purchase order, service acceptance and amount are shown as declared or recorded. One click creates a draft invoice; nothing is numbered or sent.", "Lisez le dossier : devis, bon de commande, service fait et montant sont affichés comme déclarés ou enregistrés. Un clic crée un brouillon de facture ; rien n’est numéroté ni envoyé."], "billing", o.dossiersIn > 0 ? o.dossiersWaiting === 0 : null, ["“Which invoicing requests wait, and which lack a purchase order?”", "« Quelles demandes de facturation attendent, et lesquelles n’ont pas de bon de commande ? »"], o.dossiersIn),
    step("validate", ["Check each draft against its documents, then validate", "Contrôlez chaque brouillon sur pièces, puis validez"], ["A declared amount comes from a register: compare it with the signed quote and the purchase order. Validation, sending and payment are three separate, evidenced steps, each returned to the work order.", "Un montant déclaré vient d’un registre : comparez-le au devis signé et au bon de commande. Validation, envoi et règlement sont trois étapes distinctes et prouvées, chacune renvoyée à l’intervention."], "billing", o.invoices > 0, ["“For each draft invoice, compare the amount with the quote and the purchase order.”", "« Pour chaque brouillon, compare le montant avec le devis et le bon de commande. »"], o.invoices),
    step("payments", ["Record payments from bank evidence", "Enregistrez les règlements à partir des justificatifs"], ["A payment is recorded with its bank reference, never assumed from a sent invoice. Partial payments stay open.", "Un règlement s’enregistre avec sa référence bancaire, jamais supposé d’après une facture envoyée. Un règlement partiel reste ouvert."], "billing", null, ["“Which accepted invoices are unpaid after their due date?”", "« Quelles factures acceptées sont impayées après échéance ? »"]),
  ],
};
const GENERIC_ASK = ["“What do you need from me to finish this step?”", "« De quoi avez-vous besoin de ma part pour terminer cette étape ? »"];

/** Flows between teams that exist in the product, with who starts them and what comes back. */
const FLOWS = [
  { key: "invoice", from: "hvac", to: ["finance", "hvac"], toRoles: ["BillingController", "CFO", "AccountingSpecialist"], view: "work-orders", title: ["Maintenance → Billing: invoice a dossier", "Maintenance → Facturation : facturer un dossier"], body: ["Open the work order and choose Request invoicing. Billing gets that dossier only, creates a draft invoice, and validation, sending and payment return to the work order history.", "Ouvrez l’intervention et choisissez Demander la facturation. La facturation reçoit ce seul dossier, crée un brouillon, puis validation, envoi et règlement reviennent dans l’historique de l’intervention."] },
  { key: "quote", from: "hvac", to: ["revenue"], toRoles: ["BusinessDevelopment", "SalesManager"], view: "work-orders", title: ["Maintenance → Sales: quote extra work", "Maintenance → Ventes : chiffrer des travaux"], body: ["Open the work order and choose Request a quote. Sales opens a customer case from the dossier; proposal, acceptance or loss return to the work order.", "Ouvrez l’intervention et choisissez Demander un devis. Les ventes ouvrent un dossier client à partir du dossier ; devis, acceptation ou perte reviennent à l’intervention."] },
  { key: "accepted", from: "revenue", to: ["hvac"], toRoles: ["MaintenancePlanner", "MaintenanceContractManager", "DispatchCoordinator"], view: "sales", title: ["Sales → Maintenance: deliver accepted work", "Ventes → Maintenance : réaliser les travaux acceptés"], body: ["On an accepted case, share the scope with the maintenance team. It chooses the site and creates one work order; the commercial evidence stays with sales.", "Sur un dossier accepté, partagez le périmètre avec la maintenance. Elle choisit le site et crée une intervention ; la preuve commerciale reste aux ventes."] },
  { key: "parts", from: "hvac", to: ["purchasing"], toRoles: ["PurchasingManager"], view: "parts", title: ["Maintenance → Purchasing: source parts", "Maintenance → Achats : approvisionner des pièces"], body: ["Create the parts request on the work order and share it. Purchasing sees that request only; proformas, orders and receipts return to the work order.", "Créez la demande de pièces sur l’intervention et partagez-la. Les achats ne voient que cette demande ; proformas, commandes et réceptions reviennent à l’intervention."] },
];

const AUTONOMY = {
  automatic: [
    ["Reads files and emails you provide, on this device.", "Lit les fichiers et e-mails que vous fournissez, sur cet appareil."],
    ["Creates received requests, tasks and reference records from sources it recognises with certainty.", "Crée les demandes reçues, les tâches et les référentiels à partir de sources reconnues avec certitude."],
    ["Prepares drafts: schedules, quotes, invoices, reminders, reports.", "Prépare des brouillons : plannings, devis, factures, relances, rapports."],
    ["Hands a dossier to another of your teams and reads what that team shared.", "Transmet un dossier à une autre de vos équipes et lit ce que celle-ci a partagé."],
  ],
  review: [
    ["History of finished work (archives) and whole reference sheets: you validate, one by one or together.", "Historique des travaux terminés (archives) et feuilles de référentiel entières : vous validez, une à une ou ensemble."],
    ["Any row the reader was not sure of, with the reason written beside it.", "Toute ligne dont la lecture n’est pas certaine, avec le motif écrit à côté."],
    ["Results of each task before they count as done.", "Les résultats de chaque tâche avant qu’elle compte comme terminée."],
  ],
  approval: [
    ["Sending a message, quote or invoice outside.", "Envoyer un message, un devis ou une facture à l’extérieur."],
    ["Ordering, paying, refunding or recording a payment.", "Commander, payer, rembourser ou enregistrer un règlement."],
    ["Writing a result into another team’s records.", "Écrire un résultat dans les enregistrements d’une autre équipe."],
    ["Asserting that a visit happened, a client accepted or a deadline was met without its document.", "Affirmer qu’un passage a eu lieu, qu’un client a accepté ou qu’un délai est tenu sans la pièce."],
  ],
};

const profileOf = (team) => (team.templateId === "sales_team" ? "revenue" : team.templateId === "purchasing_team" ? "purchasing" : null);

export function teamMastery(charter = {}, overview = {}, { teams = [], views = [], roleTitle = (r) => r } = {}) {
  const guide = teamGettingStarted(charter);
  const available = new Set(views);
  // Destinations are resolved by the workspace router, exactly like the command bar.
  const link = (view) => view;
  const profile = guide.profile === "finance" && !available.has("billing") && views.length ? "general" : guide.profile;
  const o = Object.fromEntries(Object.entries(overview).map(([k, v]) => [k, Number(v) || 0]));
  const path = PATHS[profile]
    ? PATHS[profile](o).map((s) => ({ ...s, view: link(s.view) }))
    : guide.steps.map(([title, view, body], i) => {
        const ready = guideReadiness(title, overview, { mission: charter.mission });
        return step(`s${i}`, title, body, view, ready ? !!ready.recorded : null, GENERIC_ASK, ready?.count);
      });
  const measured = path.filter((s) => s.done !== null);
  const next = path.find((s) => s.done === false) || null;
  const roles = Object.entries(charter.roles || {}).filter(([, r]) => r?.companion);
  const staffed = new Set(roles.map(([role]) => role));
  const collaboration = FLOWS.filter((f) => f.from === profile || f.to.includes(profile)).map((flow) => {
    const outgoing = flow.from === profile;
    // The partner is another team staffed for the receiving (or sending) side, or this team itself.
    const partner = outgoing
      ? teams.find((team) => flow.toRoles.some((r) => team.roles?.includes(r)) || flow.to.includes(profileOf(team)))
      : teams.find((team) => team.roles?.some((r) => ["MaintenancePlanner", "MaintenanceContractManager", "DispatchCoordinator", "BusinessDevelopment"].includes(r)));
    const inside = outgoing && flow.key === "invoice" && flow.toRoles.some((r) => staffed.has(r));
    return {
      key: flow.key,
      title: flow.title,
      body: flow.body,
      view: link(outgoing ? flow.view : profile === "revenue" ? "sales" : profile === "finance" ? "billing" : flow.view),
      direction: outgoing ? "outgoing" : "incoming",
      partner: partner?.name || null,
      state: partner ? "ready" : inside ? "inside" : "missing",
    };
  });
  return {
    profile,
    loop: LOOP.map(([icon, title, body, view]) => ({ icon, title, body, view: link(view) })),
    members: roles.map(([role, r]) => ({
      role,
      title: roleTitle(role),
      name: r.companionName || r.companion?.name || null,
      does: (ROLE_GUIDE[role] || ANY_ROLE)[0],
      ask: (ROLE_GUIDE[role] || ANY_ROLE)[1],
    })),
    path,
    next,
    level: { done: measured.filter((s) => s.done).length, total: measured.length },
    collaboration,
    autonomy: AUTONOMY,
    waiting: [
      o.intakeReviews && { view: link("intake"), count: o.intakeReviews, label: ["imports waiting for your review", "imports en attente de votre revue"] },
      o.approvalsPending && { view: link("approvals"), count: o.approvalsPending, label: ["actions waiting for your approval", "actions en attente de votre accord"] },
      o.dossiersWaiting && { view: link(profile === "revenue" ? "sales" : "billing"), count: o.dossiersWaiting, label: ["dossiers sent by other teams", "dossiers transmis par d’autres équipes"] },
      o.blocked && { view: link("issues"), count: o.blocked, label: ["blocked tasks", "tâches bloquées"] },
    ].filter((w) => w && w.view),
  };
}
