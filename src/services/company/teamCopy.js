/**
 * The wording of the shared brief, built from each line's own numbers and nothing else. `ui` is the
 * operations catalog in the owner's language; French is the source.
 */
/** A standing instruction read back as a sentence. */
export function ruleSentence(ui, rule, money = (cents) => `${(cents / 100).toLocaleString()} €`) {
  const p = rule.params || rule;
  const base = {
    task_stalled: ui("Toute tâche en cours sans changement depuis {days} jour(s) est signalée.", p),
    followup_within: ui("Toute offre envoyée est relancée sous {days} jour(s).", p),
    answer_within: ui("Toute nouvelle demande ou réclamation reçoit une réponse sous {days} jour(s).", p),
    next_date_within: ui("Tout dossier ouvert porte une date de prochain suivi, {days} jour(s) après son dernier changement.", p),
    render_limit: ui("Quand les plans restants d’une production prendraient plus de {minutes} minutes sur cet appareil, l’équipe propose d’acheter leur rendu ; l’achat attend toujours votre accord.", p),
  }[rule.rule];
  if (!base) return rule.rule;
  // What narrows the rule is read back with it: the owner confirms the whole of what the checks will count with.
  return [
    base,
    p.working ? ui("Les jours sont comptés du lundi au vendredi ; les jours fériés ne sont pas connus de l’application.") : "",
    p.minCents != null ? ui("Seuls les montants supérieurs à {amount} sont concernés.", { amount: money(p.minCents) }) : "",
    p.maxCents != null ? ui("Seuls les montants inférieurs à {amount} sont concernés.", { amount: money(p.maxCents) }) : "",
  ].filter(Boolean).join(" ");
}
/** What an acting instruction prepares, said before the owner turns it on. */
export const ruleAction = (ui, rule) =>
  ({
    followup_within: ui("L’équipe prépare le message de relance ; il attend votre lecture et ne part jamais seul."),
    answer_within: ui("L’équipe prépare l’accusé de réception ; il attend votre lecture et ne part jamais seul."),
    next_date_within: ui("L’équipe propose la date de suivi ; vous la confirmez ou la changez."),
  })[rule.rule] || "";
