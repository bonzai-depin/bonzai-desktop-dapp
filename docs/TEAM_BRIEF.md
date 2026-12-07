# Team brief, standing instructions and earned approval

Every team that is not a maintenance team or a Smart Workflow opens on `CompanyBrief.vue`. Maintenance keeps `CompanyMaintenanceBrief.vue` ([CMMS brief](CMMS_BRIEF.md)); both share the pieces listed under "Shared pieces".

## What the brief is

`teamBrief.brief(companyId, { now, since })` (`src/main/db/repos/teamBrief.js`) runs fixed queries and returns five sections: arrived, done, decide, unplaced, watch. A line is `{ code, count, params, refs }`: a count and the records counted. Every count is counted by the database; `refs` shows at most 50. The header counts distinct subjects (`brief.subjects`): a task late and stalled is one thing in the way, said on two lines. The screen builds each sentence from the line (`teamCopy.lineSentence`), and a line opens on its records. `since` is the owner's last visit (`gmao_brief_views`), or yesterday.

The short paragraph above the lines is written by code. The local model is given the lines, numbered, and returns only which of them to mention and in which order (`briefSummary.summaryPrompt`, `chooseSummary`: unknown numbers and repeats are dropped, an empty choice falls back to the base order). `writeSummary` then writes each sentence from its line with the same wording and plural forms as the lines themselves, in all seven languages, under one of four fixed openings chosen by code from the section of the first line. No figure, state, name or word comes from a model, so every figure is the figure of its line by construction. Without a model the base order is shown. The maintenance brief uses the same pieces.

## The outcome leads

The brief opens on where the team stands against what it exists for, then what stands in the way, then the counts of what it did. `brief().outcome` carries it:

- A team with a domain handler takes it from the handler's `outcome`. Sales (`salesDesk.salesOutcome`): offers accepted in the last 30 days and their amount, how many of them were handed to the team that carries the work out, offers waiting for the customer, offers lost, complaints open, and the blockers in order of cost (accepted work not handed over first).
- A purchasing, grants or public-tenders team is measured on the records of its trade (`src/shared/tradeOutcomes.js`, read through `teamTrades.js`). The card the team was created from decides (`charter.workspace.profile`), never records that happen to exist: a maintenance team also keeps purchase requests. These trades read no sentence, so `brief().domains` stays `["team"]`; they add an outcome and the lines its blockers open on.
  - Days are calendar days (`src/shared/calendarDay.js`): a day a person typed (needed by, promised, delivery note, due date, offer accepted, quote signed) is stored and compared as `YYYY-MM-DD` in the device's zone, never as an instant, so a part needed on the 3rd and received on the 3rd at 09:00 is on time in every zone. An instant (a tender's deadline, the time on a platform's receipt) is typed in local time, stored in UTC and shown back local.
  - One record, one blocker: a record listed under one line of "to decide" or "to watch" is not listed under another; the order of the lines is the order of urgency.
  - Purchasing, 30 days: orders received in full, how many by the promised day, average days from request to receipt, how many are paid with a bank reference, and how many hold every proof. Every order has a promised day from the moment it is issued, with where it came from (`promisedFor`): the day agreed with the asking team, else the arrival day logistics knew, else the issue day plus the selected quote's lead time; an order issued before that was kept gets it by the same rule when read. A receipt counts on the day of its delivery note (`receivedDay`, today by default), not when it was typed. An invoice within one euro of its order is matched and keeps the difference. To decide: purchases whose current revision still lacks an approval, approved purchases to order, purchases refused or whose quote expired (another quote is selected, or a person closes the request with `closeRequest`), matched invoices to pay. To watch: orders late on their promise, invoices that differ from the order (until another invoice of the order is matched), and orders received that lack a proof, each naming which.
  - Grants, 90 days: premiums received and their amount, dossiers filed and still with the administration whenever they were filed, premiums awarded and not yet paid. The day the premium offer was accepted and the day the quote was signed are recorded in the dossier with the document each was read on, and locked once it is filed. To decide: dossiers ready to approve and file. To watch: a quote signed before the premium was agreed, unfiled dossiers past or within seven days of their due date, a requested correction past its day, and dossiers missing one of the two days.
  - Public tenders, 90 days: responses deposited, how many with the platform's receipt before the deadline, how many with the approved files, the closest margin (in minutes under an hour), decisions received, responses still waiting for the buyer. A deposit records the date and time printed on the platform's receipt and is judged on that. No deadline is not a deadline passed. To decide: responses to approve, approved responses to deposit. To watch: undeposited responses past or within seven days of their deadline, responses in preparation with no deadline, and responses deposited more than 90 days ago with no decision recorded. What the team holds in all is counted in SQL (`snapshot().counts`).
  - "Measured by": under the figures of these three teams, one line gives the measures of their entry in `TEAM_OUTCOMES.md` that the records hold (`outcome.measures`, written by `outcomeMeasures`). Purchasing: price paid against the quote on orders with a matched invoice (above means beyond the one-euro rounding), invoices matched at first reading (the first invoice recorded for an order agrees with it), and the job margin against the plan's target, reckoned as at ordering with the invoiced price in place of the quote's. Grants: dossiers filed within 12 months of the works invoice (`invoiceDay`, typed with its source and locked once filed like the two other days), corrections asked per filed dossier, average days from invoice to filing and from filing to payment, and estimated, awarded and received on settled dossiers. Tenders: responses deposited against notices kept, and average days from publication to keeping a notice. A measure the records cannot give is said as not checked, with why (no matched invoice, no selling price, no invoice day, no publication date), and never shown as zero. Each measure opens the records it counts, those that miss it first.
  - Before its first record, each says what to bring first and opens its own view.
