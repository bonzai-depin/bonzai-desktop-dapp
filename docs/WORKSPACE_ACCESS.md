# Company workspace activation

The company workspace is a separate perpetual entitlement covering every local team. Personal inference, creation and records export remain available without it. The displayed standard unlock price is **1 ETH**. The clearly disclosed current test charge is **1 USDC by wallet or USD 1 by card**. It is not the protocol's existing unlock contract and grants no minting rights.

## No built-in data

A new installation holds no team and no business record. A team is created by its owner and starts empty: clients, sites, equipment, plans, rates, invoices and dossiers come from what the owner enters or imports. Teams cannot be created as sample teams, and demonstrations cannot be started. The catalogue's guided examples are static text and save nothing.

Data already on the computer is kept and used as it is. A team stored as a sample team before this change keeps its banner and simulated external actions until its owner chooses **Switch to real work**.

## Activation deployment

Run `node scripts/workspace/checkout.mjs` on a trusted server behind HTTPS. It uses existing dependencies. Keep its ledger on persistent private storage; run one authority process (the JSON ledger is not a multi-replica database). Configure reverse-proxy request throttling. Never ship Stripe or signing secrets in Desktop.

Generate an Ed25519 key pair outside the repository. Give the authority `BONZAI_WORKSPACE_PRIVATE_KEY` and Desktop only `BONZAI_WORKSPACE_PUBLIC_KEY`. Escaped PEM newlines are supported. Set Desktop `BONZAI_WORKSPACE_CHECKOUT_URL` to the authority URL. The main-process configuration is read from the process environment, not renderer VITE variables.

Card: configure `STRIPE_SECRET_KEY` and an HTTPS `BONZAI_CHECKOUT_RETURN_URL` that tells customers to return to BonzAI and select Check payment. Checkout collects the customer's email; optional Privy sign-in is available in the app, but does not currently provide automatic account-based license recovery. The authority retrieves the Stripe session and validates payment status, amount, currency, purchase and workspace before signing. A redirect never unlocks anything. Delayed payments remain pending. Stripe test-mode payments produce test receipts, accepted only in unpackaged Desktop with `BONZAI_WORKSPACE_TEST=1`.

Wallet: configure `VITE_BONZAI_ECONOMY_CHAIN_ID` consistently with the app, `BONZAI_WORKSPACE_RPC`, `BONZAI_WORKSPACE_USDC`, `BONZAI_WORKSPACE_RECIPIENT` and confirmations (default 12). Do not substitute another chain's token. Wallet checkout requires a signed workspace/purchase binding and an actual matching confirmed ERC-20 transfer. It rejects historical payments and reused transactions. The user signs and submits through their existing wallet (including Privy), with the wallet's normal transaction confirmation. Gas is separate. The service never sends funds on the customer's behalf.

The public verification key and service URL must be provisioned before payment buttons activate. No real payment has been performed by the development tests. Robinhood USDC availability and a receiving address are **not inferred**; a configured and verified token is required.

## Offline access and recovery

The issuer signs a receipt bound to a random local workspace ID. Desktop verifies it with Ed25519 in the main process and saves it in `workspace-license.json` under userData. The receipt is perpetual: a checkout outage cannot stop activated work. Writes are gated in database IPC and background automation does not start when locked. Existing records remain readable and exportable. Keep a license backup using **Back up license**; restore that file on a replacement installation. Treat this file as a bearer license. Email-only recovery, refunds/chargeback reconciliation and organization-seat administration are not implemented by this local license mechanism.

## Validation

`node --test test/workspace-license.test.mjs test/maintenance-register.test.mjs test/company-billing.test.mjs test/company-grants-db.test.mjs test/gmao-operations.test.mjs test/grant-preparation.test.mjs`

`test/fixtures/company/first-run.js` checks that the schema ships without a row and that a new maintenance team holds only its settings. Desktop renders invoice HTML using the existing Chromium PDF service. Live Stripe/USDC settlement, real grant portals, bank transactions and message delivery require separately configured integration checks.

## Temporary access

Payment enforcement is currently disabled by default. Unlicensed users still see the workspace introduction; its temporary Skip button opens existing teams and permits new team creation without checkout. Skipping lasts for the mounted workspace session; no paid receipt is created. All company writes, connectors and background execution remain available without a receipt. Set `BONZAI_WORKSPACE_PAYMENT_REQUIRED=1` in the main-process environment and restart to restore payment enforcement. Existing signed licenses are preserved; temporary access never creates a paid receipt.

## Rehearsals from earlier versions

A rehearsal team created by an earlier version is removed at the next launch, as before (`clearBusinessDemos`). Nothing creates new ones.