export const actionKind = (ui, kind) => ({ followup: ui("Relances d’offres"), reply: ui("Accusés de réception"), plan_followup: ui("Dates de prochain suivi"), buy_rendering: ui("Achats de rendu") })[kind] || kind;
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
      facts_disputed: ui("{count} fait(s) sur lesquels vos dossiers ne s’accordent pas : l’équipe attend votre choix", p),
      questions_waiting: ui("{count} question(s) de l’équipe attendent votre réponse", p),
      goals_to_confirm: ui("{count} objectif(s) à confirmer comme atteint(s) ou non", p),
      proposals_ready: ui("{count} proposition(s) prête(s) à confirmer · {kind}", p),
      proposals_held: ui("{count} proposition(s) impossible(s) à classer · {kind}", p),
      actions_proposed: ui("{count} action(s) préparée(s) par vos consignes", p) + " · " + actionKind(ui, l.params?.kind),
      market_proposed: ui("{count} achat(s) de rendu proposé(s) : cet appareil dépasserait votre limite de temps", p),
      actions_carried_out: ui("{count} action(s) menée(s)", p) + " · " + actionKind(ui, l.params?.kind),
      actions_declined: ui("{count} proposition(s) refusée(s), avec votre raison", p),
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
      purchases_to_approve: ui("{count} achat(s) attendent l’accord d’un approbateur désigné", p),
      purchases_to_order: ui("{count} achat(s) approuvé(s), à commander", p),
      purchases_refused: ui("{count} achat(s) refusé(s) ou dont le devis a expiré : retenir un autre devis ou clore la demande", p),
      requests_missing_proof: ui("{count} commande(s) reçue(s) à qui il manque une preuve", p),
      grants_correction_overdue: ui("{count} dossier(s) d’aide dont la correction demandée a dépassé son échéance", p),
      grants_days_missing: ui("{count} dossier(s) d’aide sans le jour d’accord de la prime ou de signature du devis", p),
      tenders_no_deadline: ui("{count} réponse(s) en préparation sans date limite", p),
      tenders_no_decision: ui("{count} réponse(s) déposée(s) depuis plus de 90 jours sans décision de l’acheteur enregistrée", p),
      invoices_to_pay: ui("{count} facture(s) fournisseur rapprochée(s), à payer depuis votre banque", p),
      orders_late: ui("{count} commande(s) non reçue(s) en entier à la date promise", p),
      invoices_differ: ui("{count} commande(s) dont la facture fournisseur diffère du bon de commande", p),
      requests_opened: ui("{count} demande(s) d’achat ouverte(s)", p),
      orders_received: ui("{count} commande(s) reçue(s) en entier", p),
      grants_to_approve: ui("{count} dossier(s) d’aide prêt(s) à approuver et à déposer", p),
      grants_due_passed: ui("{count} dossier(s) d’aide non déposé(s) dont l’échéance est passée", p),
      grants_due_soon: ui("{count} dossier(s) d’aide à déposer sous 7 jours", p),
      grants_signed_before_agreed: ui("{count} dossier(s) d’aide dont le devis est signé avant l’accord sur la prime", p),
      grants_filed: ui("{count} dossier(s) d’aide déposé(s)", p),
      grants_settled: ui("{count} prime(s) reçue(s) et rapprochée(s) à la banque", p),
      tenders_to_approve: ui("{count} réponse(s) à relire et à approuver", p),
      tenders_to_deposit: ui("{count} réponse(s) approuvée(s) à déposer sur la plateforme de l’acheteur", p),
      tenders_deadline_passed: ui("{count} réponse(s) non déposée(s) dont la date limite est passée", p),
      tenders_deadline_soon: ui("{count} réponse(s) à déposer sous 7 jours", p),
      notices_kept: ui("{count} avis retenu(s)", p),
      tenders_deposited: ui("{count} réponse(s) déposée(s)", p),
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
      owner: ui("Choisi par vous"),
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
  const nextAt = (required) => ({ key: "nextAt", label: ui("Prochain suivi"), type: "date", required, question: ui("Quel jour pour le prochain suivi ?") });
  // A follow-up on an open case changes its day alone; preparing and sending the follow-up stay the owner's.
  if (proposal.kind === "followup") return [
    { key: "recordId", label: ui("Dossier client"), type: "select", required: true, options: proposal.cases.map((c) => ({ value: c.id, label: c.label })), question: ui("De quel dossier s’agit-il ?") },
    nextAt(true),
  ];
  if (proposal.kind === "update") {
    // The rows follow the state as the owner has it now, so a corrected state asks for what it needs.
    const stage = "stage" in values ? values.stage : proposal.fields.stage.value;
    return [
      { key: "recordId", label: ui("Dossier client"), type: "select", required: true, options: proposal.cases.map((c) => ({ value: c.id, label: c.label })), question: ui("De quel dossier s’agit-il ?") },
      { key: "stage", label: ui("Nouvel état"), type: "select", required: true, options: ["proposal", "accepted", "lost"].map((value) => ({ value, label: ui(SALES_STAGE_LABELS[value]) })), question: ui("La phrase dit à la fois un accord et un refus : lequel vaut pour ce dossier ?") },
      ...(stage === "lost" ? [] : [{ key: "amountCents", label: ui("Montant hors taxes"), type: "money", required: true, question: ui("Quel est le montant hors taxes de l’offre envoyée ?") }]),
      ...(stage === "proposal" && proposal.fields.nextAt ? [nextAt(false)] : []),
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
    nextAt(false),
    { key: "scope", label: ui("Demande"), type: "longtext", required: true },
  ];
}

