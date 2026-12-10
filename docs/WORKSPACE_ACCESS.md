# Company workspace access

The company workspace is free. No licence, payment, wallet, stake or subscription opens it, and nothing in the app checks, reports or keeps one (see AGENTS.md). Remote agent services are paid separately, each payment approved by the owner.

## No built-in data

A new installation holds no team and no business record. A team is created by its owner and starts empty: clients, sites, equipment, plans, rates, invoices and dossiers come from what the owner enters or imports. Teams cannot be created as sample teams, and demonstrations cannot be started. The catalogue's guided examples are static text and save nothing.

Data already on the computer is kept and used as it is. A team stored as a sample team before this change keeps its banner and simulated external actions until its owner chooses **Switch to real work**.

## Backups from earlier versions

A team backup written while a workspace licence existed may still carry its fields. Restoring it drops them; the restored team keeps its work and can be resumed.

## Rehearsals from earlier versions

A rehearsal team created by an earlier version is removed at the next launch, as before (`clearBusinessDemos`). Nothing creates new ones.

## Validation

`node --test test/workspace-license.test.mjs` checks that nothing checks, reports or keeps a licence, that no paid-checkout server remains, and that a backup carrying licence fields restores without them.

`test/fixtures/company/first-run.js` checks that the schema ships without a row and that a new maintenance team holds only its settings. Desktop renders invoice HTML using the existing Chromium PDF service. Real grant portals, bank transactions and message delivery require separately configured integration checks.