- Any other team is measured on its goals (`teamBrief.teamOutcome`): met in 30 days, in progress, late. A team with no goal says that nothing in its records tells whether it delivers, and offers to set one. It says it has received nothing only when it has no goal, no task and an empty brief: a team that already received a document or waits on an approval has received something.
- Before the first record of a trade, a decision that already waits for the owner is the head of the brief, and the first-day words follow it.
- Planning waits for something asked (`companyAutomation.hasSomethingToPlan`): a live goal or an open task. A cancelled or reached goal and finished work ask nothing; such a team plans nothing on schedule, takes no lease, and says "Nothing asked yet" where its last run is shown. Found idle, it is planned again soon after it is given a goal (`heartbeat.goalsChanged`), so starter goals written after the first pass do not wait a full interval.

On screen the standing is one sentence and a few figures side by side (`teamCopy.outcomeFigures`): each is a field of the outcome under its own label, and where the outcome is a share of a whole (accepted work taken on, orders received when promised, responses deposited with their receipt) the first figure shows its parts as a bar with a legend. Under the sentence box, a strip gives the count of each part of the brief; a click shows that part alone. Lines are rows, not boxes, and both briefs share the styles.

Each blocker opens the line that counts it, and a record listed under a purchasing, grants or tenders line opens that record in its own view. The per-team outcomes, their tests and measures are defined in `docs/TEAM_OUTCOMES.md`.

## One sentence in

The box at the top takes one sentence. The local model reads it; code holds the reading to the sentence, and only code writes a proposal (`shared/teamSentence.js` `takeSentence`, behind `teamBrief.understand`).

1. The screen sends the sentence, and nothing of the team's records, to the local model in one call with a JSON answer, temperature 0, thinking off and a small token budget (`shared/sentenceReading.js` `readingPrompt`). The answer is typed fields, each with the exact words it was read from.
2. `checkReading` keeps only enumerated values and spans that stand in the sentence word for word. A span the model invented is dropped with what it carried; a decision that loses its span, or whose customer the model renamed, can only be asked.
3. Code decides what may be proposed:

| Read as | Held by | What the owner confirms |
| --- | --- | --- |
| Order to pay, send, publish or delete | `shared/teamOrders.js` `orderIn`: the verb list and the model's reading are two signals; either refuses, unless the sentence states a fact ("Payé par Dupont hier") or is an instruction to keep. Checked first, on every path, for every team | Nothing is filed or handed over: the screen says the team does not do it and that it is the owner's act. The links to another reading are hidden |
| Standing instruction | `teamRules.readRule`: the model or the word patterns name the kind; code reads the delay, the working days and the amount condition from the whole sentence | The rule read back as its own sentence, with what narrows it, and whether it prepares its action |
| Question | `teamQuestions.questionFrom` maps the reading to a typed query. A known customer is matched however it is typed; a period counts from the day a case was opened or entered the state asked for (an offer sent this week counts as sent even if accepted since), never from the last edit | Nothing: every figure is counted or summed by code over the records listed under it |
| New case, or a step of a case already followed | the domain handler's `read` (sales: `salesDesk.readSentence`) | A proposal: each value with the span it was read from or its other source (a customer on file, an earlier case, an earlier correction, a default), corrected in place |
| Work to hand over | none | The sentence, word for word, and the role that receives it |