/** Why a value read from the sentence is asked instead of proposed, in the owner's words. */
export function questionWhy(ui, q) {
  if (q?.code === "which_day")
    return { past: ui("« {quote} » n’est pas après aujourd’hui.", q), far: ui("« {quote} » tombe dans plus d’un an : confirmez ce jour ou choisissez-en un autre.", q), conflict: ui("« {quote} » : le jour de la semaine et la date ne tombent pas le même jour.", q), several: ui("« {quote} » donne plusieurs jours : lequel pour le suivi ?", q), unread: ui("L’équipe n’a pas su lire le jour dans « {quote} ».", q) }[q.reason] || "";
  // A figure in another currency is shown as written and never converted: the owner gives the euro amount.
  if (q?.code === "which_amount" && q.reason === "currency") return ui("« {quote} » n’est pas en euros : quel est le montant hors taxes de l’offre, en euros ? Rien n’est converti.", q);
  if (q?.code === "which_amount") return ui("Votre phrase donne plusieurs montants : lequel est celui de l’offre ?");
  return "";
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
        ui("{taken} sur {count} prise(s) en charge par l’équipe qui réalise.", { taken: o.won.taken, count: won }),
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
  const join = (parts) => parts.filter(Boolean).join(" ");
  if (o.domain === "purchasing") {
    const r = o.received, open = { view: "purchasing", label: ui("Ouvrir les achats") };
    if (o.first) return { head: ui("Aucune demande d’achat n’est encore suivie ici."), next: ui("Ouvrez la première dans les achats : la pièce, la quantité et le jour où il la faut."), action: open, first: true };
    return {
      head: r.count ? ui("{count} commande(s) reçue(s) en entier en {days} jours.", { count: r.count, days: o.days }) : ui("Aucune commande reçue en entier depuis {days} jours.", { days: o.days }),
      // "On time" is the day promised when the order was issued; an order with no promised day is said apart, never counted as on time.
      tail: !r.count ? "" : join([
        r.onTime + r.late === 0 ? "" : ui("{onTime} sur {count} à la date promise.", { onTime: r.onTime, count: r.onTime + r.late }),
        r.undated ? ui("{count} sans date promise.", { count: r.undated }) : "",
        o.leadDays != null ? ui("{count} jour(s) en moyenne entre la demande et la réception.", { count: o.leadDays }) : "",
      ]),
      next: join([
        r.count ? ui("{paid} sur {count} payée(s), avec la référence du paiement.", { paid: r.paid, count: r.count }) : "",
        o.waiting.count ? ui("{count} commande(s) en attente de livraison.", { count: o.waiting.count }) : "",
        o.open.count ? ui("{count} demande(s) sans commande.", { count: o.open.count }) : "",
      ]),
      action: open,
    };
  }
  if (o.domain === "grants") {
    const open = { view: "grants", label: ui("Ouvrir les dossiers d’aide") };
    if (o.first) return { head: ui("Aucun dossier d’aide n’est encore suivi ici."), next: ui("Ouvrez le premier dans les dossiers d’aide : le bénéficiaire, le territoire et l’installation."), action: open, first: true };
    return {
      head: o.settled.count ? ui("{count} prime(s) reçue(s) en {days} jours, pour {amount}.", { count: o.settled.count, days: o.days, amount: money(o.settled.cents) }) : ui("Aucune prime reçue depuis {days} jours.", { days: o.days }),
      next: join([
        o.filed.count ? ui("{count} dossier(s) déposé(s) sur la même période.", { count: o.filed.count }) : "",
        (o.instructed?.count || 0) > o.filed.count ? ui("{count} dossier(s) en cours d’instruction.", { count: o.instructed.count }) : "",
        o.awarded.count ? ui("{count} prime(s) accordée(s) en attente de versement, pour {amount}.", { count: o.awarded.count, amount: money(o.awarded.cents) }) : "",
        o.preparing.count ? ui("{count} dossier(s) à préparer ou à déposer.", { count: o.preparing.count }) : "",
      ]) || ui("Aucun dossier en cours."),
      action: open,
    };
  }
  if (o.domain === "tenders") {
    const d = o.deposited, open = { view: "tenders", label: ui("Ouvrir les marchés publics") };
    if (o.first) return { head: ui("Aucun avis de marché n’est encore retenu ici."), next: ui("Cherchez les avis publiés dans les marchés publics et gardez ceux auxquels vous pouvez répondre."), action: open, first: true };
    return {
      head: d.count ? ui("{count} réponse(s) déposée(s) en {days} jours.", { count: d.count, days: o.days }) : ui("Aucune réponse déposée depuis {days} jours.", { days: o.days }),
      tail: !d.count ? "" : join([
        ui("{inTime} sur {count} avec le reçu de la plateforme, avant la date limite.", { inTime: d.inTime, count: d.count }),
        closest(ui, o),
      ]),
      next: join([
        o.decided.awarded || o.decided.lost ? ui("Décisions reçues : {awarded} attribuée(s), {lost} perdue(s).", { awarded: o.decided.awarded, lost: o.decided.lost }) : "",
        o.undecided.count ? ui("{count} réponse(s) attendent la décision de l’acheteur.", { count: o.undecided.count }) : "",
        o.preparing.count ? ui("{count} réponse(s) en préparation.", { count: o.preparing.count }) : "",
        o.kept.count ? ui("{count} avis retenu(s) sans réponse commencée.", { count: o.kept.count }) : "",
      ]),
      action: open,
    };
  }
  if (o.first) return { head: ui("Cette équipe n’a encore rien reçu de vous."), next: ui("Donnez-lui un premier objectif, ou confiez-lui un premier travail dans la phrase ci-dessous."), needsGoal: true, first: true };
  if (o.goals.none) return { head: ui("Aucun objectif n’est fixé pour cette équipe."), next: ui("Sans objectif, rien dans ses dossiers ne dit si elle livre ce pour quoi elle existe."), needsGoal: true };
  return {
    head: ui("{met} objectif(s) atteint(s) en {days} jours, {active} en cours.", { met: o.goals.met, days: o.days, active: o.goals.active }),
    tail: o.goals.late ? ui("{count} en retard sur leur échéance.", { count: o.goals.late }) : "",
  };
}

