# Team brief, standing instructions and earned approval

Every team that is not a maintenance team or a Smart Workflow opens on `CompanyBrief.vue`. Maintenance keeps `CompanyMaintenanceBrief.vue` ([CMMS brief](CMMS_BRIEF.md)); both share the pieces listed under "Shared pieces".

## What the brief is

`teamBrief.brief(companyId, { now, since })` (`src/main/db/repos/teamBrief.js`) runs fixed queries and returns five sections: arrived, done, decide, unplaced, watch. A line is `{ code, count, params, refs }`: a count and the records counted. The screen builds each sentence from the line (`teamCopy.lineSentence`), and a line opens on its records. `since` is the owner's last visit (`gmao_brief_views`), or yesterday.

The local model may reword the lines into a short paragraph. `briefSummary.checkSummary` keeps the paragraph only when all of this holds; otherwise the fixed wording stays. No line, count or record comes from a model.

- Every number is in digits and is the count, or a figure, of the line its own clause speaks of. A count moved to another line, two lines added together and a number written in words are refused.
- A clause that speaks of a decision or an approval speaks of a line listed under "to decide".
- Every word of four letters or more is a word of the lines or one of a fixed list of connecting words, so a name, a cause or an event the lines do not carry is refused, capitalised or not.
- No name, date or reference foreign to the lines.

In Chinese, Japanese and Korean, words are not separated and the third rule cannot be held: the fixed wording is always shown and no model is asked (`canCompose`). The maintenance brief uses the same check.

## The outcome leads

The brief opens on where the team stands against what it exists for, then what stands in the way, then the counts of what it did. `brief().outcome` carries it:

- A team with a domain handler takes it from the handler's `outcome`. Sales (`salesDesk.salesOutcome`): offers accepted in the last 30 days and their amount, how many of them were handed to the team that carries the work out, offers waiting for the customer, offers lost, complaints open, and the blockers in order of cost (accepted work not handed over first).
- A purchasing, grants or public-tenders team is measured on the records of its trade (`src/shared/tradeOutcomes.js`, read through `teamTrades.js`). The card the team was created from decides (`charter.workspace.profile`), never records that happen to exist: a maintenance team also keeps purchase requests. These trades read no sentence, so `brief().domains` stays `["team"]`; they add an outcome and the lines its blockers open on.
  - Purchasing, 30 days: orders received in full, how many by the day promised when the order was issued (`order.promisedAt`: the expected delivery, else the required date, else the day the request needed the part; an order with none is said apart and never counted on time), average days from request to receipt, how many are paid with a bank reference. To decide: purchases waiting for a named approver, matched invoices to pay. To watch: orders late on their promise, invoices that differ from the order.
  - Grants, 90 days: premiums received and their amount, dossiers filed, premiums awarded and not yet paid. To decide: dossiers ready to approve and file. To watch: unfiled dossiers past or within seven days of their due date, and a quote signed before the premium was agreed.
  - Public tenders, 90 days: responses deposited, how many with the platform's receipt before the deadline, the closest margin in hours, decisions received, responses still waiting for the buyer. To decide: responses to approve, approved responses to deposit. To watch: undeposited responses past or within seven days of their deadline.
  - Before its first record, each says what to bring first and opens its own view.
- Any other team is measured on its goals (`teamBrief.teamOutcome`): met in 30 days, in progress, late. A team with no goal says that nothing in its records tells whether it delivers, and offers to set one.

Each blocker opens the line that counts it. The per-team outcomes, their tests and measures are defined in `docs/TEAM_OUTCOMES.md`.

## One sentence in

The box at the top takes one sentence. `teamBrief.understand` reads it by fixed patterns, in French and English, and returns what it understood before anything is saved:

| Read as | Module | What the owner confirms |
| --- | --- | --- |
| Standing instruction | `shared/teamRules.js` `parseRule` | The rule read back as its own sentence, and whether it prepares its action |
| Question | `shared/teamQuestions.js` | Nothing: the figure is the count or sum of the records listed under it |
| Record of the team's trade | the domain handler's `read` (sales: `shared/salesDesk.js` `readCase`) | A proposal: each value with its source (the sentence, a customer on file, an earlier case, an earlier correction, a default), corrected in place; one question per fact that is truly missing |
| Step of a case already followed | `salesDesk.readUpdate`: offer sent, accepted, declined, for a customer with a case that can make that move | The case, the new status, the amount and the proof of the customer's decision; only what is missing is asked |
| Order to pay, send, publish or delete | `shared/teamOrders.js` `readOrder`, before every other reading, for every team | Nothing is filed or handed over: the screen says the team does not do it and that it is the owner's act |
| Work to hand over | none | The sentence, word for word, and the role that receives it |

A decision is read only when the sentence states it as made. A denial ("has not accepted yet"), a condition ("if Dupont accepted"), an expectation ("will sign"), a question, or an acceptance of something else ("accepted to receive our quote", "accepted a meeting") changes nothing: the screen says so and names the customer. A sentence that says both an acceptance and a refusal asks which. A decision about a customer with no open offer is said, not filed as a new case.

