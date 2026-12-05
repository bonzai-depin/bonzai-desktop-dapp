/**
 * The wording of the shared brief, built from each line's own numbers and nothing else. `ui` is the
 * operations catalog in the owner's language; French is the source.
 */
/** A standing instruction read back as a sentence. */
export function ruleSentence(ui, rule) {
  const p = rule.params || rule;
  return (
    {
      task_stalled: ui("Toute tâche en cours sans changement depuis {days} jour(s) est signalée.", p),
      followup_within: ui("Toute offre envoyée est relancée sous {days} jour(s).", p),
      answer_within: ui("Toute nouvelle demande ou réclamation reçoit une réponse sous {days} jour(s).", p),
      next_date_within: ui("Tout dossier ouvert porte une date de prochain suivi, {days} jour(s) après son dernier changement.", p),
    }[rule.rule] || rule.rule
  );
}
/** What an acting instruction prepares, said before the owner turns it on. */
export const ruleAction = (ui, rule) =>
  ({
    followup_within: ui("L’équipe prépare le message de relance ; il attend votre lecture et ne part jamais seul."),
    answer_within: ui("L’équipe prépare l’accusé de réception ; il attend votre lecture et ne part jamais seul."),
    next_date_within: ui("L’équipe propose la date de suivi ; vous la confirmez ou la changez."),
  })[rule.rule] || "";
export const actionKind = (ui, kind) => ({ followup: ui("Relances d’offres"), reply: ui("Accusés de réception"), plan_followup: ui("Dates de prochain suivi") })[kind] || kind;
const recordKind = (ui, type) => ({ sales: ui("dossier client"), grant: ui("dossier d’aide"), invoice: ui("facture"), proforma: ui("proforma"), task: ui("tâche") })[type] || type || "";

/** One line of the brief as a sentence. The count leads, as on every brief. */
export function lineSentence(ui, l) {
  const p = { count: l.count, kind: recordKind(ui, l.params?.type) };
  return (
    {
      documents_received: ui("{count} document(s) reçu(s)", p),
      documents_waiting_team: ui("{count} document(s) attendent l’analyse de l’équipe", p),
      documents_unread: ui("{count} document(s) illisible(s) ou en échec d’analyse", p),
      tasks_done: ui("{count} tâche(s) terminée(s) par l’équipe", p),
      results_saved: ui("{count} résultat(s) enregistré(s)", p),
      records_filed: ui("{count} enregistrement(s) classé(s) depuis vos documents", p),
      approvals_waiting: ui("{count} action(s) de l’équipe attendent votre accord", p),
      questions_waiting: ui("{count} question(s) de l’équipe attendent votre réponse", p),
      goals_to_confirm: ui("{count} objectif(s) à confirmer comme atteint(s) ou non", p),
      proposals_ready: ui("{count} proposition(s) prête(s) à confirmer · {kind}", p),
      proposals_held: ui("{count} proposition(s) impossible(s) à classer · {kind}", p),
      actions_proposed: ui("{count} action(s) préparée(s) par vos consignes", p) + " · " + actionKind(ui, l.params?.kind),
      actions_carried_out: ui("{count} action(s) menée(s)", p) + " · " + actionKind(ui, l.params?.kind),
      autonomy_offered: ui("{count} accords de suite sans changement · vous pouvez laisser faire sans demander", p) + " · " + actionKind(ui, l.params?.kind),
      rule_breach: ui("{count} hors consigne", p) + " · " + ruleSentence(ui, { rule: l.params?.rule, params: l.params }),
      tasks_blocked: ui("{count} tâche(s) bloquée(s)", p),
      tasks_overdue: ui("{count} tâche(s) en retard sur leur échéance", p),
      goals_overdue: ui("{count} objectif(s) en retard sur leur échéance", p),
      tools_failing: ui("{count} outil(s) connecté(s) en échec", p),
      cases_opened: ui("{count} dossier(s) client ouvert(s)", p),
      accepted_to_hand_over: ui("{count} offre(s) acceptée(s) à transmettre à l’équipe qui réalise", p),
      cases_won: ui("{count} offre(s) acceptée(s)", p),
      followups_due: ui("{count} relance(s) à faire : la date de suivi est passée", p),
      offers_unanswered: ui("{count} offre(s) sans réponse depuis plus de 14 jours", p),
      complaints_open: ui("{count} réclamation(s) ouverte(s) depuis plus de 7 jours", p),
      handed_not_taken: ui("{count} offre(s) transmise(s) que l’équipe qui réalise n’a pas encore prise(s) en charge", p),
      accepted_not_shared: ui("{count} offre(s) acceptée(s) non transmise(s) depuis plus de 3 jours", p),
      duplicate_cases: ui("{count} dossier(s) probablement en double : même client, même objet", p),
    }[l.code] || `${l.count} ${l.code}`
  );
}
/** Where a proposed value came from, in the owner's words. */
export function sourceLabel(ui, source = {}) {
  return (
    {
      sentence: source.note === "day_first" ? ui("Lu dans votre phrase : « {quote} », le jour d’abord, puis le mois", source) : source.quote ? ui("Lu dans votre phrase : « {quote} »", source) : ui("Votre phrase, mot pour mot"),
      file: ui("Client déjà enregistré"),
      history: ui("Déjà vu dans un dossier précédent"),
      correction: ui("Vous aviez corrigé « {quote} » ainsi", source),
      rule: ui("Valeur par défaut"),
      record: ui("Déjà dans le dossier"),
      only: ui("Le seul dossier de ce client qui peut passer à cet état"),
      missing: ui("Non trouvé dans votre phrase"),
    }[source.kind] || ""
  );
}
export const SALES_TYPE_LABELS = { opportunity: "Opportunité", renewal: "Renouvellement", complaint: "Réclamation", satisfaction: "Retour client" };
export const SALES_STAGE_LABELS = { enquiry: "Demande", qualified: "Qualifié", proposal: "Devis", accepted: "Accepté", lost: "Perdu", closed: "Clôturé" };
/** What was understood of a question, as chips. */
export function questionChips(ui, u) {
  if (!u) return [];
  const period = { today: ui("aujourd’hui"), week: ui("7 derniers jours"), month: ui("30 derniers jours"), year: ui("12 derniers mois") }[u.period];
  if (u.subject === "tasks") return [ui("Tâches"), { blocked: ui("bloquées"), in_progress: ui("en cours"), done: ui("terminées"), open: ui("en attente") }[u.state], period].filter(Boolean);
  if (u.ask) return [u.customer, u.ask === "lost" ? ui("a refusé ?") : ui("a accepté ?")];
  return [ui("Dossiers client"), u.type && ui(SALES_TYPE_LABELS[u.type]), u.stage && ui(SALES_STAGE_LABELS[u.stage]), u.open && ui("ouverts"), u.customer, period].filter(Boolean);
}
/**
 * How a proposal is laid out for confirmation: one row per value the owner can check, in the order
 * a person would say them. `question` is the one plain question asked when that value is missing.
 */