/**
 * The same standing as `outcomeText`, as figures to read at a glance: a few counts with their label,
 * and, where the outcome is a share of a whole (accepted work taken on, orders received when
 * promised), the parts of that whole. Every value is a field of the outcome; nothing is computed
 * here but the label. Returns null before the first record and when no goal is set.
 */
// The closest a deposit came to its deadline: in minutes under an hour, so that thirty minutes never reads "0 hour".
const closest = (ui, o) => (o.closestMinutes == null && o.closestHours == null ? "" : o.closestMinutes != null && o.closestMinutes < 60 ? ui("Au plus juste, {count} minute(s) avant la date limite.", { count: o.closestMinutes }) : ui("Au plus juste, {count} heure(s) avant la date limite.", { count: o.closestHours }));
export function outcomeFigures(ui, o, money) {
  if (!o || o.first) return null;
  // `code` is the label's source, the same in every language: two figures that read alike in one language stay apart.
  const f = (count, label, { note = "", tone = "", detail = "" } = {}) => ({ code: label, count, label: ui(label, { count }), note, tone, detail });
  const whole = (parts) => { const kept = parts.filter((p) => p.count > 0); return kept.length && parts.reduce((n, p) => n + p.count, 0) > 0 ? kept : []; };
  if (o.domain === "sales") {
    const won = o.won.count;
    return {
      days: o.days,
      figures: [
        f(won, "offre(s) acceptée(s)", { note: won ? money(o.won.cents) : "", tone: won ? "good" : "" }),
        f(o.waiting.count, "offre(s) en attente du client", { note: o.waiting.count ? money(o.waiting.cents) : "" }),
        f(o.lost.count, "offre(s) perdue(s)"),
        f(o.complaints.open, "réclamation(s) à régler", { tone: o.complaints.open ? "warn" : "" }),
      ],
      track: whole([f(o.won.taken, "prise(s) en charge", { tone: "good" }), f(o.won.handed - o.won.taken, "transmise(s), pas encore prise(s) en charge", { tone: "mid" }), f(won - o.won.handed, "à transmettre", { tone: "warn" })]),
    };
  }
  if (o.domain === "purchasing") {
    const r = o.received;
    return {
      days: o.days,
      figures: [
        // "Received in full" is what the figure counts; whether each also holds every proof the outcome asks for is said beside it.
        f(r.count, "commande(s) reçue(s) en entier", { tone: r.count ? "good" : "", detail: [r.count && o.leadDays != null ? ui("{count} jour(s) en moyenne entre la demande et la réception.", { count: o.leadDays }) : "", !r.count ? "" : r.proven === r.count ? ui("Chaque commande reçue a toutes ses preuves.") : ui("{count} sans toutes leurs preuves.", { count: r.count - r.proven })].filter(Boolean).join(" ") }),
        f(r.paid, "payée(s), avec la référence du paiement"),
        f(o.waiting.count, "commande(s) en attente de livraison"),
        f(o.open.count, "demande(s) sans commande"),
      ],
      track: whole([f(r.onTime, "reçue(s) à la date promise", { tone: "good" }), f(r.late, "reçue(s) après la date promise", { tone: "warn" }), f(r.undated, "sans date promise", { tone: "mid" })]),
    };
  }
  if (o.domain === "grants")
    return {
      days: o.days,
      figures: [
        f(o.settled.count, "prime(s) reçue(s)", { note: o.settled.count ? money(o.settled.cents) : "", tone: o.settled.count ? "good" : "" }),
        // With the administration, whenever it was filed: a dossier filed six months ago is still in progress.
        f(o.instructed?.count ?? o.filed.count, "dossier(s) déposé(s), en cours d’instruction"),
        f(o.awarded.count, "prime(s) accordée(s), en attente de versement", { note: o.awarded.count ? money(o.awarded.cents) : "" }),
        f(o.preparing.count, "dossier(s) à préparer ou à déposer"),
      ],
      track: [],
    };
  if (o.domain === "tenders") {
    const d = o.deposited;
    return {
      days: o.days,
      figures: [
        f(d.count, "réponse(s) déposée(s)", { tone: d.count ? "good" : "", detail: [closest(ui, o), d.count && d.asApproved != null && d.count > d.asApproved ? ui("{count} déposée(s) avec d’autres fichiers que ceux approuvés.", { count: d.count - d.asApproved }) : ""].filter(Boolean).join(" ") }),
        f(o.decided.awarded, "marché(s) attribué(s)", { detail: o.decided.lost ? ui("{count} offre(s) perdue(s).", { count: o.decided.lost }) : "" }),
        f(o.undecided.count, "réponse(s) en attente de l’acheteur"),
        f(o.preparing.count, "réponse(s) en préparation"),
      ],
      track: whole([f(d.inTime, "avec le reçu de la plateforme, avant la date limite", { tone: "good" }), f(d.count - d.inTime, "sans reçu avant la date limite", { tone: "warn" })]),
    };
  }
  if (!o.goals || o.goals.none) return null;
  return {
    days: o.days,
    figures: [f(o.goals.met, "objectif(s) atteint(s)", { tone: o.goals.met ? "good" : "" }), f(o.goals.active, "objectif(s) en cours"), f(o.goals.late, "objectif(s) en retard", { tone: o.goals.late ? "warn" : "" })],
    track: [],
  };
}

