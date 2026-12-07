import { readRule, looksStanding } from "./teamRules.js";
import { orderIn, unreadAct } from "./teamOrders.js";
import { checkReading } from "./sentenceReading.js";
import { looksLikeQuestion, readQuestion, answerQuestion, questionFrom } from "./teamQuestions.js";

/**
 * What a team does with one sentence its owner typed. The local model reads the sentence; this
 * function holds the reading to the sentence and alone decides what is shown back. It writes
 * nothing: every result is something the owner confirms, answers or closes.
 *
 * `reading` is the model's raw answer, or null when no model read the sentence. `as` is the owner's
 * word on how to take it ("question", "record", "rule", "task", or "statement" when one signal alone read
 * an order in words that state a fact), `decided` their answer to "accepted,
 * refused or not yet". `domains` are the team's rule domains; `trade` is its typed records' reader
 * (`{ read(words, options) }`, returning what `salesDesk.readSentence` returns) or null; `data()`
 * gives the records a question is answered from.
 *
 * Returns one of: `rule`, `answer`, `proposal`, `ask` (the owner says what the customer decided),
 * `choose` (the owner says how to take the words; `ask: "do_or_note"` when only "a task or a statement?"
 * is left), `task` (work to hand over, on confirmation) or `nothing` with its reason. A sentence about
 * several customers carries the others in `rest`.
 */
