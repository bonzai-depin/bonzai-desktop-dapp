/** A standing policy read back as a sentence, built from the rule's own numbers and nothing else. */
export function policySentence(ui, policy) {
  return (
    {
      acknowledge_within: ui("Toute demande corrective est prise en compte sous {hours} h.", policy.params),
      schedule_within: ui("Toute demande corrective reçoit un créneau sous {days} jour(s).", policy.params),
      preventive_within_month: ui("Toute visite préventive est réalisée dans le mois de son échéance."),
      announce_before: ui("Le client est prévenu de la date de visite au moins {days} jour(s) avant.", policy.params),
    }[policy.rule] || policy.rule
  );
}

const ENTITY = { work_orders: "Interventions", quotes: "Devis", invoices: "Factures", parts: "Pièces et commandes", contracts: "Contrats", equipment: "Équipements" };
const STATE = {
  open: "ouvertes", closed: "clôturées", overdue: "en retard", unplanned: "sans créneau", planned: "planifiées",
  draft: "en brouillon", sent: "envoyés", accepted: "acceptés", rejected: "refusés",
  waiting: "en attente de réception", ordered: "commandées", received: "reçues", cancelled: "annulées",
  active: "en cours", ended: "terminés", upcoming: "à venir", in_service: "en service", out_of_service: "hors service",
};
const DATE = {
  received: "date de réception", planned: "date prévue", closed: "date de clôture", created: "date de création", sent: "date d’envoi", accepted: "date d’accord",
  issued: "date d’émission", requested: "date de demande", ordered: "date de commande", due: "date attendue", starts: "date de début", ends: "date de fin",
  last_service: "dernier entretien", next_service: "prochain entretien",
};
const AMOUNT = { total: "montant total", parts: "montant des pièces", labor: "montant de main-d’œuvre", subtotal: "montant hors taxes", amount: "montant" };
const GROUP = { state: "par état", month: "par mois", client: "par client", site: "par site", equipment: "par équipement", nature: "par nature", priority: "par priorité", criticality: "par criticité" };
const FILTER = { client: "Client", site: "Site", equipment: "Équipement", supplier: "Fournisseur", type: "Type", brand: "Marque", priority: "Priorité", criticality: "Criticité" };

/** What was understood of a question, read back from the validated query: never from the model's words. */
export function queryReadback(ui, u) {
  const periods = { today: ui("aujourd’hui"), this_week: ui("cette semaine"), this_month: ui("ce mois"), last_month: ui("le mois dernier"), this_year: ui("cette année"), last_year: ui("l’année dernière") };
  const period = u.period && (u.period.code === "last_days" ? ui("{days} derniers jours", { days: u.period.days }) : u.period.code === "between" ? ui("du {from} au {to}", { from: u.period.fromDay, to: u.period.toDay }) : periods[u.period.code]);
  return [
    ui(ENTITY[u.entity]),
    u.measure === "sum" && ui(AMOUNT[u.field]),
    u.state && ui(STATE[u.state]),
    u.enums?.nature && (u.enums.nature === "preventive" ? ui("préventif") : ui("correctif")),
    ...Object.entries({ ...u.refs, ...u.texts, ...u.enums }).filter(([k]) => k !== "nature").map(([k, v]) => `${ui(FILTER[k])} : ${v}`),
    period && `${ui(DATE[u.period.field])} : ${period}`,
    u.groupBy && ui(GROUP[u.groupBy]),
  ].filter(Boolean);
}
/** A group's heading: a state is translated, a name or a month is shown as recorded. */
export const queryGroupLabel = (ui, u, g) => (u.groupBy === "state" && STATE[g.key] ? ui(STATE[g.key]) : u.groupBy === "nature" ? (g.key === "preventive" ? ui("préventif") : ui("correctif")) : g.label || ui("Non renseigné"));
/** Why a question was not answered, said from the refusal's own code. */
export function queryRefusal(ui, reason) {
  const value = reason?.value || "";
  return (
    {
      unknown_name: ui("« {value} » ne correspond à aucun client, site ou équipement enregistré.", { value }),
      ambiguous_name: ui("« {value} » désigne plusieurs enregistrements : précisez le nom.", { value }),
      outside_schema: ui("Cette question sort de ce que les enregistrements permettent de compter."),
    }[reason?.code] || ui("La question a été lue d’une façon que les enregistrements ne permettent pas de vérifier : reformulez-la.")
  );
}
