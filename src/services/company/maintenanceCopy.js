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