export function proposalSchema(ui, proposal, values = {}) {
  if (proposal?.domain !== "sales") return [];
  if (proposal.kind === "update") {
    // The rows follow the state as the owner has it now, so a corrected state asks for what it needs.
    const stage = "stage" in values ? values.stage : proposal.fields.stage.value;
    return [
      { key: "recordId", label: ui("Dossier client"), type: "select", required: true, options: proposal.cases.map((c) => ({ value: c.id, label: c.label })), question: ui("De quel dossier s’agit-il ?") },
      { key: "stage", label: ui("Nouvel état"), type: "select", required: true, options: ["proposal", "accepted", "lost"].map((value) => ({ value, label: ui(SALES_STAGE_LABELS[value]) })), question: ui("La phrase dit à la fois un accord et un refus : lequel vaut pour ce dossier ?") },
      ...(stage === "lost" ? [] : [{ key: "amountCents", label: ui("Montant hors taxes"), type: "money", required: true, question: ui("Quel est le montant hors taxes de l’offre envoyée ?") }]),
      ...(stage === "proposal" || !stage ? [] : [{ key: "evidenceReference", label: ui("Preuve de la décision du client"), type: "text", required: true, question: ui("Quelle preuve garde-t-on de la décision du client : devis signé, bon de commande, message écrit ?"), offer: { label: ui("Je n’ai que sa parole"), value: ui("Dit par le dirigeant, sans écrit du client") } }]),
    ];
  }
  const options = (labels, keys) => keys.map((value) => ({ value, label: ui(labels[value]) }));
  const feedback = ["complaint", "satisfaction"].includes(proposal.fields.type?.value);
  return [
    { key: "customer", label: ui("Client"), type: "text", required: true, question: ui("Pour quel client ?") },
    { key: "type", label: ui("Type"), type: "select", options: options(SALES_TYPE_LABELS, Object.keys(SALES_TYPE_LABELS)) },
    { key: "stage", label: ui("État"), type: "select", options: options(SALES_STAGE_LABELS, feedback ? ["enquiry", "qualified"] : ["enquiry", "qualified", "proposal"]) },
    { key: "title", label: ui("Objet"), type: "text", required: true },
    ...(feedback ? [] : [{ key: "amountCents", label: ui("Montant hors taxes"), type: "money", question: ui("Quel est le montant hors taxes de l’offre envoyée ?") }]),
    { key: "nextAt", label: ui("Prochain suivi"), type: "date" },
    { key: "scope", label: ui("Demande"), type: "longtext", required: true },
  ];
}

/**
 * Where the team stands against what it exists for, as the brief's first words. `head` is the
 * outcome reached, `tail` what is left of it to deliver, `next` what is on its way. Every number is
 * a count or a sum the brief carries.
 */