A decision is proposed only when the model says it is made, by the customer, about the offer, and no guard pattern fires in that clause, and the patterns do not read the opposite. The patterns (denial, condition, expectation, hearsay, question, first person, another object such as a meeting or a delivery note) are vetoes: they decide nothing alone. In every other case the team asks one question, quoting the sentence: Accepted, Refused, No decision yet. The owner's answer is recorded as chosen by him. A decision about a customer with no open offer is said, not filed as a new case. Several customers in one sentence are read one after the other.

The day and the amount are parsed by code (`salesDesk.daysIn`, `amountsIn`) and held to their place in the sentence; the model's span only says which one is meant.

- **Day.** A follow-up day is one written in the clause of a follow-up word (relancer, rappeler, follow up, call back): a date elsewhere in the sentence ("facture 15/01 jointe", "pose prévue le 15 janvier") is never taken. Read: tomorrow and the day after, weekdays, "lundi en huit", "en quinze", "dans N jours / semaines / mois", "sous 48 h", "sous huitaine", "dans quinze jours" (14 days), "la semaine prochaine" (its Monday), "fin de mois", written dates with or without a year, ISO and dashed dates, "on the 15th". A weekday written with a date is one day and the date wins; when they fall on different days the owner is asked with both as buttons. A day that is not after today is refused whatever the year, one more than a year ahead is confirmed, and day words that could not be read give "Which day?" quoting them: never silence, never a guess. A date with no year that has just passed is asked, with next year's day as a button.
- **Amount.** A figure counts with its currency ("12 000 €", "€1,500", "EUR 1500", "12k€"); one glued to a date, a phone number, a minus sign or an exponent is none. A deposit never is the offer's amount ("3 000 € d'acompte sur 12 000 €" leaves 12 000 €). A range, a multiplication or two prices give one question with each figure as a button. Given before tax and with tax, the before-tax figure is the offer's. The tax basis is kept as read (`amountBasis`: `ht`, `ttc` or `unsaid`) and a prepared follow-up says "hors taxes" only when the sentence did or the amount was entered in the form, whose label says before tax. On a case already followed the amount changes only when the sentence says the price changed (new price, revised, negotiated, discount, instead of); otherwise a different figure is asked beside the recorded one.
 The customer is matched exactly to a record or is new. A proof is kept whole, in the owner's words, only when the model marks it in hand and no pattern denies it; one marked announced or denied is never recorded, and a reference the case carried before never stands in its place. When the sentence gives no proof the owner is asked, and may answer that he only has the customer's word, which is recorded as such.

An instruction is kept whole or not at all. Number words are read as French and English build them ("quatre-vingt-dix", "cent vingt", "one hundred and twenty"); hours round up to days, a week is 7 days and a month 30, and the rule is always shown in days. "Jours ouvrés" and "working days" make the rule count Monday to Friday (`shared/ruleDelays.js`), and its sentence says that public holidays are not known. "De plus de 5 000 €" or "under €2,000" is kept as `minCents` or `maxCents` on the two rules that speak of offers and cases; a record with no amount is outside such a rule. A range ("7 à 10 jours"), two delays, a vague quantity, an amount with no comparison or any other figure ("du lot 12") saves nothing and names the words (`rule_unread`); a delay outside the rule's range saves nothing and gives the range (`rule_range`).

Without a loaded text model the box says so in one line, with the way to load it, and lists the model's files as a download requirement where they are missing. Until then the patterns may only open a new case from a sentence that holds no decision word, question or standing rule; for anything else the owner chooses the reading. There is no silent fallback. With a remote model configured, nothing is sent unless the owner asks. "Reading…" shows at once and the box stays usable. Nothing is saved before the owner confirms.

A reading the owner did not mean can be switched to another kind. The order check is made again on the switched reading and when work is handed over.

Correcting a proposed value before filing is remembered (`company_team_corrections`: what was heard, what was meant) and applied to the next sentence, where the source says so. The owner can forget a correction.

## Standing instructions and prepared actions

A rule is a code and whole numbers (`TEAM_RULES`). `teamStanding.findings` lists the records that break it; the brief shows them under "watch". A rule that names an action prepares it only after the owner turned that on: `teamStanding.propose` writes one `company_team_actions` row per record (`request_key` keeps it from being prepared twice), and the brief shows it for decision.