/**
 * The "Measured by" figures of a purchasing, grants or tenders team, as short sentences under its
 * headline. Each carries the records it counts, those that miss it first. A figure the records
 * cannot give is said as not checked, with why, never shown as zero.
 */
export function outcomeMeasures(ui, o, money) {
  const list = o?.first ? [] : o?.measures || [], out = [];
  const add = (m, ...parts) => { const text = parts.filter(Boolean).join(" · "); if (text) out.push({ code: m.code, text, refs: m.refs || [] }); };
  for (const m of list) {
    const left = m.unchecked || 0;
    if (m.code === "price_paid") add(m, m.count ? ui("Facturé {billed} pour {quoted} au devis, sur {count} commande(s)", { billed: money(m.billedCents), quoted: money(m.quotedCents), count: m.count }) : "", m.above ? ui("{count} au-dessus du devis", { count: m.above }) : "", left ? ui("{count} sans facture : prix non vérifié", { count: left }) : "");
    else if (m.code === "invoices_first") add(m, m.count ? ui("{matched} sur {count} facture(s) rapprochée(s) à la première lecture", { matched: m.matched, count: m.count }) : "", left ? ui("{count} sans facture : rapprochement non vérifié", { count: left }) : "");
    else if (m.code === "margin") add(m, m.count ? ui("{met} sur {count} à la marge cible ou au-dessus", { met: m.met, count: m.count }) : "", left ? ui("{count} sans prix de vente ou aux coûts incomplets : marge non vérifiée", { count: left }) : "");
    else if (m.code === "filed_in_window") add(m, m.count ? ui("{inside} sur {count} déposé(s) dans les {months} mois suivant la facture des travaux", { inside: m.inside, count: m.count, months: 12 }) : "", left ? ui("{count} sans jour de facture : délai non vérifié", { count: left }) : "");
    else if (m.code === "corrections") add(m, m.count ? ui("{corrections} correction(s) demandée(s) pour {count} dossier(s) déposé(s)", { corrections: m.corrections, count: m.count }) : "");
    else if (m.code === "invoice_to_filing") add(m, m.count && m.days != null ? ui("{count} jour(s) en moyenne de la facture au dépôt", { count: m.days }) : "");
    else if (m.code === "filing_to_payment") add(m, m.count && m.days != null ? ui("{count} jour(s) en moyenne du dépôt au versement", { count: m.days }) : "");
    else if (m.code === "amounts") add(m, m.count ? ui("Estimé {estimated}, accordé {awarded}, reçu {received}", { estimated: money(m.estimatedCents), awarded: money(m.awardedCents), received: money(m.receivedCents) }) : "");
    else if (m.code === "deposits_per_notice") add(m, m.count || m.deposited ? ui("{deposited} réponse(s) déposée(s) pour {count} avis retenu(s)", { deposited: m.deposited, count: m.count }) : "");
    else if (m.code === "publication_to_kept") add(m, m.count && m.days != null ? ui("{count} jour(s) en moyenne de la publication à l’avis retenu", { count: m.days }) : "", left ? ui("{count} avis sans date de publication", { count: left }) : "");
  }
  return out;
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
      kept: { head: p.customer ? ui("Rien n’est changé dans le dossier de {customer}.", p) : ui("Cette phrase n’a rien changé."), next: "" },
      no_followup: { head: ui("Relance lue pour « {customer} », mais l’équipe ne suit aucun dossier ouvert à ce nom : rien n’est planifié pour ce client.", p), next: ui("Vérifiez le nom, ou ouvrez d’abord le dossier de ce client.") },
      no_rule: { head: ui("L’équipe ne lit pas de consigne dans cette phrase : rien n’est retenu."), next: ui("Une consigne dit quoi faire et sous quel délai, pour tous les dossiers : « Relancer tout devis sous 7 jours ».") },
      rule_unread: { head: ui("L’équipe n’a pas su reprendre « {words} » dans une consigne : rien n’est retenu.", { words: heard.params?.words || "" }), next: ui("Donnez un seul délai, en heures, jours, semaines ou mois : « Relancer tout devis sous 7 jours ».") },
      rule_range: { head: ui("Délai lu : {days} j. Cette consigne accepte de {min} à {max} jours : rien n’est retenu.", { days: heard.params?.days ?? "", min: heard.params?.min ?? "", max: heard.params?.max ?? "" }), next: "" },
      cannot_pay: { head: ui("L’équipe ne paie rien : aucun paiement ne part de l’application."), next: ui("Le paiement est le vôtre, depuis votre banque. L’équipe peut préparer ce qui le justifie si vous lui confiez ce travail.") },
      cannot_send: { head: ui("L’équipe n’envoie rien hors de l’application."), next: ui("L’envoi est le vôtre, depuis votre messagerie. L’équipe peut préparer le texte si vous lui confiez ce travail.") },
      cannot_publish: { head: ui("L’équipe ne publie rien."), next: ui("La publication est la vôtre. L’équipe peut préparer le contenu si vous lui confiez ce travail.") },
      cannot_delete: { head: ui("Rien n’est supprimé depuis une phrase."), next: ui("Ouvrez l’enregistrement concerné : la suppression s’y fait par vous, avec confirmation.") },
      cannot_act: { head: ui("L’équipe ne fait rien hors de l’application sur une phrase : ni paiement, ni envoi, ni publication, ni suppression."), next: ui("Ces actes sont les vôtres. L’équipe peut préparer ce qui les justifie si vous lui confiez ce travail.") },
    }[heard.reason] || { head: ui("Cette phrase n’a rien changé."), next: "" }
  );
}

