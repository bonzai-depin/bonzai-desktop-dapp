/**
 * A stand-in for the local model in the fixtures: for the sentences the walks use, the reading a
 * model is expected to return, in the model's own JSON. It is deterministic and knows nothing of
 * the records. The repository still holds every reading to the sentence, so a walk passes only
 * when code can verify what this returns. What a model really returns is measured apart, by
 * `scripts/evaluate-sentence-reading.mjs`.
 */
const base = (kind, o = {}) => ({ kind, customer: null, decisions: [], case_type: null, offer_sent: null, proofs: [], amount: null, follow_up: null, question: null, instruction: null, order: null, ...o });
const decision = (customer, decision, stated, span, rest) => base("case_change", { customer, decisions: [{ customer, decision, stated, span }], proofs: rest ? [{ span: rest, status: "in_hand" }] : [] });
export function standIn(text) {
  const t = String(text).replace(/\s+/g, " ").trim();
  let m;
  if (/\?\s*$/.test(t)) return base("question");
  if ((m = t.match(/^Signale toute tâche .* depuis (\d+ jours)$/))) return base("instruction", { instruction: { rule: "task_stalled", span: m[1], prepares: false } });
  if ((m = t.match(/^(?:Relance tout devis|Toujours préparer la relance d’un devis resté sans réponse) sous (\d+ jours)$/))) return base("instruction", { instruction: { rule: "followup_within", span: m[1], prepares: /préparer/.test(t) } });
  if ((m = t.match(/^((?:Devis|Offre) envoyée?) à (.+?)(?: pour [^,]+)?, ([\d  ]+ €)$/))) return base("case_change", { customer: m[2], offer_sent: m[1], amount: { span: m[3], of: "offer" } });
  if ((m = t.match(/^(.+?) (n'a pas encore accepté) le devis$/))) return decision(m[1], "accepted", "denied", m[2]);
  if ((m = t.match(/^(.+?) (a accepté) le devis(?:, (.+))?$/))) return decision(m[1], "accepted", "made", m[2], m[3]);
  if ((m = t.match(/^(.+?) (a refusé) notre offre(?:, (.+))?$/))) return decision(m[1], "refused", "made", m[2], m[3]);
  if ((m = t.match(/^(?:Nouvelle demande de )?(\p{Lu}[\p{L}’'& -]*?) (?:demande|veut|pour) /u)) && !/^Une /.test(t)) {
    const amount = t.match(/\d[\d  ]* €/), follow = t.match(/relancer (.+)$/);
    return base("new_case", { customer: m[1], case_type: "opportunity", amount: amount ? { span: amount[0], of: "offer" } : null, follow_up: follow ? { span: follow[1] } : null });
  }
  if (/réclamation/.test(t)) return base("new_case", { case_type: "complaint" });
  return base("none");
}