A proposal is written from a state of its case: stage, next follow-up day, amount and label, and for a text the last contact (`teamSales.stateOf`, kept in the payload). The case's last edit is not part of it, so filing a text does not bring back a date the owner set aside.

- A dismissal or an undo holds for that state. The proposal comes back when one of those fields changes, or once the instruction's own period has passed again since the decision; it then says when it was set aside (`setAside`). An approved action is never asked again for the same state. The watch line keeps counting the case.
- A waiting proposal is withdrawn and prepared again when its case changed, the case no longer breaks the instruction, or the instruction's numbers changed (`teamSales.stands`). A waiting date that has passed is moved in place (`refreshed`).
- `decide` checks the same at approval: a proposal whose records changed is withdrawn, a new one is prepared, and the owner is told why (`CHANGED`). Nothing stale is filed, and the withdrawal counts neither for nor against the earned rule. Every decision is taken under a name; a chosen day is in the future and within a year.
- At most `MAX_WAITING` proposals of a kind wait. Cases already decided for their state take no place, and actions that go alone are all carried out in one pass. Candidates are listed first; the text and the facts are built only for those inserted, and the cases are read once per pass.
- Saving an instruction of a kind the team already has replaces it: the confirmation shows "Replaces: <old sentence>" and, when the new one no longer prepares the action, how many waiting proposals go with the old one.
- Keys written by earlier code (`sales:<kind>:<id>:<revision>`) are read as the same subject (`subjectOf`), and a state stored as a number is compared as that code compared it.

A prepared text is fixed wording over the record (`salesDesk.salesNotice`). The model may reword it; `grounding.checkGrounding` then compares every date, amount, time, reference and name against the record's facts, and a text that fails is shown with what it asserts and cannot be approved as it stands. Approving a customer text files it in the case. Nothing is sent: the application has no outbox for these teams.

## From accepted to delivered

A sales team's outcome is counted where the receiving team has created its work order, not where the owner clicked. An accepted offer is in one of three states (`salesDesk.handoverState`): to hand over; handed over, not yet taken on; taken on, with the work order number. The headline says how many are taken on, how many wait in the receiving team and how many are still to hand over. `outcome.delivered` is the test of the team's entry in [Team outcomes](TEAM_OUTCOMES.md).

Accepted work that was not handed over is the first blocker of a sales team. Its line offers the hand-over in place: the owner picks the receiving team and confirms, through the same `companySales.handoff` the sales screen uses. Only a team that keeps work orders can receive it (`companySales.takesWork`). Work handed over and not yet taken on is the next blocker, listed under "to watch" until the work order exists.

The other direction starts in maintenance. A technician's finding that calls for a quote is listed on the maintenance brief under "to decide" (`gmaoQuoteDrafts.waiting`). When the owner also runs a team that keeps customer cases, the finding can be proposed to it on one named click (`gmaoQuoteDrafts.proposeToSales`, reachable from the screen only, never by an agent's action): a case opens there as an enquiry with the client, the site, the finding's own words and what the technician said the follow-up needs. No amount is set. The case keeps its origin (`origin.kind = "finding"`, the team and the dossier) and the sales brief shows it under what arrived. The work order stays in maintenance and the finding is not proposed again unless a newer one is filed; both teams keep the trace with the owner's name. Once the customer accepts, the work comes back through the hand-over above.

One dossier is one sales case (`findingCases.js` reads where the case stands, each time; nothing is copied back):