/**
 * Where a line's sentence puts its count. The translation places the number with `{count}`; a sentence
 * written with `markedCount` carries that place between invisible separators, so the brief emphasises
 * the count itself and never another number that happens to equal it ("14 offers unanswered for more
 * than 14 days"). The brief shows the count large in front when the sentence opens with it, and
 * emphasised in place when its language puts it elsewhere.
 */
const MARK = "\u2063";
const MARKS = new RegExp(MARK, "g");
/** A count that agrees like a number (plural forms, comparisons) and is written with its place marked. */
export const markedCount = (count) => ({ valueOf: () => Number(count), toString: () => `${MARK}${Number(count)}${MARK}` });
export function countParts(sentence, count) {
  const raw = String(sentence ?? "");
  const at = raw.indexOf(MARK), end = at < 0 ? -1 : raw.indexOf(MARK, at + 1);
  if (end > at) {
    const before = raw.slice(0, at).replace(MARKS, ""), after = raw.slice(end + 1).replace(MARKS, "");
    const lead = !before.trim();
    return { lead, found: true, before: lead ? "" : before, after: lead ? after.trimStart() : after };
  }
  const text = raw.replace(MARKS, ""), m = text.match(new RegExp(`(?<!\\d)${Number(count)}(?!\\d)`));
  if (!m) return { lead: false, found: false, before: text, after: "" };
  return { lead: m.index === 0, found: true, before: text.slice(0, m.index), after: m.index === 0 ? text.slice(m[0].length).trimStart() : text.slice(m.index + m[0].length) };
}