export function takeSentence(text, { reading: raw = null, as = null, decided = null, now = Date.now(), domains = ["team"], trade = null, data = () => ({ tasks: [], cases: [], customers: [] }) } = {}) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 4000);
  if (!words) throw new Error("Write a question, an instruction or what happened.");
  const nothing = (reason, params = {}) => ({ kind: "nothing", text: words, reason, params });
  // The model's reading arrives like any other input: it is held to the sentence here before anything uses it.
  const read = checkReading(words, raw);
  const byWords = readRule(words, domains), byModel = read?.kind === "instruction" && read.instruction ? readRule(words, domains, read.instruction) : null;
  const rule = byWords?.rule || null, described = byModel?.rule || null;
  const standing = looksStanding(words) && !looksLikeQuestion(words);
  const standingRule = rule && standing ? rule : null;
  // An instruction the team cannot keep as written (a range, words it could not read, a delay out of the rule's range)
  // is said, with the words: nothing is saved rather than a rule that says less than the sentence.
  const trouble = byModel?.problem || (standing || as === "rule" ? byWords?.problem : null) || null;
  const refusedRule = () => nothing(trouble.code === "range" ? "rule_range" : "rule_unread", trouble);
  // What the team's own trade reads: one entry per customer the sentence speaks of, the first shown, the rest after it.
  const tradeReads = (options) => {
    const results = trade ? trade.read(words, options) : null;
    if (!results?.length) return null;
    const [first, ...rest] = results.map((r) =>
      r.kind === "none" ? nothing(r.reason, { customer: r.customer || "", stage: r.stage || "" })
        : r.kind === "ask" ? { kind: "ask", text: words, ask: { domain: r.domain, customer: r.customer, quote: r.quote || "", stated: r.stated || null, choices: r.choices || [] } }
          : r.kind === "unread" ? { kind: "choose", text: words, customer: r.customer || "" }
            : { kind: "proposal", text: words, proposal: r });
    return rest.length ? { ...first, rest } : first;
  };
  // A day to follow up a customer whose case is open ("relancer Martin lundi") is that case's, whatever kind the model gave
  // the words: never an instruction refused, a task handed over or a second case. Read once, and only when asked for.
  let later;
  const followUp = () => {
    if (later === undefined) { const got = read && trade && read.kind !== "question" ? tradeReads({ reading: read }) : null; later = got?.kind === "proposal" && got.proposal.kind === "followup" ? got : null; }
    return later;
  };
  // An order to pay, send, publish or delete is refused here, whichever way the owner asks the words to be taken:
  // before any reading could file it, keep it or hand it to an agent. Any reading of an order refuses, the model's
  // included, unless code reads its words as something else. Only a clause the team reads as one of its rules is
  // exempt: an instruction to keep prepares, it does not act; every other sentence and clause beside it is checked.
  const instruction = (part) => !!(readRule(part, domains)?.rule || (read?.instruction && readRule(part, domains, read.instruction)?.rule));
  const order = orderIn(words, read, { keeps: !!(standingRule || described || trouble), standing: instruction, followsUp: () => !!followUp() });
  // Where one signal alone named an order, the owner may say the words state a fact; where both did, the refusal stands.
  if (order && !(as === "statement" && !order.both)) return nothing(`cannot_${order.order}`, { quote: order.quote, both: order.both });
  // Words that name a payment the owner says state a fact are noted as such and change nothing: never a case or a
  // proposal written from a request to pay ("Le fournisseur demande qu'on lui vire 500 €").
  if (order?.order === "pay") return nothing("kept");
  // An order the model read where code reads the words as something else ("Mail de Dupont : il accepte") is no reading of
  // what they say: the sentence is taken as if no model had read it.
  const reading = read?.kind === "order" ? null : read;
  // Words the owner says state a fact are a record or nothing: never work handed to an agent.
  const stated = as === "statement";
  if (stated) as = null;
  if (as === "task") return { kind: "task", text: words };
  // Asked to keep it as an instruction, and no instruction reads: said so, never turned into work for an agent.
  if (as === "rule") return rule || described ? { kind: "rule", text: words, rule: rule || described } : trouble ? refusedRule() : nothing("no_rule");
  // The model maps a question to the fixed schema; every figure of the answer is computed from the records.
  const answer = () => {
    const d = data(), context = { customers: d.customers, now, hasCases: !!trade };
    const q = (reading?.kind === "question" && questionFrom(reading.question, context)) || readQuestion(words, context);
    return q ? { kind: "answer", text: words, ...answerQuestion(q, d) } : { kind: "answer", text: words, understood: null };
  };
  if (!as && !stated && !decided && !standingRule && followUp()) return later;
  if (trouble && !rule && !described && as !== "question" && as !== "record" && !decided && (reading ? reading.kind === "instruction" : true)) return refusedRule();
  if (as === "question") return answer();
  if (decided) return tradeReads({ reading, decided }) || nothing("kept");
  if (as === "record") return tradeReads({ reading, fresh: true }) || { kind: "choose", text: words };
  // No model has read the sentence: the patterns may open a new case from a sentence that holds no
  // decision word, and a decision is asked of the owner. Anything else is theirs to say how to take.
  if (!reading) return (looksLikeQuestion(words) || standingRule ? null : tradeReads({})) || (stated ? nothing("kept") : { kind: "choose", text: words });
  // The patterns read a customer's decision where the model read a rule, a question or nothing at all: one question to the
  // owner, never a rule kept, an answer "no" or work handed to an agent. A follow-up the words rule out ("Pas besoin de
  // relancer Martin lundi") changes nothing in that case: no task either.
  if (trade && !["new_case", "case_change"].includes(reading.kind) && !reading.decisions.length) { const read = tradeReads({ reading }); if (read?.kind === "ask" || read?.kind === "nothing") return read; }
  // The words ask a question the model read as something else that is no customer case: the two readings disagree on the kind,
  // and the owner says how to take them ("Combien de tâches ?" read as nothing is not work to hand over).
  if (!["question", "new_case", "case_change"].includes(reading.kind) && !reading.decisions.length && looksLikeQuestion(words)) return { kind: "choose", text: words };
  // An instruction is kept only when it is one of this team's rules, with a delay in the rule's range; any other is work to hand over, shown as such.
  if (reading.kind === "instruction" && (described || standingRule)) return { kind: "rule", text: words, rule: described || standingRule };
  if (reading.kind === "question") return answer();
  if (["new_case", "case_change"].includes(reading.kind) || reading.decisions.length) { const read = tradeReads({ reading }); if (read) return read; }
  if (stated) return nothing("kept");
  // Work goes to an agent on the model's reading only where code reads the words positively as no order: every word of
  // paying, sending, publishing or deleting in them read as something else, in a script those words are known in.
  // Otherwise the owner is asked one question, and nothing is created.
  return unreadAct(words, { followsUp: () => !!followUp() }) ? { kind: "choose", text: words, ask: "do_or_note" } : { kind: "task", text: words };
}