- Only a running team whose workspace has the sales view is offered (`salesTeams`): not a paused, archived or dissolved one, nor a team that once recorded a complaint.
- While the case is followed, the finding is not offered again and `createQuote` on the dossier is refused: one fault, one price, set in the case. The maintenance brief lists the dossier under "to watch" (`findings_at_sales`) with the case's state: not priced, priced with the amount, accepted with the amount.
- What is filed later on the same dossier is offered as an addition to that case, whatever the visit day it reports: "newer" is what the case does not hold yet (the action's `seen` records). `proposeToSales` then adds the words to the case's scope (`companySales.addFinding`), dated; stage, price and proof stay as the salesperson left them.
- A case lost, deleted, or held by an archived or dissolved team puts the finding back under "to decide", saying why.
- Accepted work goes back to the work order the finding was made on. `handoff` refuses another team while that work order stands, the sales brief offers only the team that made the finding (`backTo`), and taking it on links the same work order (`sameOrder`): no second one, no site to choose. The maintenance brief then says it once under "done" (`findings_sold`) with the amount.
- A case opened from a finding is not a customer's request: the instruction "answer within N days" (`answer_within`) leaves it alone, so no acknowledgement is prepared for a customer who asked nothing.

The receiving team's brief counts the work first under "to decide" (`work_received`), with the customer, the amount, the proof and the request as the sales team recorded them. Its owner chooses a site, or has the site and its client created under the customer's name on the same click, and the work order is created. The sales brief then shows the offer as taken on, with the work order number.

## Earned approval

`shared/earnedRule.js` is the one rule for every team, maintenance included. A kind of action is offered to go without asking after `ACTION_STREAK` approvals in a row without a change, only when `TEAM_ACTIONS` declares it internal and reversible, and only after the owner turns it on by name. One edit or dismissal restarts the count; a proposal withdrawn because its records changed is not a decision and leaves the count as it was. Undoing an action withdraws the permission, whoever approved it. A kind that writes to a customer, moves money, publishes or deletes is never offered. In a restored copy no standing approval is restored (`company_team_autonomy`, `gmao_autonomy`, `gmao_action_autonomy`), and every decision of the original travels as history marked `imported`: it still holds for its record, and counts toward no streak, no record of decisions and no report standing.

## Domain handlers

`teamStanding.handlers` maps a domain to the module that knows its records. `teamSales.js` is the first: it applies when the team has a sales channel, adds the lines and notices of customer cases, reads a case from a sentence, prepares follow-ups, acknowledgements and follow-up dates, and answers questions over cases. A team without a handler still has the generic brief, task rules, questions about its tasks and hand-over.

## IPC

`db:team:brief(companyId, method, input)` is owner-only and is not an agent action; the allowed methods are the `TEAM_BRIEF` list in `src/main/ipc/db.js`. `db:team:changed` tells open briefs to reload.

## Shared pieces

| Piece | Used by |
| --- | --- |
| `shared/earnedRule.js` | `gmaoActions.js`, `companyIntake.js`, `teamStanding.js` |
| `shared/briefSummary.js`, `services/company/writtenBrief.js` | both briefs |
| `shared/sentenceReading.js`, `shared/teamOrders.js` | both briefs: the maintenance brief refuses an order before handing words to the team |
| `services/company/teamModels.js` | the download requirement of a team's missing models |
| `components/company/company-brief.css` | both briefs |
| `components/company/CompanyProposal.vue` | `CompanyBrief.vue`, `CompanySales.vue` |
| `components/company/SecondStep.vue` | both briefs: every act that takes something away (dismiss, undo, remove, forget, reject, withdraw) opens a second step below the first button, whose button names the act and hears no click for 400 ms |

## Tests

`test/team-rules.test.mjs` covers the pure rules, notices and questions. `test/team-brief.test.mjs` runs `test/fixtures/company/team-brief.js` against a database with every migration applied, with a stand-in reader in place of the model. `test/team-proposals.test.mjs` holds the proposal lifecycle: a changed case at approval, a passed day, a dismissal that survives a filed text, old keys, the cap, and counts past every limit. `test/team-brief-load.test.mjs` holds the budget: with three acting instructions the brief opens under 150 ms at 1,500 cases and under 500 ms at 5,000, a question answers under 200 ms at 5,000, and no more texts are built than will wait.

`test/fixtures/sentence-corpus.mjs` holds about 200 sentences with the reading each calls for. `test/sentence-reading.test.mjs` runs the verifier over canned model answers, wrong ones included (accepted on a denial, an invented span, a deposit called the offer's amount): the result must be a question, never a wrong proposal. `node scripts/evaluate-sentence-reading.mjs --app http://127.0.0.1:9333` runs the corpus against the loaded model, outside the suite, and prints right, asked and wrong per category.

## Limits

- The reading prompt, the vetoes and the corpus are French and English. A sentence in another language is read by the model with no veto written for it; what code cannot hold is asked.
- Reading a sentence takes the local model several seconds.
- Sales is the only domain handler: the only trade a sentence is read into. Purchasing, grants and tenders have their outcome and lines computed, and their records are still entered in their own views. Billing has the generic brief.
- A grant dossier's `offerAcceptedAt` and `quoteSignedAt` are read by the outcome but no screen records them yet, so no grant counts as delivered until they are entered.
- The one-euro tolerance between a supplier invoice and its order (TEAM_OUTCOMES, purchasing default) is not applied: any difference is still a dispute.
- Team creation and Smart Workflow teams do not use the brief yet.
- Filing a document proposal automatically remains a maintenance feature.
