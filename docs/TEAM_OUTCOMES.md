# Team outcomes

What each team type exists to deliver, how its own records show that it did, what the best products outside do, and what is missing today. A team is judged against its entry here before its screens are judged: a brief, a proposal or a tour that does not move the team toward its outcome is not progress.

Entries were checked against the code and the sources on 2026-12-05. Line numbers move; re-check a line before relying on it.

## Reading an entry

| Line | What it says |
| --- | --- |
| **Outcome** | The result, in the words of the person who asked for it. |
| **For** | Who uses the result. |
| **Delivered when** | A test anyone can run on the team's saved records. |
| **Measured by** | What the records show over time. |
| **Today** | How the result is produced now, with the files that do it. |
| **Outside** | The bar, with its source. "(summary)" marks a source read only as a search summary, to verify before relying on it; "(vendor)" marks a vendor's own claim. |
| **Missing** | Gaps against the outcome, most important first. |
| **Market** | Where the agent job market serves the outcome: what the team would buy because the device cannot do it, and what it could sell because it delivers it reliably. Funding, accepting and listing always wait for the owner. |
| **Default** | A choice made on 2026-12-05 without the owner. It stands until he changes it. |

## Rules for every team

- The home of a team leads with where it stands against its outcome, then with what needs the owner.
- A walk of a team ends at the delivered outcome, not at the last screen.
- A break between first input and delivered outcome is fixed before anything is polished.
- The owner is asked only what the outcome needs. Whatever the team's records, the sentence or an earlier correction already say is proposed, with its source.
- A sentence the owner writes is read by the local model and held to the owner's words by code: every value shown cites the exact words it came from, and a reading the code cannot confirm becomes one question, never a proposal. For a decision, a proof, an amount or a day, the model's reading and code's own reading of the same clause must agree; where only one of them reads it, the team asks. Neither makes a proposal alone.
- A figure on screen is computed by code from records. A model may choose what to say first; it never writes a count, an amount or a state.
- A day typed by a person is a calendar day and is compared as a day; it is never turned into an instant. A time that matters to the outcome (a tender deadline, the time on a platform's receipt) is typed in local time and judged as typed, not as the moment it was entered.
- A headline says "delivered" only for what the entry's test covers in full; a part the records cannot show is named as not checked.
- A proposal that waits is checked again against the records when the owner approves it. If the case, the instruction or the day has changed since it was written, it is prepared again and the stale one is never filed or counted.
- Setting a proposal aside, or undoing an action, holds for the state it was decided on. The team asks again when that state changes or when the instruction's own period has passed once more, and says when it was set aside.
- An instruction is kept only as understood in full. Words the team could not read are named and nothing is saved; a condition is never dropped to make the instruction fit.
- An amount keeps the tax basis its sentence gave. A deposit, a range or a second figure never replaces an offer's amount, and a figure that differs from the recorded one is always asked, with both shown.
- In a restored copy, earlier decisions are history. Approval that was earned is earned again.
- Money, publication, deletion and anything sent outside always wait for the owner. Approval that is earned covers internal, reversible work only.
- A team that keeps records about people or companies runs on this device, whatever the app's network mode. Using the providers the owner selected is that team's own switch, off until they turn it on, and it says what will be sent. A media team follows the app's network mode. A result made elsewhere says where it was made and what was sent.
- A missing model is a download requirement. A step that could not run is never shown as a result.

## Company context, approvals, schedules and sources

The bar is Ollo's platform (vendor, askollo.com/en/platform, read 2026-12-10). It offers a shared company context, a relevance filter before each model call, proactive scheduled agents, approval cards and search that cites its sources. BonzAI meets the bar when every standard below holds on this device, works offline, and sends nothing a team's privacy rule keeps. Each standard has a test anyone can run, named in [Company standards](COMPANY_STANDARDS.md).

1. **Company context.** Each company keeps one local register of its customers, sites, people, terms, and who decides what.
   - Code builds the register from records its teams already keep: maintenance, sales, purchasing, billing and intake. A model never invents an entry.
   - Each entry cites the record it came from and when.
   - Every team of the company reads the register, and a records team's entries never leave the device unless that team's providers switch is on.
   - Delivered when: a customer's address changed in one team's record appears, with its source and date, in every other team's next prompt and screen.
2. **Conflicts go to the owner.** Two records that disagree on the same fact (an address, a contact, a price, who decides) are both kept and the fact is marked disputed. A newer record never silently replaces an older one. Until the owner chooses, no action uses either value, and the team says why it waits.
   - Delivered when: two disagreeing records produce one question in the owner's brief, and no proposal uses either value.
3. **Only what changes the answer.** Before a model call, code selects the context: the entities the task names, their records and the rules that apply. A relevance pass then drops what would not change the answer, and the call keeps a list of what was sent.
   - Measured by: context size per call, and success on the team's test sentences. Context shrinks and success does not fall.
   - For any answer or draft, the owner can see what was sent.
4. **Approval cards.** Every waiting action shows:
   - one sentence on its effect in the owner's language ("Writes a draft in Gmail. Nothing is sent.");
   - its exact arguments: recipient, subject, body, amount with currency, provider, the files that leave;
   - the record it rewrites, once, by the name it is filed under on this device, never by the name the action gives it;
   - whether it can be undone, and what leaves the device.
   The choices are Allow once, Allow for this task (internal, reversible work only) and Deny with a reason. Pay, transfer, delete, publish and send are allowed once each, every time.
   - Delivered when: a test renders every action of every action source with its effect sentence in all seven languages and its arguments.
5. **Schedule.** Each team has one view of its recurring work: what runs, the next run in local time, the last run and how it ended (waiting for the owner, done, or failed with its reason), with pause and run now.
   - Delivered when: every schedule and heartbeat of the team appears, its next run computed by code and its last outcome read from records.
6. **Sources on every answer.** Any answer, draft or proposal a team shows cites what it used, numbered and dated: records, files and emails, each one openable. A claim without a source says so, and an exception the sources contain is stated, such as an older contract under other terms.
   - Delivered when: a test over a team's answers finds, for each claim, a citation or a "no source" mark.
7. **Work found from day one.** Once the owner connects mail or a calendar (read on this device, the owner's own switch), the team proposes the work it found there, each item with its source. It acts on none of it.
8. **Agents elsewhere.** Company context is never sent to an outside assistant. A connector for agents on this device is off by default, honours each team's privacy rule, and lists what it served.

## The teams

What a person can create today is the 32 cards of the creation screen: 20 presets (`src/services/company/workspacePresets.js`) and 12 installed Smart Workflow teams (`src/services/company/workflowTeams.js`). Ten more templates exist in `src/services/company/templates.js` and are offered nowhere.

| Group | Teams | Entry |
| --- | --- | --- |
| Company operations | Maintenance, sales, purchasing, grants, public tenders | [Company operations](#company-operations) |
| Back office | Invoices, collections, payments, leads, weekly report | [Back-office jobs](#back-office-jobs-invoice-collections-payments-leads-report) |
| French paperwork | Accounting and close, audit preparation, tax review, founder tax, copropriété, property and succession | [French paperwork](#french-paperwork) |
| Short-stay rentals | Turnover, guest messaging, maintenance exceptions, owner reports | [Short-stay rentals](#short-stay-rentals) |
| Media | Podcast, music video, anime, meditation, video captioning, finger frame, live streaming | [Media productions](#media-productions) |
| Research and markets | Card analysis, mass chat, brokerage council, prediction-market positions, chart forecasts | [Research, collectibles and markets](#research-collectibles-and-markets) |
| Not offered | Ten templates, the disabled prediction-market maker | [Templates no creation screen offers](#templates-no-creation-screen-offers) |

The groups differ in what they keep. Maintenance, sales, purchasing, grants and tenders keep records of their trade, so their outcome can be computed. Media teams keep a journal of each production. Every other team keeps tasks and text, and its entry says which records it needs before anything else.

## Company operations

Ten cards on the creation screen: maintenance, sales, purchasing, grants, public tenders, and five back-office jobs formed from one template. The first five keep records of their trade; the last five keep tasks and text. [Back office](BONZAI_BACK_OFFICE.md) and [Company finance](COMPANY_FINANCE.md) state the limits of the records.

How they run today:

- **Creation** asks a business name, an activity, how the work is done today and the tools in use (`CompanyIntakeWizard.vue:58-63`). A template's own questions are asked only of the French paperwork teams (`:61, :158`), so the territory, the contract, the approver or the invoice cadence a template lists are never asked.
- **Staffing follows the card, then the words typed.** Five templates map to a fixed set of roles; every other team is staffed from a word search over the card's id, the activity and the free-text answer, in a fixed order: purchasing, maintenance, stays, finance, revenue, support (`workspaceBlueprints.js:77-112`). A team with no match gets a coordinator, an operations role and a process analyst.
- **Completion.** A task is done when every step returned a result that can be checked; a goal with success criteria waits for the owner's "Confirm outcome". These checks cover that the work ran, not that what the model wrote is true ([Back office](BONZAI_BACK_OFFICE.md)).
- **The brief.** Sales is the only trade whose outcome the brief computes from its records. Every other team here is measured on the goals its owner set, and a team with no goal is told that nothing in its records says whether it delivers (`src/main/db/repos/teamBrief.js:86-100`). Maintenance has its own daily brief ([CMMS brief](CMMS_BRIEF.md)).

**Defaults for all ten.**

- A team that keeps records of its trade gets its outcome computed from them and shown first, as sales has. Purchasing, grants and tenders already hold the records; only the computation is missing.
- A team's roles are fixed by its card. Words typed in a free-text answer never change who is staffed.
- Nothing is sent to a customer, a supplier, a buyer or an administration without the owner's approval of that message. Paying is never done by the app.

### Maintenance (`hvac_gmao`, template `hvac_residential`)

- **Outcome.** "Each site's equipment is maintained as its contract requires, and I hold the proof that gets the work accepted and invoiced."
- **For.** The contractor's manager; the client's site managers read their own limited view.
- **Delivered when.** For a period, every preventive visit due and every request received has a completed work order with its report, its photo where the contract asks for one and the client's acceptance dated inside the contract deadline, and each accepted order is on an invoice.
- **Measured by.** Preventive visits done against due; share of corrective work restored inside the contract deadline; days from completion to acceptance and from acceptance to invoice; orders with no site or no evidence.
- **Today.** Work orders move through fixed states (`src/services/company/gmaoDomain.js:21-59`); deadlines come from each client's contract (`src/main/db/repos/gmao.js:733-754`). Completion needs restoration, a report, a photo when required and acceptance (`gmaoDomain.js:100-117`); the invoice comes only after acceptance. Technicians report through a link served from the owner's device; the phone keeps a report until the device answers, and code checks it on arrival against what its work order asks (what was done, the photo where the maintenance plan asks for one, the site's signature): complete, it is filed with nobody reading it, and an incomplete one reaches the owner's brief with what it lacks ([field access](CMMS_FIELD_ACCESS.md)). Clients read a limited view and export it ([client view](CMMS_CLIENT_VIEW.md)). Refrigerant operations are kept per circuit and prefill Cerfa 15497*04; the year's figures (charged and recovered per fluid, leak checks per equipment and by charge threshold, from the plate's figures the owner enters) are counted from them, each with its records and with what could not be counted named; nothing is declared or sent ([refrigerant forms](CMMS_REFRIGERANT_FORMS.md)). For each equipment of 4 to 70 kW the last completed preventive work order gives the day the next maintenance falls due, and the attestation for the client is prepared from it as one page that follows the order's thirteen items, with a blank where the dossier holds nothing; an equipment with no completed maintenance is named, not shown as up to date ([maintenance attestation](CMMS_MAINTENANCE_ATTESTATION.md)). The owner enters the team's hours, its closed days and who is on call; each contract deadline is then read against who was on duty, and outside those hours with nobody on call it reads "nobody on duty", never "met" (`src/shared/dutyHours.js`, `src/main/db/repos/gmaoDuty.js`, [CMMS brief](CMMS_BRIEF.md)). A finding proposed to the sales team is priced there; the work the customer accepts comes back on its work order and is offered on its invoice, with the rate left empty when no quote or contract gives it (`src/main/db/repos/soldWork.js`). Every visit, the proposed week, a contract's first and last days and a maintenance plan's due day are read on the sites' clock, never the device's (`src/main/db/repos/companyZone.js`). Taking back a slot, an accepted week, a filing or a permission is signed with the owner's name. Planned visits are written in the owner's connected calendar on a standing instruction given under their name; the calendar invites and notifies nobody, follows a visit that moves or is cancelled, and a write it refuses is said in the brief (`src/main/gmao/calendar.js`).
- **Outside.** Leak checks by charge threshold with records kept five years ([Regulation (EU) 2024/573](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:L_202400573)). An intervention sheet for every refrigerant operation, signed by both parties, kept five years ([environment code, R543-82](https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006074220/LEGISCTA000006188988/)). A yearly refrigerant declaration by 31 January ([AIDA](https://aida.ineris.fr/node/27479)). Refrigerant waste slips go through Trackdéchets ([FAQ](https://faq.trackdechets.fr/fluides-frigorigenes/informations-generales.md)). Systems of 4 to 70 kW are maintained every two years, with an attestation within 15 days ([environment code](https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006074220/LEGISCTA000042166007/)). Field-service products state mobile reports, signatures and dispatch (Praxedo, ServiceTitan: vendor).
- **Missing.**
  1. Regulated outputs are prepared and completed by hand: the yearly declaration is not laid out under its own headings, and the attestation's six visit items are printed as the technician wrote them on the phone, not captured as measured values. The brief says what is due (a two-year maintenance, an attestation, a leak check, a missing plate or power) and opens a due maintenance as a work order on the owner's click; it plans and declares nothing itself.
  2. A field report reaches the dossier only once the owner's device is reachable (the phone keeps it until then). Code judges its completeness, the work order it names and whether its times can be; a refused entry is said in the brief with the reason. It does not judge content: a wrong measurement in a complete report is filed as written.
  3. No run with a real mailbox, SMS or calendar account is recorded. The road from a client's mail to the visit in the calendar is rehearsed on the product's own code against stand-in providers on this machine, which a record marks as a rehearsal wherever it is kept; the steps for the owner's accounts are written down (`docs/CMMS_CONNECTORS.md`). In that rehearsal the reading of the mail is given, and Outlook mail is not walked.
- **Market.** None. Client sites, contacts and recordings stay on the device.
- **Default.** The team prepares regulated documents and declares nothing. Households are out of scope, whatever the template's id says. A finding that needs a quote is proposed to the sales team as a case, on the owner's click: one dossier is one case, a later finding is added to it, and the work once accepted goes back to the work order it came from. On-call is entered by the owner as a name and a period; until it is, a deadline outside working hours is shown as "nobody on duty", not as met.

### Sales & customer relations (`sales_team`)

- **Outcome.** "Requests become accepted, priced work that the team doing it has taken on, and complaints are settled."
- **For.** The owner, and the team that carries the work out.
- **Delivered when.** Every case accepted in the last 30 days holds an amount, the proof of the customer's decision and a hand-over whose receiving team has created its work order; no complaint has been open more than 7 days.
- **Measured by.** Offers accepted in 30 days and their amount; share taken on by the receiving team; accepted against lost; days from request to offer and from offer to decision; complaints open past 7 days.
- **Today.** The owner writes a sentence; fixed patterns read it into a proposed case or a change of state; nothing is saved before the owner confirms ([Team brief](TEAM_BRIEF.md)). An amount is required from the offer on, and proof of the customer's decision at accepted, lost and closed (`src/main/db/repos/companySales.js:39-40`). Offers unanswered 14 days, complaints open 7 days and accepted work not handed over in 3 days are raised (`src/shared/salesDesk.js:190-206`). A hand-over opens a request on the receiving team, which creates a work order by choosing one of its sites (`companySales.js:62-83`). The headline counts the work as delivered at the hand-over click: on 2026-12-05 it read "All are handed to the team that carries them out" while the receiving team had no site and no work order. No quote document exists: a case stores a scope, a price and a reference. Nothing is sent or received.
- **Outside.** A French quote has required content and binds the seller once accepted ([service-public](https://entreprendre.service-public.gouv.fr/vosdroits/F31144)). Most companies answer enquiries too slowly to qualify them ([Harvard Business Review, 2011](https://hbr.org/2011/03/the-short-life-of-online-sales-leads)). Complaint handling has a standard, ISO 10002 ([ISO](https://www.iso.org/standard/71580.html)). Business-to-business email prospecting needs no prior consent but must offer an objection in each message ([CNIL](https://www.cnil.fr/fr/la-prospection-commerciale-par-courrier-electronique)). CRM products state stages with exit criteria and automatic follow-ups (Salesforce, HubSpot, Pipedrive: vendor).
- **Missing.**
  1. The offer itself: a quote with lines, the required content and a total, that the customer can accept.
  2. Delivery counted when the receiving team has taken the work on, not when the owner clicked; and a receiving team that is not maintenance.
  3. A way in and out: enquiries read from the mailbox into proposed cases, replies sent on approval. Until then the reply time is the owner's.
  4. The chain after hand-over: the case does not learn that the work was done or invoiced.
- **Market.** None. The team sells the owner's work, not agent work.
- **Default.** Proof of acceptance is a signed quote, a purchase order or a written message from the customer; the owner's word alone is recorded as "said by the owner" and counts. The reply target shown is one working day. The quote is prepared by the team from the case and is the owner's to send.

### Purchasing & logistics (`purchasing_team`)

- **Outcome.** "The right part arrives when promised, at a delivered cost I knew before ordering, and the supplier is paid only for what was ordered and received."
- **For.** The team that asked for the part, and the owner.
- **Delivered when.** Every closed request holds the selected quote with its evidence, the named approval, a numbered order, receipts equal to the order, a supplier invoice matched to both, and a payment reference.
- **Measured by.** Orders received in full by the date promised at ordering; price paid against price quoted; invoices matched at first reading; days from request to receipt; margin against target.
- **Today.** Every step is a record with its rule (`src/main/db/repos/purchasing.js`): a quote can be selected only with technical confirmation, compatibility and transport evidence and an unexpired validity (`:646`); approval follows a threshold and named approvers (`:684-699`); an order is numbered and blocked by logistics warnings or a missing approval (`:832`); partial receipts are kept and an over-receipt refused (`:923-937`); a supplier invoice is disputed unless its total equals the order's and the order is fully received (`:999-1007`); a payment needs a bank reference and the invoice's amount (`:1099`). Supplier quotes and confirmations are typed in. Paying happens outside the app. Amounts are in euros only. The team has no goal, so its brief says nothing tells whether it delivers.
- **Outside.** Procure-to-pay ends in a three-way match of order, goods received and invoice ([CIPS](https://www.cips.org/intelligence-hub/procurement-technology/procure-to-pay-process)); its measures are price paid against quoted, disputed invoices, supplier lead time and on-time-in-full ([CIPS](https://www.cips.org/intelligence-hub/procurement/kpis)), a measure with no standard definition ([McKinsey](https://www.mckinsey.com/capabilities/operations/our-insights/defining-on-time-in-full-in-the-consumer-sector)). Matching tolerates small differences by policy ([Microsoft Dynamics 365](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/three-way-matching-policies), vendor). Between French businesses the payment term is 30 days unless agreed, and at most 60 days from the invoice or 45 days end of month ([DGCCRF](https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/delais-de-paiement-les-regles-connaitre), summary: the page refused a second reading on 2026-12-05). Goods entering the overseas departments bear dock dues ([customs](https://www.douane.gouv.fr/fiche/fiscalite-douaniere-dans-les-departements-doutre-mer)).
- **Missing.**
  1. The outcome computed from the records the team already keeps.
  2. Supplier quotes and order confirmations read from mail and files into proposals, with their source.
  3. A tolerance on the match: today one cent of rounding is a dispute.
  4. The legal payment term checked against each supplier invoice's due date.
  5. Currencies other than the euro.
- **Market.** None.
- **Default.** "On time" is the day promised to the asking team when the order was issued: the day agreed if one was typed, else the arrival day known at issue, else the issue day plus the selected quote's lead time; it does not move afterwards. A receipt is dated by its delivery note, not by when it was typed. A difference of at most one euro between invoice and order passes with a note; anything larger is an exception for the owner. Every message to a supplier waits for approval.

### Grants and incentives (`government_grants`)

- **Outcome.** "Every installation that qualifies gets a complete application filed in time, and the premium arrives and is matched to my bank."
- **For.** The installer who files, and each beneficiary.
- **Delivered when.** The dossier is settled with a submission receipt, a decision notice and a bank document, the amount received at least equal to the amount awarded, and the incentive agreed before the customer signed the quote.
- **Measured by.** Share of installations filed inside the legal window; corrections asked per dossier; days from invoice to filing and from filing to payment; estimated against awarded against received.
- **Today.** Installations are imported and become dossiers (`src/main/db/repos/companyGrants.js:82, 157, 175`). A dossier moves through seven stages, each asking its evidence: an official rule source, a document and chronology checklist, a receipt for submission, a notice for award, a bank document for settlement (`src/services/company/grantsDomain.js:126-215`). Review is blocked when eligibility has not been read by a person or when the quote predates the recorded offer (`grantPreparation.js:12-13`). Payments are matched on an exact reference. Reminders are raised seven days before a due date; nothing is submitted or emailed by the team. Three schemes are listed, each marked "à vérifier" (`grantsDomain.js:26-45`). The premium is typed, not computed. Portal submission is not validated end to end.
- **Outside.** Under the energy-savings certificate scheme the incentive must be agreed at the latest when the operation is committed, which is the signature of the quote ([energy code](https://www.legifrance.gouv.fr/codes/article_lc/LEGITEXT000023983208/LEGIARTI000046816614), [order of 4 September 2014](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000029460644)); the file is lodged within 12 months of completion (same order). Standard operation sheets set the technical conditions and are revised ([ministry](https://www.ecologie.gouv.fr/politiques-publiques/operations-standardisees-deconomies-denergie)). Firms that handle the file for the installer state payment "sous 15 jours ou 48h" (Effy: vendor).
- **Missing.**
  1. Whether an installation qualifies and what it is worth: the team reads neither the sheet's conditions nor the amount.
  2. The dates that void a file: agreement before signature is checked, the 12-month window and the installer's qualification validity are not.
  3. The outcome computed from the dossiers.
  4. Territory and counterpart asked at creation.
  5. Portal submission, which stays the owner's.
- **Market.** None. Beneficiary records never leave the device.
- **Default.** The team states what the official sheet requires, with its source and the date it was read, and what the dossier holds against each requirement; a person decides eligibility. Amounts are entered from the counterpart's offer, never computed from the model. The owner submits.

### Public tenders (`public_markets`)

- **Outcome.** "We answer the tenders we can win with a complete, compliant file deposited before the deadline, and we know the result."
- **For.** An owner who sells to public buyers.
- **Delivered when.** The response is deposited with the buyer platform's receipt dated before the deadline and the files listed in the approved manifest, and later holds the buyer's decision.
- **Measured by.** Deposits against notices kept; hours between deposit and deadline; awards against deposits; days from publication to the notice being kept.
- **Today.** A search of the official bulletin runs on the owner's approval each time and returns calls for tender only (`src/main/connectors/boamp.js:18`). Starting a response creates a drafting task; preparation is blocked by a passed deadline, an unknown platform, missing pieces or an unread draft (`src/services/company/tendersDomain.js:115-129`). The owner approves a manifest of files, deposits on the buyer's platform and records the receipt (`:166-198`); agents cannot take those steps (`operationalActions.js:48-61`). One reminder is raised seven days before the deadline. The team drafts from company records only and marks gaps "[to confirm]". No deposit interface exists on the French platforms ([Public markets](PUBLIC_MARKETS.md)).
- **Outside.** Below 60,000 EUR for supplies and services and 100,000 EUR for works a contract needs no advertising; above, thresholds decide where it is published ([service-public, 2026](https://entreprendre.service-public.gouv.fr/actualites/A18673), [publication rules](https://entreprendre.service-public.gouv.fr/vosdroits/F23371)). The bulletin's notices are published twice a day, every day, on an open interface ([data.gouv.fr](https://www.data.gouv.fr/datasets/api-boamp)). A candidate applies with the DUME or forms DC1 and DC2 ([service-public](https://entreprendre.service-public.gouv.fr/vosdroits/F32144)); an offer missing a requested document is irregular ([service-public](https://entreprendre.service-public.gouv.fr/vosdroits/F32154)); from 60,000 EUR offers are deposited electronically, and only the last one received is opened ([service-public](https://entreprendre.service-public.gouv.fr/vosdroits/F32106)), and a late one is eliminated ([public procurement code](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000037730537)). Tender products state scored feeds, go or no-go help and generated technical statements; none says it deposits (Tengo, Tenderbolt: vendor).
- **Missing.**
  1. A watch: notices are found only when the owner searches.
  2. The buyer's file read: award criteria, their weights and the pieces asked, as a checklist the draft answers point by point.
  3. The candidature forms prefilled from company records.
  4. The outcome computed from the responses; until then, [Workflow acceptance](WORKFLOW_ACCEPTANCE.md#public-tenders-notice-to-deposit-receipt) reads it from the dossiers.
  5. Sources beyond the bulletin: buyer profiles below the publication threshold, European notices.
- **Market.** None. A watch costs nothing to run on the device.
- **Default.** The watch is an instruction the owner keeps: saved searches run when the app is open, at most twice a day, each run shown in the brief as a network call. The team states the fit and what the company cannot yet prove; bidding or not is the owner's decision. Deposit stays the owner's act, and it is judged on the date and time printed on the platform's receipt.

### Back-office jobs (`invoice`, `collections`, `payments`, `leads`, `report`)

Five cards formed from `business_ops_team` (`workspacePresets.js:136-240`). Invoices, collections and payments are staffed as finance and show the Billing view; leads is staffed as revenue and shows Customers & sales; the weekly report is staffed as finance because its description mentions invoices. Each card seeds four goals, and each goal becomes one task and one text.

Defaults for the five:

- Invoices, collections and payments are one chain on the same records ([Company finance](COMPANY_FINANCE.md)): an invoice, its due date, its reminders, its payment. The three cards stay as ways in.
- Leads uses the sales records and the sales brief. It is the first half of the sales team's job, not a second pipeline.
- The cards name DocuSign, which has no connector; a card lists only tools the team can use.

#### Create and send invoices (`invoice`)

- **Outcome.** "Finished work is invoiced correctly within days, and nothing I am owed is left unbilled."
- **For.** The owner or whoever bills.
- **Delivered when.** Every piece of work accepted in the period is on an invoice that passes the checks, with its number, its legal mentions and its due date, marked sent with the date.
- **Measured by.** Days from acceptance to invoice; accepted work not yet invoiced, in amount; invoices sent back for a missing detail.
- **Today.** Invoice checks and the printed invoice exist (`src/services/company/billingDomain.js:113-202`, `billingDocuments.js:9-38`); in a maintenance team an invoice follows accepted work. In this team "approved work" has no record to come from, so the four goals produce text. The printed invoice does not carry the late-penalty and recovery-fee mentions, and no structured electronic invoice is written.
- **Outside.** French invoices carry mandatory mentions, four more since 1 September 2026: the customer's SIREN, the delivery address, whether goods or services are sold, and the option for VAT on debits ([service-public](https://entreprendre.service-public.gouv.fr/vosdroits/F31808)). Since the same date every company must be able to receive electronic invoices; small ones must issue them from 1 September 2027 ([service-public](https://entreprendre.service-public.gouv.fr/actualites/A15683)). Invoicing products state automatic reminders and bank matching (QuickBooks: vendor).
- **Missing.**
  1. Something to invoice from: accepted work as a record, from the sales case or a work order.
  2. The mentions the law asks for, checked by code before an invoice can be marked ready.
  3. The electronic format, through the owner's approved platform.
  4. "Sent" as a recorded fact.
- **Market.** None.
- **Default.** The team prepares invoices the owner issues; until the electronic format exists the invoice is a draft for the owner's invoicing tool or platform, and the card says so.

#### Chase unpaid invoices (`collections`)

- **Outcome.** "Every overdue invoice has had its reminder, and I know which ones need me."
- **For.** The owner.
- **Delivered when.** Every invoice past its due date has a dated reminder marked sent or a recorded reason for none (dispute, agreed delay), and every dispute has a named decider.
- **Measured by.** Amount overdue by age; days sales outstanding; reminders prepared against sent; disputes open.
- **Today.** Reminders are drafted and never sent by the team ([Back office](BONZAI_BACK_OFFICE.md)). Overdue invoices are found only where invoices are records; a team formed from this card starts with none.
- **Outside.** Late payment between businesses carries penalties and a fixed 40 EUR recovery fee ([service-public](https://entreprendre.service-public.gouv.fr/vosdroits/F23211)). Days sales outstanding is the usual measure ([AFP](https://www.financialprofessionals.org/training-resources/resources/articles/Details/days-sales-outstanding-dso)). Collection products state reminder sequences sent automatically (Chaser: vendor).
- **Missing.**
  1. Invoices and their due dates on record, from the accounting connector or an import.
  2. A recorded "sent" and the customer's answer.
  3. The measure.
- **Market.** None.
- **Default.** The first reminder goes at 7 days overdue and the second at 21, both prepared for approval; a reminder never threatens and names the penalty only from the second. A disputed invoice stops the sequence.

#### Reconcile payments (`payments`)

- **Outcome.** "Every payment received is matched to its invoice, and what does not match is in front of me with what is known about it."
- **For.** The owner or the bookkeeper.
- **Delivered when.** For the period, every payment line is matched to an invoice by code or listed as an exception with its amount, date and the candidates considered.
- **Measured by.** Share matched without a person; exceptions open and their age; amount unmatched.
- **Today.** Payout matching proposes matches on exact amount, currency and a five-day window ([Company finance](COMPANY_FINANCE.md)); it is the one step done by code. The four goals name Stripe and QuickBooks and produce text when neither is connected.
- **Outside.** A median monthly close takes 6.4 days, the best quarter 4.8 or fewer ([APQC, 2018](https://www.cfo.com/news/metric-of-the-month-cycle-time-for-monthly-close/659297/)).
- **Missing.**
  1. Bank lines for a bank with no connector: statements imported as files.
  2. Partial payments, fees and refunds as cases of the match, not only exact amounts.
  3. The exception list as records the brief counts.
- **Market.** None.
- **Default.** A match made by code is accepted; a match on amount alone with several candidates is proposed, never made.

#### Follow up with leads (`leads`)

- **Outcome.** "Every enquiry gets an answer within a working day and a next step with a date, so none goes quiet by neglect."
- **For.** The owner or whoever sells.
- **Delivered when.** Every open case has a next follow-up date that is not past, and every case with no answer in 14 days has a prepared follow-up or a recorded reason to stop.
- **Measured by.** Time to first reply; cases with a past follow-up date; cases closed for lack of answer against cases answered.
- **Today.** The team shows Customers & sales, but its goals ("build today's queue", "draft next-touch emails") run as text beside the records, not on them.
- **Outside.** As for sales.
- **Missing.** The goals rewritten onto the sales records and the standing rules that already exist; a way in from the mailbox.
- **Market.** None.
- **Default.** This card creates a sales team with the follow-up rules proposed at creation.

#### Prepare weekly business report (`report`)

- **Outcome.** "On Monday I read one page that tells me what was sold, billed, paid and stuck last week, and every figure opens what it counts."
- **For.** The owner.
- **Delivered when.** A report exists for the week whose every figure is computed from records of this device's teams or from a connected tool's read, each with its source and time, and whose text states no figure the records do not hold.
- **Measured by.** Reports produced on the day; figures without a source (target: none).
- **Today.** One text per goal, written once, from whatever the connected tools returned or from nothing. The daily brief already computes each team's figures and checks a written summary against them ([Team brief](TEAM_BRIEF.md)).
- **Outside.** No single standard.
- **Missing.** The report as the week's view of the briefs of every team on the device, computed, with a written summary checked the way the brief's is.
- **Market.** None.
- **Default.** The weekly report is not a team: it is a page over the briefs of the owner's teams. The card stays and opens that page once it exists; until then it is marked as producing a draft from connected tools only.

### Solo Law Firm (`solo_law`)

No creation screen offers it. Kept here because its records would be the most sensitive of all.

- **Outcome.** "My hours go to client work because intake, conflict checks, engagement letters, deadlines and client-money records are prepared, and nothing is missed."
- **For.** A lawyer practising alone, and their clients.
- **Delivered when.** Every new matter holds a conflict search with the lawyer's sign-off, a signed engagement letter, deadlines with their source, and a client-money ledger reconciled each month. None of these records exists, so the test cannot be run.
- **Today.** The practice tools the template names have no connector and are removed when a team is formed. The only conflict check in the code is a demonstration stub that always answers "no conflicts found" (`src/services/company/skillsRegistry.js:155`). The mission promises "100% … autonomously" while the acceptance document expects a lawyer's review. The wording is American (IOLTA, state bars).
- **Outside.** Conduct rules ask for reasonable procedures to detect conflicts and for supervision of non-lawyer help ([Minnesota rules 1.7 and 5.3](https://www.revisor.mn.gov/court_rules/rule/prcond-1.7/)); client-money accounts are reconciled monthly three ways ([State Bar of California](https://www.calbar.ca.gov/legal-professionals/maintaining-compliance/client-trust-account-protection-program-ctapp/client-trust-accounting-resources-and-training)). Administrative errors, missed calendaring among them, were close to a quarter of claims from 2020 to 2023 ([ALPS](https://www.alpsinsurance.com/blog/safeguarding-your-practice-what-current-malpractice-trends-are-telling-us-about-managing-risk), insurer). In France the profession is bound by secrecy and by a written fee agreement ([law of 31 December 1971](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000508793)).
- **Needs first.** A decision on jurisdiction; matters and parties as records that stay on the device; a conflict search that can find a conflict; deadlines with a source. Client money stays out of scope.
- **Default.** It stays out of creation, and the stub that always clears a conflict is removed from anything a person could reach.

## French paperwork

Six teams adapted from Paperasse (`src/services/company/paperasseTeams.js`) and the bookkeeping firm template. All six prepare a file for a professional who signs: an accountant, an auditor, a tax adviser, a notary. None certifies, files or signs. [Company finance](COMPANY_FINANCE.md) states the limits of the money records.

How the six run today:

- **Creation.** Six required free-text answers: name, identity and legal form, tax and VAT regime, period, available documents, reviewer (`paperasseTeams.js:38-45`). The answers survive only as one sentence of the mission. The same six are asked of a household, a building and an estate.
- **Work.** Each starter goal becomes one task with the same title, routed by keyword (`charter.js:928-943`). A task is one model call of at most 4,096 tokens, saved to Results as a local draft.
- **Evidence.** `finance.listEvidence` returns only results whose source begins `qonto.`, `stripe.` or `finance.` (`src/services/company/finance/evidence.js:3`). Qonto receipts are metadata; the files are not downloaded. Payout matching (exact amount, currency, ±5 days) is the only step done by code. Files and emails can be brought in by every role, but the operating guide does not name those tools.
- **Completion.** A goal closes when its tasks finish. Nothing records that the reviewer accepted anything; the reviewer's name is used once, in the mission sentence.
- **Rules.** No rate, deadline or legal reference is built in: the guide tells the team to mark them unverified unless the owner supplies official evidence.

Missing in all six:

1. **No records, only text.** No entry, ledger, lot, allocation key, party, asset or deadline exists as a record, and no arithmetic is done by code. "Balanced entries", "correct allocations" and "deterministic arithmetic", all promised by the templates, are whatever the model wrote.
2. **No reviewer acceptance.** The outcome of every one of these teams is "my professional took the file"; nothing records that they did, or what they sent back.
3. **Documents cannot be read as evidence** unless they came from Qonto or Stripe.
4. **Routing sends work to roles the team does not have.** In French, a task that begins "Préparer" goes to `DocumentController`, a maintenance role (`charter.js:593-594`); in English "audit" goes to `GeneralCounsel` and "Produce" to `CPO`. An unstaffed role's task falls to an ancestor's agent without the finance evidence skill (read from the code, not run).
5. **No dated rules.** The team cannot say which VAT regime, which filing date or which document list applies, so most findings end as "unverified".

**Defaults for all six.**

- The work is rebuilt on records before it gets a brief: entries, lines, lots, parties and documents are rows with a source document each, and every sum is computed by code.
- Each team keeps a reviewer's acceptance: the date, what was accepted, what came back. The outcome is measured from it.
- A small table of official rules is built in, each with its source and the date it was read. A rule older than its review date is shown as "to re-verify"; anything outside the table stays "unverified". The team never states a rate from the model's memory.
- A bank without a connector is in scope: statements are imported as files.
- These teams serve the owner's own affairs. Keeping accounts for third parties belongs to the regulated expert-comptable profession ([ordonnance 45-2138, art. 2](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000032364676)), and paid personalised legal advice is restricted, so nothing here is offered on the market.

### French accounting & close (`paperasse_accounting`)

- **Outcome.** "My month is closed: every bank and Stripe line is explained or listed as open, and my accountant takes the pack without asking for anything I already have."
- **For.** The owner of a small French company with an outside accountant.
- **Delivered when.** For the period, the records hold a reconciliation covering every bank line and payout, proposed entries that each balance and cite a receipt or are listed as unsupported, and the reviewer's dated acceptance.
- **Measured by.** Days from period end to acceptance; share of lines left unsupported; corrections returned per pack.
- **Today.** As above. Categorisation to the chart of accounts, entries and VAT workpapers are model text; nothing checks that debit equals credit. A sales-entries export in FEC structure exists under Billing (`CompanyAccountingExport.vue`), which this team does not show.
- **Outside.** The FEC is handed over at the first visit of a tax audit, under a fine of 5,000 EUR or 10% of reassessed duties ([BOFiP](https://bofip.impots.gouv.fr/doctrine/BOI-CF-IOR-60-40-10)). The chart of accounts changed for years opened from 1 January 2025 (ANC 2022-06). The simplified VAT regime ends on 1 January 2027: everyone files the CA3, quarterly up to 1,000,000 EUR of turnover ([impots.gouv.fr](https://www.impots.gouv.fr/actualite/le-regime-simplifie-dimposition-la-tva-est-supprime-compter-du-1er-janvier-2027)). Every company must be able to receive e-invoices since 1 September 2026; small ones must issue them from 1 September 2027 ([service-public](https://entreprendre.service-public.gouv.fr/actualites/A15683)). A median monthly close takes 6.4 days and the best quarter 4.8 or fewer ([APQC, 2018](https://www.cfo.com/news/metric-of-the-month-cycle-time-for-monthly-close/659297/)). Pennylane states automatic return population, hundreds of coherence checks and EDI filing (vendor).
- **Missing.**
  1. Entries as records that balance by code.
  2. Receipts read: attachments downloaded and matched to lines.
  3. The reviewer's acceptance.
  4. A pack the accountant imports, not only reads.
  5. The e-invoicing obligation is not mentioned anywhere in the repository.
- **Market.** None (see above).
- **Default.** The pack is both a reading document and proposed entries in the formats the app already writes ([accounting export](CMMS_ACCOUNTING_EXPORT.md)).

### French audit preparation (`paperasse_audit`)

- **Outcome.** "When the auditor arrives, every figure in my statements is tied to a document, and I know which checks failed and which were not done."
- **For.** The manager or finance lead of a French company facing an audit or an outside review.
- **Delivered when.** The records hold an index in which every balance-sheet and profit-and-loss line of the period carries its source documents and one status among tested, failed, not tested.
- **Measured by.** Share of lines tested with evidence; auditor requests the pack had not answered; exceptions reopened after review.
- **Today.** As above. The workflow starts with "inspect FEC structure" and no FEC reader exists. The three statuses are prose. Independence between roles is prompt text: every role runs the same model.
- **Outside.** A statutory audit is mandatory above two of three thresholds: 5 M EUR balance sheet, 10 M EUR turnover, 50 employees ([décret 2024-152](https://entreprendre.service-public.gouv.fr/actualites/A17100)). The examen de conformité fiscale checks ten published points, the first two being FEC conformity and FEC quality ([impots.gouv.fr](https://www.impots.gouv.fr/professionnel/lexamen-de-conformite-fiscale-une-securite-juridique-renforcee-pour-les-entreprises)). The tax administration publishes a tool that tests FEC structure ([DGFiP](https://www.economie.gouv.fr/dgfip/outil-test-des-fichiers-des-ecritures-comptables-fec)). No product that leads in audit preparation was found.
- **Missing.**
  1. A FEC reader with structure checks by code.
  2. The index as records with the three statuses.
  3. Materiality and scope: agreed "with the reviewer", with nowhere to record them.
  4. Starter tasks that bypass the finance roles the team staffs.
- **Market.** None.
- **Default.** The team prepares for the review the owner names; the ten ECF points are its built-in checklist, being the only published list. Materiality is a field the owner fills from the reviewer's word. No opinion is ever issued.

### French tax review (`paperasse_tax_review`)

- **Outcome.** "Before my accountant files, I know which expenses, VAT lines and adjustments would not survive a question, and which document is missing for each."
- **For.** The owner or finance lead of a French company with an outside accountant.
- **Delivered when.** The records hold a register in which each finding has its source lines, the facts, a proposed correction and a dated legal basis or an explicit "unverified", with the accountant's answer to each question.
- **Measured by.** Findings the accountant accepted over findings raised; unsupported amount per period; questions still open at the filing date.
- **Today.** As above. Six of the nine workflow steps examine ledger content the team can only meet as an uploaded document. The skill pack has no search, so legal bases default to "unverified". No English starter title carries a recognised keyword, so all three tasks go to the CEO.
- **Outside.** The ten ECF points are what a French professional checks; validated points carry no penalty or late interest (same source as above). VAT regime change and FEC fine as in accounting.
- **Missing.**
  1. Ledger access (the FEC reader again).
  2. The register as records; a year of exceptions does not fit one text.
  3. Dated rules.
  4. The accountant's answers.
- **Market.** None.
- **Default.** Scope is the results return and the VAT returns. The ECF list is the checklist.

### Founder tax preparation (`paperasse_personal_tax`)

- **Outcome.** "I know what I must declare and under which category, with each statement at hand, and what remains to ask my adviser."
- **For.** The manager-shareholder of a French company, tax-resident in France.
- **Delivered when.** For the tax year, the records hold an income register in which each line has a category, an amount and its source document; a list of missing documents; and comparisons in which every rate cites a dated official source or is marked unverified.
- **Measured by.** Share of income lines with a document; adviser questions the pack had answered; difference between the pack's totals and the filed return.
- **Today.** As above. The template demands "deterministic arithmetic" and no calculator exists. Creation asks for a VAT regime and an accounting period, not the household or the residence. The evidence tools point at company bank records, which the template forbids mixing with household income. The repository contradicts itself on whether the team compares scenarios or only prepares inputs.
- **Outside.** The 2026 campaign opened on 9 April with online deadlines of 21 May, 28 May and 4 June by département ([service-public](https://www.service-public.gouv.fr/particuliers/actualites/A15597)). Flat tax on investment income: 12.8% income tax plus social levies of 18.6% from 1 January 2026; choosing the scale applies to all investment income of the year, and the 40% dividend allowance exists only under the scale ([service-public](https://www.service-public.gouv.fr/particuliers/vosdroits/F34913/1_7)). No leading product was found.
- **Missing.**
  1. A calculator, by the template's own rule.
  2. Dated rates: they changed on 1 January 2026.
  3. Creation questions for a household.
  4. The filing dates.
- **Market.** None.
- **Default.** The team computes comparisons by code from dated rates, shows them side by side with their assumptions, and recommends none. A founder's household is its own team; its documents never sit in the company's.

### Copropriété operations (`paperasse_property`)

- **Outcome.** "The general meeting is held on time with a complete notice pack, each owner's charges follow the voted keys, and no works are ordered without a recorded vote."
- **For.** The volunteer syndic or the council of a small co-owned building.
- **Delivered when.** For the year, the records hold charges per lot computed from the supplied keys and reconciled to supplier invoices, a notice pack dated at least 21 days before the meeting with its required attachments, and a works register that cites a vote for each order.
- **Measured by.** Meeting held within six months of year end; days between pack and meeting; unpaid-charge balance; charge corrections after the owners' review.
- **Today.** As above. No lot, key or owner balance exists as a record. Follow-ups are drafts: sending is unsupported (`dispatcher.js:636-645`). Creation asks for a SIREN and a VAT regime, not lots or keys. The building's bank is reachable only through Qonto or Stripe.
- **Outside.** Loi 65-557: budget voted within six months of year end, provisions due the first day of each quarter, a works fund of at least 5% of the budget, a separate bank account ([Légifrance](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000880200)). Accounts follow the décret of 14 March 2005 with a prescribed nomenclature and annexes ([Légifrance](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000258165)). The meeting is yearly, with at least 21 days' notice and listed attachments ([service-public](https://www.service-public.gouv.fr/particuliers/vosdroits/F2615)); minutes are notified within a month ([service-public](https://www.service-public.gouv.fr/particuliers/vosdroits/F35288)). A professional syndic needs a card, a guarantee and insurance ([DGCCRF](https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/le-syndic-de-copropriete-son-role-et-ses-obligations)).
- **Missing.**
  1. Lots, keys and owner balances as records, with the allocation done by code.
  2. The prescribed accounts and annexes.
  3. The legal dates tracked: meeting, notice, minutes.
  4. Creation questions for a building.
  5. Follow-ups that can be sent on the owner's approval.
- **Market.** None.
- **Default.** One building per team. The user is a volunteer syndic or a council; a professional syndic is out of scope. The regulatory annexes are deliverables.

### Property & succession dossier (`paperasse_notarial`)

- **Outcome.** "My notary receives one complete file, with parties, assets, titles, diagnostics and the list of what is still missing, and does not have to ask me twice."
- **For.** A private person preparing a sale, a succession, a gift or a family-company matter for a French notary.
- **Delivered when.** For the matter type, the records hold an inventory in which each required document is present with its source or listed as missing, and whatever the notary asked for after the handoff is recorded.
- **Measured by.** Documents the notary requested after the handoff; days from opening to handoff; for a succession, days left before the six-month date.
- **Today.** As above. No checklist per matter type exists. Personal and property documents arrive through an intake built for business sources, and a file it does not recognise becomes a generic backlog task. Creation asks for a VAT regime and offers Qonto and Stripe.
- **Outside.** A notary is mandatory when the estate includes real property or reaches 5,965 EUR ([service-public](https://www.service-public.gouv.fr/particuliers/vosdroits/F1295)); the succession declaration is due within six months of a death in France ([impots.gouv.fr](https://www.impots.gouv.fr/particulier/questions/dois-je-faire-une-declaration-de-succession-en-cas-de-deces-dun-proche)). A sale needs the technical diagnostics file ([service-public](https://www.service-public.gouv.fr/particuliers/vosdroits/F10798)); for a co-owned lot the building documents are due at the preliminary contract and the 10-day withdrawal period starts only once they are delivered ([service-public](https://www.service-public.gouv.fr/particuliers/vosdroits/F2604)).
- **Missing.**
  1. A dated checklist per matter type, from the official lists.
  2. Parties, assets and documents as records.
  3. Creation questions for the matter: its type, the parties, the property, the date of death.
  4. The six-month date tracked.
  5. The notary's requests after the handoff.
- **Market.** None.
- **Default.** One team with the matter type chosen first; each type has its own checklist. Valuation stays a list of questions for the notary.

### Bookkeeping Firm (`bookkeeping_firm`)

- **Outcome.** "Each client's books for last month are closed, reviewed by my licensed reviewer and delivered by the 10th, with nothing filed late."
- **For.** The owner of a small bookkeeping practice with one licensed reviewer.
- **Delivered when.** Per client and month, a close record shows the reconciliation done, the exceptions listed, and the reviewer's approval dated on or before the 10th.
- **Measured by.** Share of client closes approved by the 10th; days to close; late filings; gross margin against the target.
- **Today.** The template cannot be chosen at creation. It has no client, period or close record and no transaction intake; its QuickBooks skill creates and sends invoices but reads no transactions; the action its review rule guards, `publishContent`, has no handler (`dispatcher.js:636-645`). It names a "CPA", US dollars and QuickBooks, and no jurisdiction.
- **Outside.** Pilot delivers categorisation, reconciliation, a monthly close and statements with a named bookkeeper (vendor). "By the 10th" sits at the slowest quarter of the close benchmark above. In France this work is the regulated profession's.
- **Missing.** Everything the six teams above lack, per client, plus the client list itself.
- **Market.** None.
- **Default.** It stays out of the creation list. It is rebuilt on the accounting team's records once those exist, for a practice that holds the licence its country requires.

## Short-stay rentals

Four presets (`src/services/company/workspacePresets.js:52-135`): turnover, guest messaging, maintenance exceptions, owner reports. None has a template of its own; the wizard forms them from `business_ops_team`, and all four open the same workspace, "Stay operations" (`workspaceBlueprints.js:40-44`).

How they run today:

- **Creation** asks for a business name, an activity, how the work is done today and the tools in use. No property, reservation, check-in time, cleaner, vendor or property owner is asked. After creation the four differ only by name, starter goals and tools.
- **The named platforms are names only.** Airbnb, Booking.com, Guesty and Hospitable appear on the cards; the connector catalog has none of them (`src/config/companyConnectors.js`), and they are filtered out when the team is formed.
- **No record exists** for a reservation, a property, a guest, a turnover, an issue or a statement. A "readiness board", an "exception", a "guest reply" and an "owner report" are each a task plus one text saved to Results.
- **What comes in** is a pasted sentence, a dropped file, or mail from a connected mailbox. Intake files only what maintenance, sales and purchasing know; a reservation or a guest message is kept as a source file and becomes at best a generic task.
- **What goes out**: nothing into a platform thread. A cleaner, vendor or property owner can get a Slack message, an email, an SMS or a calendar invite, each on the owner's approval.
- **Work runs once.** "Daily" and "weekly" starter goals create no schedule; a goal closes when its task does; fifteen of the sixteen starter tasks go to the coordinator, and several miss their queue because the queue patterns match "turnover" and "checkout" but not "turnovers" or "check-out" (`src/shared/companyWorkRouting.js:2, 30-44`).

The bar the platforms set:

- **Airbnb Superhost**: 90% of new messages answered within 24 hours, cancellations under 1%, rating 4.8 or more ([criteria](https://www.airbnb.com/help/article/829)). Its ground rules ask for a reply within an hour near check-in and 12 hours during a stay, a clean home between every stay and reliable access ([ground rules](https://www.airbnb.com/help/article/2895)). A host who cancels inside 48 hours pays 50% of the unstayed nights ([cancellation policy](https://www.airbnb.com/help/article/990)).
- **Access.** Airbnb's API is for approved software partners ([API terms](https://www.airbnb.com/terms/api)); Booking.com accepts no direct connection from a property ([connectivity](https://connect.booking.com)). Open to an operator: the iCal link of each listing, refreshed about every three hours, with booked and blocked nights only ([calendar sync](https://www.airbnb.com/help/article/99)); their own Hospitable token or Guesty application; the platforms' notification emails; CSV exports.

**Defaults for all four.**

- They are one team with four jobs, which is what the shared workspace already says. The four cards stay as ways in.
- Bookings come in first from iCal links, platform emails read through the existing mail intake, and CSV exports; then from the operator's own Hospitable or Guesty account. No direct platform connection is promised.
- Properties, stays, issues and statements become records before the team gets more screens.
- Anything sent to a guest, a cleaner, a vendor or a property owner waits for approval. Routine messages to a cleaner or vendor on file can be released by a standing instruction; a message to a guest never is.

### Coordinate stay turnover (`stay_turnover`)

- **Outcome.** "Every home is clean, checked and ready before the next guest arrives, and I hear about a risk while there is still time to fix it."
- **For.** The host or operator who runs changeovers.
- **Delivered when.** Every arrival in the next seven days has one turnover tied to the departure before it, a named cleaner and a slot between check-out and check-in; every past arrival has a "ready" confirmation with evidence dated before its check-in time.
- **Measured by.** Share of arrivals confirmed ready before check-in; risks flagged ahead against found late; hours from check-out to ready; cleanliness complaints per stay.
- **Today.** Four one-off drafts by the coordinator's agent. With no reservation on record the first task has only the mission to work from. Google Calendar can create and move events but has no action that lists them, so a booking calendar cannot be read even when connected.
- **Outside.** Turnover tools pull reservations, book one cleaning per turnover, give the cleaner a checklist with required photos and report problems back (Turno, Breezeway: vendor).
- **Missing.**
  1. Stays and properties as records, and a way for bookings to come in.
  2. "Ready" as a recorded state with its evidence; the team's own guide says a scheduled cleaning is not proof.
  3. Cleaners on file, with their acknowledgement captured.
  4. A clock: the board rebuilt as bookings change, and an alert tied to each check-in time.
- **Market.** Buy: none. Sell: none.
- **Default.** A home is ready on the cleaner's confirmation with a photo, or on the owner's word. A turnover is at risk when it is unconfirmed three hours before check-in. Paying cleaners is out of scope.

### Run guest messaging (`stay_guest_messaging`)

- **Outcome.** "Every guest gets a correct answer fast, I only see the messages that need me, and nothing sensitive goes out without my say."
- **For.** The host or operations manager who answers guests.
- **Delivered when.** Every guest message on record has the time it arrived, a class (routine, needs the owner, urgent) and either a reply marked sent with its time and channel or an open escalation with a named decider; none is older than the target without one.
- **Measured by.** Share of first messages answered within 24 hours; median time to first reply; share within an hour during stays; drafts sent unchanged against edited.
- **Today.** No message arrives from a booking channel. A pasted or forwarded message becomes a generic task with no guest, stay or times. The reply is a draft; `replyToInbox` has no handler. No property facts (wifi, parking, access, house rules) are held, so a draft is generic or invented. Work runs on the team's cycle and only while the app is open.
- **Outside.** Hospitable: one inbox across platforms, messages triggered by event, common questions answered from prepared answers, AI drafts from property facts (vendor). The platforms grade the response time.
- **Missing.**
  1. A way in: platform notification emails read into message records.
  2. Message records with received and replied times, so the one number the platforms grade can be computed.
  3. Property facts as fields the drafts are built from and checked against.
  4. A recorded "sent": today the owner copies the draft by hand and nothing knows it went.
  5. Classes and escalations as states the brief can count.
- **Market.** None.
- **Default.** It is a drafting desk: the owner sends from the platform, or through their own Hospitable or Guesty account once connected, and marks the reply sent. The clock shown is the platform's (24 hours, one hour near check-in). Replies are in the guest's language. A draft never names a refund or a compensation.

### Control maintenance exceptions (`stay_maintenance`)

- **Outcome.** "Every problem in a home is written down once, someone owns it, the guest and the property owner know where it stands, and it is fixed before it costs a night, a refund or a bad review."
- **For.** The operator or property manager.
- **Delivered when.** Every reported issue has its property, reporter, time, severity, a named person or vendor and a next action with a date; it is closed with evidence or open and not past its date; an issue touching an arrival is tied to that stay and resolved or escalated before check-in.
- **Measured by.** Time to assign and to resolve by severity; issues past due; issues that overlapped an arrival; nights blocked; cost per property.
- **Today.** An issue is a task; the queue is a filter on titles containing damage, repair, maintenance or incident. No severity, vendor, cost or link to a stay. The maintenance template's work orders, sites and evidence are not available to this team. A repair can be handed to another local team and its reply awaited.
- **Outside.** Automated work orders, urgent escalation, required photos per task (Breezeway: vendor). The cost of failure is set by the platform: refunds taken from the payout, and cancellation fees.
- **Missing.**
  1. Issues as records with state, owner, dates and evidence.
  2. A way for a cleaner or a guest message to report one.
  3. The link to stays, without which "before the next check-in" cannot be computed.
  4. Vendors on file; cost captured, which the owner statement needs.
- **Market.** Buy: none. Sell: none.
- **Default.** The team reuses the maintenance records: a property is a site, an issue is a work order, its photo is its evidence. Urgent means a safety risk, no water, no heating or no access, or any issue with an arrival inside 24 hours.

### Prepare owner performance reports (`stay_owner_reporting`)

- **Outcome.** "On the agreed day each property owner gets a statement they can trust: what the home earned, what was taken out and why, what they are paid, and what they need to decide."
- **For.** A manager who accounts to property owners; the reader is the property owner.
- **Delivered when.** For each property and closed period there is one statement whose every line points to a saved source, whose totals equal the sum of its lines, with unmatched items listed as exceptions, marked reviewed by the manager and, if sent, with the time it went.
- **Measured by.** Statements issued on the agreed day; lines without a source; corrections after sending; days from period end to statement.
- **Today.** One text per goal, written once. No booking, payout, fee, expense or review exists as a record; any figure comes from a dropped file or from the model. "Owner" means the app's user in the charter and the property owner in the preset. No finance role is staffed.
- **Outside.** A statement holds the opening balance, revenue by channel, platform fees, taxes, the management fee with its rate and basis, operating costs with a receipt each, owner stays, the reserve, net income, the payout and its date; monthly on a fixed day ([Guesty guide](https://www.guesty.com/blog/owner-statement-guide/), vendor). The statement records the payout; it does not move money ([OwnerRez](https://www.ownerrez.com/support/articles/property-management-owner-payouts)).
- **Missing.**
  1. Source data as records: bookings, payouts, fees, expenses, from exports and the bank statement.
  2. The statement as a record with lines and totals computed by code.
  3. The property owner as a party: contact, fee rate, reserve, statement day.
  4. Every figure traced to its source, which the acceptance document already requires.
  5. A cadence and a delivery.
- **Market.** None.
- **Default.** "Owner" here is the property owner. The statement is monthly; the weekly output is an activity summary. The team prepares and the manager sends; it never moves money, and holding owners' funds is out of scope.

## Media productions

Seven Smart Workflow teams (`src/services/company/workflowTeams.js`). Acceptance procedures are in [Workflow acceptance](WORKFLOW_ACCEPTANCE.md), which also states that full-length productions and real output quality are not yet certified.

How they run today:

- **Managed productions** (podcast, music video, anime). The owner approves the run before it starts. Each stage is journaled under `media-production/<team>/<task>/<workflow>` with its status and times (`src/services/company/mediaProduction.js`). A finished stage is never rerun, a failed stage keeps the earlier ones, and the production resumes from the failure. Inputs cannot change on the same task. The result is saved as completed without the owner having listened or watched (`src/services/company/workflowExecution.js:112-115`).
- **Interactive screens** (meditation, captioning, finger frame, live). Each result the screen emits is saved as `ready_for_review`; the owner's "Approve result" completes the task (`src/main/db/repos/issues.js:615-651`).

Missing in all seven:

1. No loudness measurement or normalisation anywhere in `src`. Every audio result leaves at whatever level the model produced.
2. No local speech recognition ([call recordings](CMMS_CALL_RECORDINGS.md) says so). Nothing can caption speech, time lyrics or read a voice message.
3. Managed productions count as delivered without the owner's ear or eye.

**Default for all seven.** A media result is delivered when the owner has approved it after listening or watching. Managed productions wait at `ready_for_review` like the interactive ones.

### Podcast Studio (`podcast-studio`)

- **Outcome.** "I gave it my material and got an episode I can play from start to finish and hand to my podcast host, with its cover and notes."
- **For.** The listeners of the owner's show. The owner publishes it; the app has no publishing step, and `templates.js:793` puts publication behind a separate approval.
- **Delivered when.** The task holds one episode whose measured length is within 10% of the length asked, whose script ends on a complete sentence, with a cover and notes, every `speech-N` and `episode` stage completed, and the owner's approval.
- **Measured by.** Asked against measured length; stage failures and resumes; minutes of work per minute of audio. All from the stage journal.
- **Today.** The local model outlines one section per 90 seconds and writes each at 135 words a minute, rejected outside 0.65 to 1.4 times the budget. Kokoro reads it in chunks of at most 1,500 characters. ffmpeg joins them into a 24 kHz mono WAV; the stage called "Mastering" only joins (`src/main/mediaProduction.js:102`). Cover at 1024 px. Exports: WAV, PNG, script and notes as text. One narrator, English. The length is measured and stored but not compared with the request.
- **Outside.** Apple Podcasts asks for about −16 LKFS (±1 dB) with true peak at or under −1 dBFS, MP3 or AAC in the feed, and refuses single-channel WAV uploads ([audio requirements](https://podcasters.apple.com/support/893-audio-requirements)); cover art from 1400 to 3000 px square ([cover](https://podcasters.apple.com/support/5514-show-cover-template)); VTT or SRT transcripts ([transcripts](https://podcasters.apple.com/support/5316-transcripts-on-apple-podcasts)). NotebookLM's audio overviews have two hosts, over 80 languages and three lengths, with Google's own warning that they may contain inaccuracies ([help](https://support.google.com/notebooklm/answer/16212820)).
- **Missing.**
  1. A file a host accepts: loudness to target, MP3 or AAC, not single-channel WAV.
  2. Faithfulness to the material is checked only by a tester. Nothing compares the episode's statements with the source.
  3. A timed transcript and chapters. The script and each chunk's length are already known, so both can be computed without a model.
  4. Cover under 1400 px.
  5. The length asked is not enforced.
  6. One English narrator; no second voice.
- **Market.** Sell: "an episode from your notes" as a fixed-price package once the test above passes unattended. Buy: nothing the device cannot do.
- **Default.** "Sharing" means a file ready for the owner's host, not publishing from the app. Target −16 LUFS, −1 dBTP. Length within 10%.

### Music Video Studio (`music-video-forge`)

- **Outcome.** "My whole song has a film I would release with it."
- **For.** The audience of the owner's music.
- **Delivered when.** The film's length equals the soundtrack's within 0.25 s (assembly already refuses otherwise, `src/main/mediaProduction.js:118-127`), every `video-N` and `assembly` stage is completed, the picture is at least 1280×720, and the owner approved it.
- **Measured by.** Share of started productions that reach assembly; minutes of work per minute of song; resumes; shots redone.
- **Today.** The model plans the song and a visual concept. The soundtrack is the owner's file or ACE-Step at the length asked. Shots are fixed 10-second slots. Each gets a 1024×576 illustration, then H3 image-to-video at 512×288, 24 fps, 8 steps. Assembly trims each clip to its slot and muxes the soundtrack as AAC 192k: a 512×288 H.264 file. The only thing read from the song is its length; for a song the owner brings, the visuals come from the brief alone. The one complete H3 timing on file is 735 s for a single 5-second clip at 256×256, 4 steps, text only ([H3 notes](MINIMAX_H3.md)), which are not this workflow's settings.
- **Outside.** YouTube recommends H.264 High, AAC-LC at 48 kHz, and 8 Mbps for 1080p at 24 to 30 fps ([upload encoding](https://support.google.com/youtube/answer/1722171)). A hands-on comparison of six tools on one three-minute song judged character consistency, continuity, lip sync, per-scene correction and whole-song handling; the tools it favoured analyse the track before planning and let one scene be redone ([Film Threat](https://filmthreat.com/features/i-tested-6-ai-music-video-generators-on-the-same-3-minute-song/), a third-party review).
- **Missing.**
  1. No recorded whole-song run on any hardware. The owner approves a run without knowing how long it takes.
  2. 512×288 is a preview size. `/video/enhance` exists ([video enhancement](VIDEO_ENHANCEMENT.md)) and this workflow does not call it.
  3. One shot cannot be redone with a changed direction: inputs are frozen for the task.
  4. Cuts fall every 10 seconds whatever the music does.
  5. No shared character reference across shots; no lip sync.
- **Market.** Buy: rendering the shots from a provider with a larger machine, as one job, proposed when the time measured on this device puts the production past the owner's limit; the frames and motion prompts of the shots leave, the soundtrack stays here. Sell: the same service from a device that can render.
- **Default.** 512×288 is a draft; delivered means 720p or more through the existing enhancer. The estimated time, from seconds per shot measured on this device, is shown before the owner approves. Sung performance (lip sync) is out of scope and the screen says so. An owner who brings a song confirms they may use it.

### Anime Studio (`manga-to-anime`)

- **Outcome.** "My own panels move, in my order, and still look like my drawings."
- **For.** The readers of the owner's manga.
- **Delivered when.** N panels give N shots and one film of N times the chosen seconds (±0.25 s), each shot opens on its panel, and the owner accepted each shot.
- **Measured by.** Productions finished without a resume; minutes per panel; shots the owner rejects (not recorded today).
- **Today.** The model writes one motion direction per panel from the brief text, without seeing the panel (`src/services/company/mediaProduction.js:148`). The panel is H3's first frame at 512×512, 24 fps, 8 steps. Assembly letterboxes each clip to 512×512, keeps the sound H3 generated on its own, and joins them. A clip shorter than its slot fails assembly.
- **Outside.** AniSora, a video model trained for animation with its own benchmark ([arXiv 2412.10255](https://arxiv.org/abs/2412.10255)); ToonCrafter, interpolation between cartoon frames for large non-linear motion ([arXiv 2405.17933](https://arxiv.org/abs/2405.17933)). Studios hold drawings "on twos" or "on threes", 12 or 8 drawings a second ([Anime News Network lexicon](https://www.animenewsnetwork.com/encyclopedia/lexicon.php?id=61), summary). No standard for fidelity to source panels was found.
- **Missing.**
  1. Fidelity is the promise and nothing measures it: no comparison of a shot's frames with its panel, and H3 is not validated for image conditioning at these settings.
  2. Motion is directed blind. The local vision model (`/vision/analyze`) could describe the panel first.
  3. A 512×512 letterbox for artwork that is usually tall.
  4. Sound nobody asked for is in the final file.
  5. Each panel is an isolated clip: nothing carries from one to the next. Balloons and lettering are left to chance.
- **Market.** Buy: rendering, as for music video. Sell: none until fidelity is measured.
- **Default.** Silent unless sound is asked for. Balloons and lettering stay as drawn. A shot counts when it opens on its panel and the owner accepts it. The owner confirms the panels are theirs to use.

### Meditation Forge (`meditation-forge`)

- **Outcome.** "I asked for five calm minutes about what is on my mind and got a session I can close my eyes to, that lasts five minutes and ends properly."
- **For.** The person, for their own practice. Posting a clip is a second use, not the reason the team exists.
- **Delivered when.** The saved session has playable audio, was paced to the length asked (`durationPaced` true, measured length at or just above the request), and its script ends on a sentence. A failed audio step is never shown as a session.
- **Measured by.** Share of sessions that meet the test; script rewrites; sessions replayed (not recorded today).
- **Today.** The screen offers twelve fixed journeys and five lengths (30 s, 3, 5, 10, 15 min); the person cannot write their own intention or setting, which the team card promises. The chat path does take both. The local model writes the script at 75 words a minute (accepted from 0.7 to 1.25 times, one rewrite). Kokoro reads it as `af_nicole` at speed 0.85. The server spreads equal silences between segments to reach the length and never trims speech (`src/server/meditation_timing.py`). Artwork at 1280×720. The only export is a 1080×1920 video with burned-in captions and a watermark; the audio alone cannot be exported. The on-screen breath cue runs a fixed timer with "Hold" while the script prompt says "without demanding breath holds". The guard against medical claims is in the chat prompt and not in the screen's.
- **Outside.** Calm offers its content in eight languages; Headspace lets the listener choose the teacher and, on some sessions, the length; Insight Timer claims over fifty languages (all three: summary). No standard for pace exists; practitioner guides range from 80 to 140 words a minute, with pauses of 3 to 5 s early and 15 to 30 s mid-practice ([one such guide](https://scienceinsights.org/how-to-guide-meditation-voice-timing-and-space/), summary, not authoritative). Kokoro lists voices for nine languages and warns that support outside English may be thin ([voices](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)).
- **Missing.**
  1. The person's own intention and setting on the screen.
  2. An audio export, without watermark or captions.
  3. Silence shaped like a practice (short early, long in the middle) instead of equal filler.
  4. A choice of voice; a language other than English.
  5. No background sound.
  6. The breath cue contradicts the script; the medical guard is missing from one prompt; the catalog says "12 unique scenarios" and another screen "8 journeys".
- **Market.** None. A session for one's own practice is free, local work.
- **Default.** Personal practice is the outcome; the vertical video is an optional export. The session's language follows the app's where the speech model has a voice, English otherwise, with the limit stated. The guard against medical claims applies to every prompt.

### Realtime Video Captioning (`video-captioning`)

- **Outcome.** "I get a timed written account of what is on screen in my video, in a file other tools open."
- **For.** The video's owner (editing, search, alternative text) and, through a descriptions track, a viewer who cannot see the picture.
- **Delivered when.** The saved file parses, cue times increase, the last cue ends by the video's length, and no stretch longer than twice the capture interval is left undescribed.
- **Measured by.** Described seconds over video seconds; cues deleted or changed before export (not recorded today).
- **Today.** The video plays in real time; every 1 to 10 seconds (default 3) the current frame goes to a 0.8B vision model for one or two sentences. A caption sharing 70% of its words with the previous one is dropped. A cue can be deleted but not edited. Export is SRT only. Coverage depends on playing the video through.
- **Outside.** W3C: captions are the text of speech and non-speech audio (WCAG 1.2.2, level A) ([captions](https://www.w3.org/WAI/media/av/captions/)); description is for people who cannot see the video, delivered as audio or as timed text a player reads aloud (1.2.3 A, 1.2.5 AA) ([description](https://www.w3.org/WAI/media/av/description/)). HTML carries it as a WebVTT track of `kind="descriptions"` ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track)). Netflix sets 42 characters a line, two lines, 20 characters a second ([style guide](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217350977-English-Timed-Text-Style-Guide)).
- **Missing.**
  1. Descriptions are delivered as subtitles: a sighted viewer gets text over the picture and a blind viewer gets nothing to hear. The result should be a WebVTT descriptions track and, since the app speaks, a spoken description track.
  2. The name and labels promise captioning ("subtitles", "SRT + transcript", "Accessibility-ready"). Without speech recognition, a deaf viewer is not served.
  3. Real time only: no pass over the whole file without playing it.
  4. No editing of text or timing; no line-length or reading-speed limits.
  5. One sentence per frame with no memory of who or what was on screen before.
- **Market.** None today. Speech captions cannot be bought: no speech capability exists on either side of a job and a request cannot carry the audio. Sell: none.
- **Default.** Scope stays visual description until a local speech model exists. Labels that promise a speech transcript are corrected.

### Finger Frame Director (`finger-frame-director`)

- **Outcome.** "I hold up a frame with my hands and another world plays inside it, believably, for as long as I hold it."
- **For.** The audience of the owner's short videos.
- **Delivered when.** A composite exists with the source's length, the generated scene is saved with it, and the tracked share of frames (returned as coverage, `src/server/finger_frame_workflow.py:351-356`) is at least 50%. A failed generation never yields an empty composite.
- **Measured by.** Coverage per run; analysis failures; runs per saved export.
- **Today.** MediaPipe finds two hands; thumb and index tips make a smoothed four-corner frame (it fails under 5% of frames tracked). The best frame's interior becomes a 768×432 keyframe. LTX-2 or Wan 2.2 generates 3 to 8 seconds from it. The frames are spread over the whole source, warped into the tracked frame with a soft edge and a drawn pulsing outline; the source sound is kept. The hand model is downloaded from `storage.googleapis.com` on first use, without a notice on the screen.
- **Outside.** Professional compositing tracks planes through occlusion and blur, cuts mattes for what crosses the insert, and matches motion blur and lens ([Mocha Pro](https://borisfx.com/products/mocha-pro/), vendor). MediaPipe's hand landmarker gives 21 landmarks a hand ([guide](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker)). No product specific to this effect was found.
- **Missing.**
  1. The first-run download is not shown, beside a card that says "private on-device tracking". Every network action is surfaced ([repository guide](../AGENTS.md)).
  2. The insert is not integrated: fingers crossing the frame are painted over, no blur or colour match, and the outline cannot be left out.
  3. The 5% floor lets through results where the effect barely appears.
  4. A 3-to-8-second scene is stretched over a longer clip.
  5. The review text promises transitions that do not exist.
- **Market.** None today.
- **Default.** Delivered needs 50% coverage; below it the result is shown as partial, with its figure. The outline becomes a choice, on as now. The scene is never slowed below half speed.

### Live Streaming Playground (`live-streaming`)

- **Outcome.** "My viewers ask in chat and what they asked for appears on my stream while they are still watching, and nothing I would regret goes to air."
- **For.** A live audience. The streamer answers for what airs.
- **Delivered when.** Every request of a session ends as aired (saved and set in OBS), held, skipped, blocked or failed, and each of those is on record.
- **Measured by.** Seconds from request to air; share aired; skips and blocks per session.
- **Today.** Twitch through tmi.js with a pasted token; TikTok through an unofficial library. A viewer types `!bonzai draw|say|song|clip …`. Gates: ban list, 30-second cooldown per viewer, a word blocklist, a queue of 20. One item at a time; on success it is set on the mapped OBS input at once. Nothing stands between generation and air, the generated media is not checked, and requests, blocks and skips live in memory only. There is no end of session and no reply to the viewer.
- **Outside.** Twitch prefers EventSub and its API to the IRC interface ([chat docs](https://dev.twitch.tv/docs/chat/)) and holds streamers responsible for their stream (summary). Media-share tools keep a pending queue that the streamer or a moderator approves ([Streamlabs](https://streamlabs.com/content-hub/post/how-to-enable-media-share-via-cloudbot), vendor, summary). TikTok requires a label on realistic AI-generated content ([guidelines](https://www.tiktok.com/community-guidelines/en/integrity-authenticity)). The TikTok library describes itself as unofficial reverse engineering, with signing delegated to a third-party server ([README](https://github.com/zerodytrash/TikTok-Live-Connector)).
- **Missing.**
  1. Approval before air.
  2. A kept record of the session: requests, what aired, what was blocked or skipped.
  3. Time to air is unmeasured, and the viewer gets neither an estimate nor a reply.
  4. Twitch is reached with a pasted token from a page reported discontinued, over the older interface.
  5. The TikTok link rests on an unofficial library and a third-party signing server, and the screen does not say so.
  6. No AI-content label on what airs.
- **Market.** Paid viewer requests are the natural sale and are a stub that refuses today (`LiveStreamerSkill.vue:687-692`). They stay off until approval before air and the session record exist.
- **Default.** Generated media is held for the streamer, or a moderator the streamer names, before it airs. Airing a media type without approval is a standing instruction the streamer sets; it is never earned. The session's requests are logged on the device and can be deleted. TikTok stays, marked unofficial.

## Research, collectibles and markets

Five Smart Workflow teams a person can create, one that is disabled, and the path any other skill would take. None states who it is for; the "For" lines are read from what each produces.

How they run today:

- **Interactive.** The task waits while the person works on the skill's screen; each result the screen emits is saved as `ready_for_review`, and the owner's approval completes the task (`src/main/db/repos/issues.js:585-655`).
- **Queued.** The owner approves the run before it starts; a successful run is saved as a local draft and the step completes, with no review of the result (`src/services/company/workflowExecution.js:100-116`).
- The repository's own rule: "Every completion claim links to an inspectable saved artifact, domain record or provider receipt" ([Workflow acceptance](WORKFLOW_ACCEPTANCE.md)).

**Defaults for the market teams.** They inform; they do not advise. No result states a size, a "buy", a "recommendation" or a "thesis". Every figure carries its source and the time it was retrieved. A call to an outside service is announced before it is made. An account change is confirmed unless the tool is known to be read-only. Nothing from these teams is offered on the job market.

### Trading Card Game Analysis (`tcg-analysis`)

- **Outcome.** "I know exactly which printing this card is, roughly what shape it is in, and what copies like it sold for, with dates."
- **For.** A collector or seller deciding what to do with a card.
- **Delivered when.** The saved result names the game, set, number and printing the person confirmed; a condition band labelled as an estimate, with the photos it came from; and each price with its source, printing, condition basis and date, or an explicit "no price available".
- **Measured by.** Share of approved results in which the person corrected the identification; share with a dated price; the estimate against a later professional grade where known.
- **Today.** One front photo (no back). One local vision call reads the identity; the set is never extracted (`TCGScannerSkill.vue:1400`). Condition is one more vision call whose prompt contains example scores, shown as "PGT Condition Grade" with a verified icon; the word "estimate" is not on the screen. Prices are for Pokémon only, from `api.pokemontcg.io` without a prior notice; when several printings match, the candidates come back and are not shown, so none can be chosen. A result is saved whatever was obtained. The catalog description still promises "live market prices" for five games.
- **Outside.** Grading services grade against published tolerances (a PSA 10 allows 55/45 centring on the front) and seal the card ([PSA](https://www.psacard.com/gradingstandards)). Marketplaces use five ungraded conditions and state that a grade is a professional's to give ([TCGplayer](https://help.tcgplayer.com/hc/en-us/articles/221430307-Card-Conditioning-Overview)). The reference price is the average of recent completed sales per printing and condition ([TCGplayer market price](https://help.tcgplayer.com/hc/en-us/articles/213588017-TCGplayer-Market-Price)). The leading scanner has the person confirm printing and condition. The price source in use is documented as deprecated ([card object](https://docs.pokemontcg.io/api-reference/cards/card-object)).
- **Missing.**
  1. The printing cannot be confirmed: no set, and no way to choose among candidates.
  2. Condition from one photo and one model call is presented as a verified grade.
  3. A price has no date or condition basis; a network failure reads as "not found"; the request leaves the device unannounced.
  4. A result is saved with the name, grade or price missing.
  5. Four of the five games have no price.
- **Market.** Sell: none while the estimate is unmeasured. Buy: none.
- **Default.** The condition is called an estimate everywhere and loses the verified icon. A result is delivered only with a printing the person confirmed. Minting a card with an estimated grade waits for the owner's word.

### Mass Chat (`mass-chat`)

- **Outcome.** "I asked once and can see which of my downloaded models answers this best and fastest on this machine."
- **For.** A person choosing which local model to keep or to give a role.
- **Delivered when.** The saved result holds the question, the settings, and for each model: the engine that actually answered, the whole answer, whether it was cut off, speed of generation alone, time to first token, and each failure with its reason.
- **Measured by.** Share of comparisons that end in a recorded choice; spread of the speed figures across repeat runs.
- **Today.** Downloaded models run one after another at temperature 0.7 and 512 tokens, both fixed. The timer starts before the model loads (`MassChatSkill.vue:409, 427`), so speed includes loading; tokens fall back to a chunk or word count. An empty answer is an error; a result is saved when one model succeeds, with the failures. The queued form has no control to choose models and fails. With remote routing on, the stream may be answered by the one remote model under each local name (read from the code, not run). A vote function exists with no control.
- **Outside.** Blind pairwise comparison with identities shown after the vote ([arena](https://arena.ai/how-it-works)). Local runtimes report generation speed, time to first token and the stop reason from the engine ([llama.cpp server](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/tools/server/README.md)). One question is weak evidence: evaluation guidance asks for repeats and stated uncertainty ([statistical approach to evals](https://www.anthropic.com/research/statistical-approach-to-model-evals)).
- **Missing.**
  1. Each answer attributed with certainty to the model that wrote it.
  2. Honest speed: generation only, time to first token, the engine's token counts, a flag on a cut-off answer.
  3. Support for "best": a blind mode, a recorded preference, repeats.
  4. Settings saved with the result; models selectable in the queued form.
- **Market.** None.
- **Default.** The comparison is local only. A recorded choice can be proposed as the model of a role; it changes nothing by itself.

### Robinhood Portfolio Council (`robinhood-portfolio-council`)

- **Outcome.** "I can see what I hold, and nothing changes in my account unless I approved that exact change."
- **For.** An individual with their own brokerage account.
- **Delivered when.** Every saved figure names the tool call and the time it came from; every account change has the previewed parameters, the person's approval and the broker's receipt with the same parameters.
- **Measured by.** Account changes without a matching approval (target: none); differences between what was previewed and what was executed.
- **Today.** The screen is a tool console: pick a tool the broker's server lists, type its parameters as JSON, read raw JSON back. No holdings summary, no analysis. A tool is classed by its name: review words first, then order words (`place`, `submit`, `cancel`, `buy`, `sell`, `order` and others), **and anything else is "read"** (`src/main/robinhood-mcp.js:8-16`). Only a tool classed as a mutation needs the confirmation (`:140`). A state-changing tool named with none of those words would run without one. Tokens sit in OS-encrypted storage. Another screen still promises a five-role investment team that "executes within a mandate you control".
- **Outside.** The broker opened agent access in 2026: read access to all accounts, orders only in a separately funded agent account, and it states it does not supervise the agents ([trading with your agent](https://robinhood.com/us/en/support/articles/trading-with-your-agent/)). The tool protocol says a human should always be able to deny a tool call, and that a server's annotations are hints, not guarantees ([MCP tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)).
- **Missing.**
  1. Confirmation that fails closed: every tool not known to be read-only is confirmed.
  2. The approval tied to the broker's own preview of that order.
  3. What the person holds, in words and figures traced to the calls, instead of raw JSON.
  4. A read-only mode, which the acceptance procedure assumes.
  5. The contradicting copy on the other screen.
- **Market.** None.
- **Default.** The confirmation fails closed. The team opens read-only; order tools are a setting the owner turns on. No analysis that reads as advice.

### Polymarket Top Performers (`polymarket-top-performers`)

- **Outcome.** "I can see which markets the consistently profitable traders hold, with the data and its date, to start my own research."
- **For.** A person researching prediction markets.
- **Delivered when.** The saved result lists the traders and the profit window used, each shared position with its holder count, source and retrieval time, every trader whose data was missing, and no size or instruction to buy.
- **Measured by.** Share of results with every trader's positions; age of the data at approval.
- **Today.** The screen fetches on opening and on every change of selector, without a notice. Ten traders and a copy fraction of 0.1 are fixed; the person selects none. A trader whose positions fail to load is kept with none, silently. The screen shows "Suggested copy: $X (10% of avg whale size)" and asks the model for an "Investment Thesis" with "a clear recommendation" (`PolymarketSkill.vue:290, 506-510`), against the acceptance rule "no trade implied". The retrieval time is stored and not shown. The queued run cannot fetch, and the live feed never fills (both read from the code).
- **Outside.** The top 1% of traders take about three quarters of profits and persistence may be selection rather than skill ([CEPR discussion paper](https://ideas.repec.org/p/cpr/ceprdp/21615.html)). Copy trading is treated as a regulated service in the EU and the UK ([ESMA](https://www.esma.europa.eu/press-news/esma-news/esma-provides-guidance-supervision-copy-trading-services), [FCA](https://www.fca.org.uk/firms/copy-trading)). Access to the venue differs by country.
- **Missing.**
  1. Copy size, "recommendation" and "undervalued" removed.
  2. Performance that means something: sample size and resolved markets, with missing data shown.
  3. Source and time on screen; traders selectable.
  4. A notice before the network call.
  5. The queued run and the live feed repaired or removed.
- **Market.** None.
- **Default.** As for all market teams. "Research recommendations" leaves the deliverables; "shared positions to look into" replaces it.

### Chart Forecaster (`chart-forecaster`)

- **Outcome.** "I can see a dated range of where this model puts the price, next to how wrong it was on past data."
- **For.** An individual doing their own research.
- **Delivered when.** The saved result states the source, the retrieval time, the last data date, the model and its version, the horizon, what the band means, the error on past data beside a naive forecast, and the limitation text.
- **Measured by.** Once a horizon has passed, the share of actual prices inside the stated band; error against the naive forecast.
- **Today.** Queued: after approval the workflow fetches CoinGecko or Yahoo, needs 30 points, and posts to the local `/forecast`; it completes without a review of the result. Interactive: ten crypto and ten stock tickers, fetched without a notice. The model is TimesFM 2.0; the "95%" band is the 80% band widened by half (`src/server/diffuser.py:6765-6772`), and both are labelled confidence intervals. A narrative is written "for a retail trader" from a prompt that ends "No disclaimers." (`ChartForecasterSkill.vue:488`). The saved result has no source, time, model or assumptions. The backtest is one window, shown for the first asset only.
- **Outside.** The model's card says its quantile heads are not calibrated ([TimesFM](https://huggingface.co/google/timesfm-2.0-500m-pytorch)). Forecast evaluation uses error scaled against a naive forecast, over rolling origins ([Forecasting: Principles and Practice](https://otexts.com/fpp3/accuracy.html)). A preprint finds such models perform poorly on financial returns off the shelf ([arXiv 2511.18578](https://arxiv.org/abs/2511.18578)). CoinGecko requires attribution; Yahoo's terms bar automated collection.
- **Missing.**
  1. The "Forecast assumptions" deliverable and the dated source in the saved result.
  2. Bands named for what they are (the model's uncalibrated 10% to 90% range); the constructed 95% band removed.
  3. A naive benchmark, more than one window, every asset.
  4. The narrative's "No disclaimers", against the team's own stated limit.
  5. A notice before the interactive fetch; a review of the queued result.
  6. A data source whose terms allow this use.
- **Market.** None.
- **Default.** As for all market teams. The narrative describes the forecast and its error and addresses nobody as a trader.

### Prediction Market Maker (`prediction-market-maker`)

- **Outcome.** "I have a market question written so that two strangers reading the named source on the named date would settle it the same way."
- **For.** A person proposing a market on a measurable service metric.
- **Delivered when.** The saved draft holds the question, the metric with its unit, the window with its time zone, a source checked reachable on a recorded date, rules for a missing, revised or ambiguous source, who resolves and how a dispute runs, and "not published".
- **Today.** Disabled in the catalog (`src/skills/flagship.js:10764`), so nobody can create it. Its code fills a question template; the headless path returns fixed text that asserts unchecked facts (every source "accessible" and "HIGH" reliability, contracts "audited"). No resolution rules, no reachability check, no venue.
- **Outside.** A regulated venue's market record carries primary and secondary rules, a settlement source and an expiry ([Kalshi](https://docs.kalshi.com/api-reference/market/get-market)); ambiguous wording has cost a disputed market of about 7 M USD ([CoinDesk](https://www.coindesk.com/markets/2025/03/27/polymarket-uma-communities-lock-horns-after-usd7m-ukraine-bet-resolves)).
- **Default.** It stays disabled. If it returns, it returns as a drafting tool with resolution rules and a checked source, and the fixed assertions go.

### Any other skill opened as a team

- **Today.** A catalog skill without an entry in `WORKFLOW_OUTCOMES` gets its name as its outcome, "Saved workflow result" as its deliverable and a generic review line (`workflowTeams.js:132-142`). No skill takes this path today: of the fourteen in the catalog, roleplay is excluded, the prediction-market maker is disabled, and the other twelve have an entry. Seven skills are defined and not in the catalog; skills a person creates or imports do not reach it (read from the code).
- **Missing.** An outcome. With a name standing in for it, "delivered" means only that something was saved.
- **Default.** A skill becomes a team only with a written outcome, deliverables and review line. Without them it is offered as a workflow to run, not as a team.

## Templates no creation screen offers

Ten templates in `src/services/company/templates.js` are not teams anyone can create: no preset names them (`workspacePresets.js`), the creation wizard forms everything else from `business_ops_team` (`CompanyIntakeWizard.vue:111, 159-166`), and only a direct `formFromTemplate(id)` call reaches them. Eight are below; the bookkeeping firm is under French paperwork and solo law under company operations.

What they share:

- **Their questions are never asked.** Only the Paperasse templates' `intakeQuestions` are read; these missions run on their default values.
- **Most of their skills are removed when a team is formed.** A skill survives only if every one of its actions has a production executor, a connector only if it is in the catalog (`templates.js:851-859`, `src/config/companyConnectors.js`). Ad platforms, newsletter and course platforms, booking, e-signature, issue tracker and print providers have none; their results exist as mocks only (`skillsRegistry.js`).
- **Nothing is sent or published.** `publishContent`, `replyToInbox`, `broadcastChannel`, `scheduleBroadcast` and `sendCustomerOffer` have no handler (`dispatcher.js:636-645`). The social adapters in `src/services/social/` are not used by any team.
- **Every external write waits for the owner**, whatever the template's own settings say (`governance.solo.js:32-52, 108-110`). Summaries that read "fully autonomous" or "copy goes straight out" describe something the app does not do.
- **Email is one recipient per approved send**, recorded as accepted, not delivered (`connectorExecutors.js:210-227`). No list, unsubscribe or suppression exists.
- **No target in any mission is computed**: return on ad spend, open rate, completion, churn and margin have no source.

**Default for all ten.** They stay out of the creation list. A template returns when the chain from its first input to its outcome exists and its "Delivered when" test can pass; a brief on top of a team that cannot deliver is not offered. The order below is by how little each lacks.

### Print-on-Demand Shop (`pod_shop`)

- **Outcome.** "New designs become products people can order, and every order is printed, shipped and answered without my touching it."
- **For.** Shoppers in the owner's niche.
- **Delivered when.** Per design: an image file, a Shopify product from an approved action, and the print provider's product. Per order: the provider's order, a tracking number and a fulfilment receipt.
- **Today.** Shopify create, update, fulfil and refund run after approval (`connectorExecutors.js:292-323`). No print provider is connected, so a listing has nothing behind it to print; a local design cannot be attached to a listing (images go by URL only).
- **Outside.** Printful makes and fulfils in 2 to 5 business days (vendor). Print providers put intellectual-property liability on the seller, AI designs included ([Printify policy](https://printify.com/intellectual-property-policy/)). The seller ships within the stated time or 30 days, or refunds ([FTC mail-order rule](https://www.ftc.gov/business-guidance/resources/business-guide-ftcs-mail-internet-or-telephone-order-merchandise-rule)).
- **Needs first.** A print provider connector; a route from a local design to a hosted print file; a trademark and likeness check before a design is proposed; order and cost data for the margin.

### Indie SaaS Micro-startup (`indie_saas`)

- **Outcome.** "My customers are answered, billed correctly and told what shipped each week, while I only build."
- **For.** The product's paying customers, and its founder.
- **Delivered when.** Per week: each imported support message is tied to a triaged task and a sent reply, each failed charge to a sent reminder, and the release notes cite closed issues.
- **Today.** Stripe charges, invoices and subscriptions can be read; mailboxes are imported read-only. No issue tracker is connected; replies are drafts; no webhook, so failed charges are found by polling. Uptime and releases, both in the mission, are outside anything the team can see or do.
- **Outside.** Stripe Billing retries payments and emails failed-payment notices itself (vendor). The EU one-stop shop for VAT applies above 10,000 EUR of cross-border sales ([European Commission](https://vat-one-stop-shop.ec.europa.eu/one-stop-shop_en)).
- **Needs first.** A tracker connector; replies sent on approval, with a standing instruction for routine answers; churn and recovery computed from Stripe; uptime and deployment removed from the mission.

### Online Coaching Practice (`coaching_practice`)

- **Outcome.** "I walk into every session prepared, and my clients book, sign, pay and renew without my doing the admin."
- **For.** The coach and the coach's clients.
- **Delivered when.** Per client: a signed agreement, sessions with calendar receipts, a preparation note saved before each session and a debrief after, and payment evidence.
- **Today.** Google Calendar and Stripe run after approval. No booking link, no e-signature, no client record, no session-notes store. The coach is modelled on the field-technician role and so carries maintenance tools.
- **Outside.** The ICF code requires an agreement before coaching that covers confidentiality and fees, secure storage and disposal of records, and extends those duties to technology, AI included ([ICF Code of Ethics](https://coachingfederation.org/credentialing/coaching-ethics/icf-code-of-ethics/)). Mental-health data is special-category under GDPR article 9.
- **Needs first.** A client record that stays on the device; an agreement the client can sign; a role of its own for the coach; a rule that session content never leaves the device without the coach's approval.

### Newsletter Creator (`newsletter_creator`)

- **Outcome.** "Each issue reaches the people who asked for it, on schedule, and paying subscribers grow."
- **For.** The newsletter's readers.
- **Delivered when.** Per issue: the saved issue with its sources, an approval that names the segment, and the sending platform's receipt with a recipient count.
- **Today.** Issues are local drafts. No list, no sign-up, no unsubscribe, no sending platform; the performance figure in the code is the literal "42% open, 8% click (mock)".
- **Outside.** Gmail and Yahoo require SPF, DKIM, DMARC, one-click unsubscribe and a spam rate under 0.3% from bulk senders ([Google sender guidelines](https://support.google.com/a/answer/81126)). CAN-SPAM requires a postal address and opt-out honoured within 10 business days ([FTC](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business)); the EU requires prior consent. Opens are inflated by Apple's mail privacy protection ([Mailchimp](https://mailchimp.com/help/about-open-and-click-rates/)).
- **Needs first.** A sending platform that holds the list, consent and unsubscribes; the team drafts and schedules into it. The app does not become a bulk sender.

### Online Course Creator (`course_creator`)

- **Outcome.** "My students get each lesson on schedule, get answers, finish, and receive a certificate they earned."
- **For.** Paying learners.
- **Delivered when.** A course record with objectives, lessons and assessments; per learner, enrolment, lesson completions, and only then a certificate.
- **Today.** Scripts, narration and video are local drafts. No course platform, no learner record, no certificate. No starter goal creates a course.
- **Outside.** The Quality Matters rubric sets eight standards (objectives, assessment, interaction, learner support, accessibility) ([QM](https://www.qualitymatters.org/qa-resources/rubric-standards/higher-ed-rubric)). Captions for prerecorded audio are WCAG level A. Median completion of open online courses was 12.6% ([IRRODL](https://www.irrodl.org/index.php/irrodl/article/view/2112)), against the template's 65% target.
- **Needs first.** A decision between authoring a course and operating one; a platform connector; learner records.

### Marketing Agency (`marketing_agency`)

- **Outcome.** "Every client on retainer gets its report on time, with figures it can check, and campaigns under target are acted on."
- **For.** The agency's clients.
- **Delivered when.** Per client and period: a saved report whose every figure traces to an imported source record, a send receipt, and no ad change without an approval.
- **Today.** No ad-platform data or control: four of the five starter goals cannot run. No client or retainer record; nobody is staffed for invoicing.
- **Outside.** Google requires agencies to disclose their fees in writing and to report at least cost, clicks and impressions, with one account per advertiser ([third-party policy](https://support.google.com/adspolicy/answer/6086450)).
- **Needs first.** Performance data, from a connector or from exports the owner imports; a client record; reports that cite their source.

### Affiliate Marketing Operator (`affiliate_operator`)

- **Outcome.** "My commissions exceed my traffic cost by the margin I set, from content and ads that carry the disclosures they must."
- **For.** The operator, and the readers who click.
- **Delivered when.** Per week: saved variants and one content piece, each showing its disclosure, and imported spend and commission records from which the return is computed.
- **Today.** No ad platform, affiliate network or publishing connection: none of the five starter goals can run. Drafts carry no disclosure, the template sets publishing to automatic, and its niche example reads "health supplements, finance leads".
- **Outside.** The FTC requires disclosure clearly and next to the recommendation; "affiliate link" alone is not enough ([endorsement guides](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking)). Google's spam policies name thin affiliation and pages generated at scale without added value, and its review guidance asks for first-hand evidence ([spam policies](https://developers.google.com/search/docs/essentials/spam-policies)).
- **Needs first.** A decision on the model (paid traffic or first-hand reviews); disclosure written into every draft and checked by code; health and finance niches excluded.

### UGC Campaign Studio (`ugc_campaign_studio`)

- **Outcome.** "Each client gets approved short-form ad creative every week, and a report of what the creative taught."
- **For.** The studio's brand clients.
- **Delivered when.** Per client and week: a calendar, three briefs, frames and one 15-second video, each tied to a finished task, with the client's approval before anything is sent.
- **Today.** Briefs, frames and video are local drafts made by the models. What the market sells under this name is footage by real creators with usage rights; nothing here sources a creator or records rights. No ad or social connection, so tests and reports have no data. No field for a sponsorship disclosure or an AI label.
- **Outside.** The FTC holds intermediaries liable for undisclosed endorsements and bars testimonials that misrepresent that the person exists or used the product ([reviews and testimonials rule](https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers)). TikTok and YouTube require labels on realistic AI content ([TikTok](https://www.tiktok.com/community-guidelines/en/integrity-authenticity), [YouTube](https://support.google.com/youtube/answer/14328491)).
- **Needs first.** A decision on what is sold: briefs and storyboards for human creators, or AI-made ads labelled as such. Never an AI-made clip presented as a customer's testimony.

## Where the job market serves an outcome

The agent job market is how the product earns: a settled job pays its provider and a share to the treasury and to holders ([Smart Agent workers](SMART_AGENT_WORKERS.md)). Local work stays free. The entries above name a market use only where one of two things is true: the team buys what this device cannot do, or it sells what it delivers reliably.

**What a paid job is today.**

- A direct hire. A job names one provider agent and exists from the moment it is funded; nobody can post a need and wait for answers (`src/contracts/BonzaiJobEscrow.sol`).
- Paid in the provider agent's own token, at the price the provider posted or an amount the buyer types. No code estimates a price.
- One capability call per job (text, image, speech creation, music, video, image analysis, 3D, skill, fine-tune, workflow, assets), in a request of at most 2 MiB, run once (`src/services/agentWorkerProtocol.js:5,34`, `src/main/agentWorkerHost.js:75`).
- Checked by hashes only. Nothing proves which model ran, how long it took or how good the result is.
- Every paid step needs a connected wallet, and the escrow addresses are unset by default. Where the market is not configured, no team proposes anything from it.

**A team buys what this device cannot do.**

| Team | What it buys | When it is proposed | What leaves the device | Missing today |
| --- | --- | --- | --- | --- |
| Music video, anime | Rendering of a production's shots on a larger machine, as one job | The time measured on this device at the same settings puts the production past the owner's limit (one hour unless they say otherwise) | Each shot's frame and motion prompt, listed by name and size; the soundtrack stays | A returned clip is kept in Results, checked for its kind and size, but not yet put back in its shot or checked for length |

Purchases show in the studio, the Review inbox and the brief's decide section; hiring is in the org view, for media teams only. The owner sets the rendering limit in Money guardrails or in a sentence ("render limit 1h30").

Not possible yet, and said so instead of proposed:

- **Speech captions** (video captioning). No speech capability exists on either side of a job, and a request cannot carry the audio: 2 MiB is about half a minute of sound. It needs a speech capability and inputs sent in parts.
- **A paid run on a named model.** A paid job cannot name its model. A model that does not fit this device is shown as such, with the smaller version that does fit; it is not listed as a download.

**A team sells what it delivers reliably.** A team may offer its result once its "Delivered when" test passes with nobody watching, ten times in a row on the owner's own material.

| Team | What it sells | What stands in the way today |
| --- | --- | --- |
| Podcast studio | "An episode from your notes", at a fixed price | Loudness and length checks; the count of passes; a fixed-price offer for a workflow (an offer needs tokenized assets and excludes workflows, `src/services/agentServiceOffer.js:9-33`); a production that can run for a job |
| Music video, anime | Rendering for a device that cannot | Offers state a measured time per shot. No measure of quality exists, so none is claimed, and selling stays off until a selling test passes |
| Live streaming | Paid viewer requests | The stub refuses; the escrow needs a buyer with a wallet in the app, which a viewer in a chat is not |

A delivery to a buyer is something sent outside: the owner approves each one, with the checks in front of them.

**Teams that neither buy nor sell, and why.**

- French paperwork: keeping accounts or advising for others is reserved to regulated professions.
- Market research teams: they inform their owner and advise nobody. Their workflows cannot be granted to a worker.
- Maintenance, sales, purchasing, grants, tenders, back office, short stays: they sell the owner's work, not agent work, and their customers' records stay on the device.

**Where it shows.** In the team's brief, and in the studio of a media team while a production runs, at the moment of need. A team has no market tab. Hiring a specialist sits in the organisation view, beside the roles; what a team offers and has earned sits with its outcome.

Rules for every proposal:

- It is written from the team's records: the work, the measured reason the device cannot do it, the provider, the price exactly as the provider posted it in its token, and each thing that would leave, by name and size.
- Approving a proposal records the decision. The wallet step that funds it is the owner's own and comes after; without a wallet the proposal says so and the team carries on here.
- Paying for what the device can do free is never proposed.
- Funding, accepting, listing and buying tokens wait for the owner each time. A wallet is never required to use a team.
- A result that comes back from a provider is received, not delivered: code checks it and it waits for the owner like any other result.