export function outcomeText(ui, o, money) {
  if (!o) return {};
  if (o.domain === "sales") {
    const won = o.won.count;
    if (o.first) return { head: ui("Aucun dossier client n’est encore suivi ici."), next: ui("Écrivez ci-dessous la première demande d’un client, en une phrase : l’équipe en fait un dossier que vous confirmez."), first: true };
    return {
      head: won ? ui("{count} offre(s) acceptée(s) en {days} jours, pour {amount}.", { count: won, days: o.days, amount: money(o.won.cents) }) : ui("Aucune offre acceptée depuis {days} jours.", { days: o.days }),
      // Delivered is counted where the receiving team has created its work order; a hand-over still waiting is said apart.
      tail: !won ? "" : [
        o.won.taken === won ? ui("Toutes sont prises en charge par l’équipe qui réalise.") : ui("{taken} sur {count} prise(s) en charge par l’équipe qui réalise.", { taken: o.won.taken, count: won }),
        o.won.handed > o.won.taken ? ui("{count} transmise(s), pas encore prise(s) en charge.", { count: o.won.handed - o.won.taken }) : "",
        won > o.won.handed ? ui("{count} à transmettre.", { count: won - o.won.handed }) : "",
      ].filter(Boolean).join(" "),
      next: [
        o.waiting.count ? ui("{count} offre(s) attendent la réponse du client, pour {amount}.", { count: o.waiting.count, amount: money(o.waiting.cents) }) : ui("Aucune offre n’attend de réponse."),
        o.lost.count ? ui("{count} offre(s) perdue(s).", { count: o.lost.count }) : "",
        o.complaints.open ? ui("{count} réclamation(s) à régler.", { count: o.complaints.open }) : "",
      ].filter(Boolean).join(" "),
    };
  }
  if (o.first) return { head: ui("Cette équipe n’a encore rien reçu de vous."), next: ui("Donnez-lui un premier objectif, ou confiez-lui un premier travail dans la phrase ci-dessous."), needsGoal: true, first: true };
  if (o.goals.none) return { head: ui("Aucun objectif n’est fixé pour cette équipe."), next: ui("Sans objectif, rien dans ses dossiers ne dit si elle livre ce pour quoi elle existe."), needsGoal: true };
  return {
    head: ui("{met} objectif(s) atteint(s) en {days} jours, {active} en cours.", { met: o.goals.met, days: o.days, active: o.goals.active }),
    tail: o.goals.late ? ui("{count} en retard sur leur échéance.", { count: o.goals.late }) : "",
  };
}

/** Why a sentence changed nothing, and who does what it asked for. */
export function nothingText(ui, heard) {
  const p = { customer: heard.params?.customer || "" }, lost = heard.params?.stage === "lost";
  return (
    {
      no_decision: { head: ui("Cette phrase ne dit pas que {customer} a accepté ou refusé : rien ne change dans son dossier.", p), next: ui("Quand la décision est prise, dites-la avec sa preuve : « {customer} a accepté le devis, bon de commande du 3 décembre ».", p) },
      no_case: p.customer
        ? { head: lost ? ui("L’équipe lit un refus, mais ne suit aucune offre en cours au nom de « {customer} ».", p) : ui("L’équipe lit un accord, mais ne suit aucune offre en cours au nom de « {customer} ».", p), next: ui("Vérifiez le nom, ou ouvrez d’abord le dossier de ce client.") }
        : { head: lost ? ui("L’équipe lit un refus, mais ne reconnaît aucun client dont une offre est en cours.") : ui("L’équipe lit un accord, mais ne reconnaît aucun client dont une offre est en cours."), next: ui("Nommez le client comme dans son dossier.") },
      no_rule: { head: ui("L’équipe ne lit pas de consigne dans cette phrase : rien n’est retenu."), next: ui("Une consigne dit quoi faire et sous quel délai, pour tous les dossiers : « Relancer tout devis sous 7 jours ».") },
      cannot_pay: { head: ui("L’équipe ne paie rien : aucun paiement ne part de l’application."), next: ui("Le paiement est le vôtre, depuis votre banque. L’équipe peut préparer ce qui le justifie si vous lui confiez ce travail.") },
      cannot_send: { head: ui("L’équipe n’envoie rien hors de l’application."), next: ui("L’envoi est le vôtre, depuis votre messagerie. L’équipe peut préparer le texte si vous lui confiez ce travail.") },
      cannot_publish: { head: ui("L’équipe ne publie rien."), next: ui("La publication est la vôtre. L’équipe peut préparer le contenu si vous lui confiez ce travail.") },
      cannot_delete: { head: ui("Rien n’est supprimé depuis une phrase."), next: ui("Ouvrez l’enregistrement concerné : la suppression s’y fait par vous, avec confirmation.") },
    }[heard.reason] || { head: ui("Cette phrase n’a rien changé."), next: "" }
  );
}

/**
 * Where a line's sentence puts its count. The translation places the number; the brief shows it large
 * in front when the sentence opens with it, and emphasised in place when its language puts it elsewhere.
 */
export function countParts(sentence, count) {
  const text = String(sentence ?? ""), m = text.match(new RegExp(`(?<!\\d)${Number(count)}(?!\\d)`));
  if (!m) return { lead: false, found: false, before: text, after: "" };
  return { lead: m.index === 0, found: true, before: text.slice(0, m.index), after: m.index === 0 ? text.slice(m[0].length).trimStart() : text.slice(m.index + m[0].length) };
}
