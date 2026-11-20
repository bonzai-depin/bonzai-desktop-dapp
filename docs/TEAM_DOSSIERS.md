# Maintenance, billing and sales handoffs

Engineering reference for dossiers exchanged between a maintenance (CMMS) team and the teams that quote or invoice. It extends the team conversations used for purchasing requests; see also [CMMS register import](CMMS_REGISTER_IMPORT.md).

## Principle

Teams never read each other's records. A team shares **one** work order by an explicit request; the receiving team reads that dossier only, takes it into its own records, and every later outcome is written back to the work order as an event. Everything stays on the device.

| Flow | Started by | Receiving team gets | Returns to the source |
| --- | --- | --- | --- |
| Invoice request | maintenance, from a work order | a draft standalone invoice | accepted by team, invoice validated, submitted, accepted, rejected, paid |
| Quote request | maintenance, from a work order | a customer opportunity (`enquiry`) | accepted by team, quote prepared, accepted, lost |
| Accepted work | sales, from an accepted case | one received work order on a chosen site | work order number (unchanged behaviour) |
| Parts request | maintenance, from a procurement | a purchasing request | procurement status (unchanged behaviour) |

## Data shared

`teamDossiers.sharedDossier` returns the work order identity, site, client name, email and address, location, category, contact, references and equipment lines, in two separate groups:

- `recorded`: purchase order, service acceptance, quote and billing status written by the work order's own evidence gates;
- `declared`: stage, quote, purchase order, acceptance and invoice numbers, amounts, visits and technicians typed in an imported register.

Nothing else of the sending team is readable. The thread context holds `{ workOrderId, purpose, accepted, outcomes[] }` and is built from records the sender owns.

## Rules

- One request per work order, purpose and receiving team: asking again returns the same conversation.
- The request is routed to the role that owns the purpose (`BillingController`, `CFO`, `AccountingSpecialist` for invoices; `BusinessDevelopment` for quotes), else the first staffed role.
- Only the receiving team accepts, on confirmation, once. An invoice request reuses the customer of the same name in the receiving team or creates it. The draft carries the declared amount for checking; it is not numbered, validated or sent.
- Outcomes are posted automatically by `companyBilling.writeInvoice` and the sales record writer when a linked record changes state. They add a message to the conversation and a `team_update` event on the work order. They never change the work order's status, purchase order, service acceptance or billing status: maintenance records those from its own documents.
- Member actions: `team.requestInvoice`, `team.requestQuote`, `team.listDossiers`, `team.readDossier`, `team.acceptDossier` need no owner approval (local, between the owner's teams); `team.reportOutcome` does, like `team.updateProcurement`.

## Interface

- Work order dossier: **Request a quote** / **Request invoicing** with the team picker, and the trail of outcomes (`CompanyTeamDossiers.vue` with `work-order`).
- Billing and Customers & sales: received dossiers with **Read the dossier** and **Create the draft invoice** / **Open the customer case**.
- Getting started lists these flows for the team, the partner team able to take each one, or that none exists yet (`teamMastery.js`).

## Implementation and tests

- `src/main/db/repos/teamDossiers.js`, `teamCommunication.js` (context), `companyBilling.js` and `companySales.js` (outcome hooks).
- `src/main/ipc/db.js` (`db:teams:*`), `src/preload.js`, `src/services/company/skillManifests.js`.

```sh
node --test test/maintenance-register.test.mjs test/company-getting-started.test.mjs
```

Not covered by automated tests: the views in a running application, and Chorus submission of an invoice created from a dossier.