The proof of a decision is read from this sentence only: a purchase order, a signed quote, or a message or call that is placed by a day, a sender or a channel. Every proof the sentence gives is kept, in the owner's words. A proof that is cancelled, awaited or denied is not one, and a reference the case carried before (a quote number) never stands in its place. When the sentence gives none, the owner is asked, and may answer that he only has the customer's word, which is recorded as such. What is shown as "read in your sentence" is the exact span of the sentence, matched on whole words.

A reading the owner did not mean can be switched to another kind. A sentence in another language is handed over as work; it is not read into a rule, a question or a record.

Correcting a proposed value before filing is remembered (`company_team_corrections`: what was heard, what was meant) and applied to the next sentence, where the source says so. The owner can forget a correction.

## Standing instructions and prepared actions

A rule is a code and whole numbers (`TEAM_RULES`). `teamStanding.findings` lists the records that break it; the brief shows them under "watch". A rule that names an action prepares it only after the owner turned that on: `teamStanding.propose` writes one `company_team_actions` row per record (`request_key` keeps it from being prepared twice), and the brief shows it for decision.

A prepared text is fixed wording over the record (`salesDesk.salesNotice`). The model may reword it; `grounding.checkGrounding` then compares every date, amount, time, reference and name against the record's facts, and a text that fails is shown with what it asserts and cannot be approved as it stands. Approving a customer text files it in the case. Nothing is sent: the application has no outbox for these teams.

## From accepted to delivered

A sales team's outcome is counted where the receiving team has created its work order, not where the owner clicked. An accepted offer is in one of three states (`salesDesk.handoverState`): to hand over; handed over, not yet taken on; taken on, with the work order number. The headline says how many are taken on, how many wait in the receiving team and how many are still to hand over. `outcome.delivered` is the test of the team's entry in [Team outcomes](TEAM_OUTCOMES.md).

Accepted work that was not handed over is the first blocker of a sales team. Its line offers the hand-over in place: the owner picks the receiving team and confirms, through the same `companySales.handoff` the sales screen uses. Only a team that keeps work orders can receive it (`companySales.takesWork`). Work handed over and not yet taken on is the next blocker, listed under "to watch" until the work order exists.

The other direction starts in maintenance. A technician's finding that calls for a quote is listed on the maintenance brief under "to decide" (`gmaoQuoteDrafts.waiting`). When the owner also runs a team that keeps customer cases, the finding can be proposed to it on one named click (`gmaoQuoteDrafts.proposeToSales`, reachable from the screen only, never by an agent's action): a case opens there as an enquiry with the client, the site, the finding's own words and what the technician said the follow-up needs. No amount is set. The case keeps its origin (`origin.kind = "finding"`, the team and the dossier) and the sales brief shows it under what arrived. The work order stays in maintenance and the finding is not proposed again unless a newer one is filed; both teams keep the trace with the owner's name. Once the customer accepts, the work comes back through the hand-over above.

The receiving team's brief counts the work first under "to decide" (`work_received`), with the customer, the amount, the proof and the request as the sales team recorded them. Its owner chooses a site, or has the site and its client created under the customer's name on the same click, and the work order is created. The sales brief then shows the offer as taken on, with the work order number.

## Earned approval

`shared/earnedRule.js` is the one rule for every team, maintenance included. A kind of action is offered to go without asking after `ACTION_STREAK` approvals in a row without a change, only when `TEAM_ACTIONS` declares it internal and reversible, and only after the owner turns it on by name. One edit or dismissal restarts the count. Undoing an action that went alone withdraws the permission. A kind that writes to a customer, moves money, publishes or deletes is never offered.

## Domain handlers

`teamStanding.handlers` maps a domain to the module that knows its records. `teamSales.js` is the first: it applies when the team has a sales channel, adds the lines and notices of customer cases, reads a case from a sentence, prepares follow-ups, acknowledgements and follow-up dates, and answers questions over cases. A team without a handler still has the generic brief, task rules, questions about its tasks and hand-over.

## IPC

`db:team:brief(companyId, method, input)` is owner-only and is not an agent action; the allowed methods are the `TEAM_BRIEF` list in `src/main/ipc/db.js`. `db:team:changed` tells open briefs to reload.

## Shared pieces

| Piece | Used by |
| --- | --- |
| `shared/earnedRule.js` | `gmaoActions.js`, `companyIntake.js`, `teamStanding.js` |
| `shared/briefSummary.js`, `services/company/writtenBrief.js` | both briefs |
| `components/company/company-brief.css` | both briefs |
| `components/company/CompanyProposal.vue` | `CompanyBrief.vue`, `CompanySales.vue` |

## Tests

`test/team-rules.test.mjs` covers the pure rules, readings, notices and questions. `test/team-brief.test.mjs` runs `test/fixtures/company/team-brief.js` against a database with every migration applied.

## Limits

- Sentences are read by patterns in French and English only.
- Sales is the only domain handler: the only trade a sentence is read into. Purchasing, grants and tenders have their outcome and lines computed, and their records are still entered in their own views. Billing has the generic brief.
- A grant dossier's `offerAcceptedAt` and `quoteSignedAt` are read by the outcome but no screen records them yet, so no grant counts as delivered until they are entered.
- The one-euro tolerance between a supplier invoice and its order (TEAM_OUTCOMES, purchasing default) is not applied: any difference is still a dispute.
- Team creation and Smart Workflow teams do not use the brief yet.
- Filing a document proposal automatically remains a maintenance feature.
