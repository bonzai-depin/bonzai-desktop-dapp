# Engineering Documentation

This directory contains concise references for implemented BonzAI systems. Public user manuals are maintained at [docs.bonzai.sh](https://docs.bonzai.sh).

| Document | Scope |
| --- | --- |
| [BonzAI on the web](WEB.md) | The desktop renderer on a browser bridge, Sign in with OpenRouter, key storage, and what is refused as desktop-only |
| [OpenRouter consumer inference](OPENROUTER.md) | Optional remote LLM routing, credentials, spending controls and attribution |
| [Inference engine comparison](INFERENCE_ENGINE_BENCHMARK.md) | Reproducible local server timing, workloads and comparison limits |
| [Media Mint pipeline](MINTING.md) | Selected media, preview, license validation, portable 3D tokens and their play on the web, metadata and confirmation handling |
| [Model transfers](MODEL_TRANSFERS.md) | Parallel downloads, recovery and explicit Hugging Face publishing |
| [Desktop releases](DESKTOP_RELEASES.md) | Native build validation, signing, release assets and size limits |
| [Linked devices and pooled inference](LOCAL_MESH.md) | Local discovery, code pairing, lending, memory pooling across the user's devices, trust boundaries and verification limits |
| [Inference engines and `bonzai-*` kernels](INFERENCE_ENGINES.md) | Decided, not started: llama.cpp as the general mode, a fast engine per architecture built from one repository per kernel, and the gates a fast path must pass |
| [Inference memory lifecycle](INFERENCE_MEMORY.md) | Staged model loading, packed weight streaming, cache ownership, and validation limits |
| [MiniMax H3](MINIMAX_H3.md) | Hybrid INT8/W4 and GGUF loading, MPS execution, sampling and validation |
| [Video enhancement](VIDEO_ENHANCEMENT.md) | SeedVR2 setup, endpoint controls, downloads, output validation and legacy fallback |
| [Company finance](COMPANY_FINANCE.md) | Paperasse teams, Qonto/Stripe capabilities, local evidence and verification |
| [Chorus Pro invoicing and public tenders](PUBLIC_MARKETS.md) | What Chorus Pro and BOAMP allow, credentials, invoice status, tender search, response approval and deposit receipts |
| [CMMS casework and archive acceptance](CMMS_CASEWORK.md) | Historical imports, field evidence, equipment outcomes, parts, refrigerants and versioned contract pricing |
| [CMMS register and report import](CMMS_REGISTER_IMPORT.md) | Tracking registers, intervention slips and client asset registers read locally from `.xls`/`.xlsx`, with the outcome of every row |
| [CMMS brief and review by exception](CMMS_BRIEF.md) | The maintenance landing view as a brief counted from records, proposals decided by group, opt-in automatic filing with undo, standing instructions, mail routes, findings, report drafts, questions answered with cited records, learned register layouts, and the per-client brief |
| [Team outcomes](TEAM_OUTCOMES.md) | What each team type exists to deliver, the test its records must pass, the bar set outside, what is missing, where the job market serves it, and the defaults chosen |
| [Company standards: the test for each](COMPANY_STANDARDS.md) | For each of the eight standards every company team must meet, the test that proves it, how to run it, and what it does not cover |
| [Team brief, standing instructions and earned approval](TEAM_BRIEF.md) | The landing view of every non-maintenance team: lines counted from records, one sentence read into a rule, a question, a proposal with sources or a task, prepared actions, the shared earned rule, and domain handlers |
| [CMMS acting instructions and grounding check](CMMS_ACTIONS.md) | Standing instructions that prepare an acknowledgement, a slot or a visit date for one decision, the deterministic check every drafted text passes before it is offered as ready, and the earned, named, revocable approval that lets a kind of action go without asking |
| [CMMS client view and export](CMMS_CLIENT_VIEW.md) | What a client may see of its preventive planning and work orders, the CSV/XLSX export for a third-party CMMS, and remote access through revocable links served on loopback behind the owner's tunnel, and the optional per-link client request that waits for the owner |
| [CMMS field access for technicians](CMMS_FIELD_ACCESS.md) | The revocable per-technician link, the phone page that works without signal, what an entry may carry, how it becomes a proposal the owner files, and how entries queued offline are reconciled |
| [CMMS voicemail and call recordings](CMMS_CALL_RECORDINGS.md) | How a sound file from the mailbox or an import waits to be listened to, why nothing is transcribed automatically, and how the listener's own words go through the ordinary intake |
| [CMMS equipment documentation](CMMS_EQUIPMENT_MANUALS.md) | Manuals, diagrams and procedures the owner imports, how they are read and tied to equipment models, and the fixed-rule search that answers with the document's own passage and its page |
| [CMMS refrigerant intervention sheet (France)](CMMS_REFRIGERANT_FORMS.md) | What was verified against official sources and when, how the official Cerfa 15497*04 the owner imports is pre-filled from a dossier, what is never written, and why nothing is submitted to Trackdéchets |
| [CMMS two-year maintenance attestation (France)](CMMS_MAINTENANCE_ATTESTATION.md) | What was read in the official order and when, the thirteen items of the attestation and where each comes from in the dossier, and what stays a blank to complete by hand |
| [CMMS sales entries for Sage and EBP](CMMS_ACCOUNTING_EXPORT.md) | The text file of sales entries those packages import, the official sources read and when, the rules that keep an invoice from being booked twice or approximately, and what was not verified. |
| [CMMS connectors: from a client's mail to the visit in the calendar](CMMS_CONNECTORS.md) | The road and its code, what the connected calendar is asked to hold and when, the recorded rehearsal against local stand-in providers and what it replaces, and the steps to connect the real accounts |
| [Maintenance, billing and sales handoffs](TEAM_DOSSIERS.md) | Work orders shared for a quote or an invoice, what the receiving team sees, and outcomes returned to the work order |
| [Workflow acceptance](WORKFLOW_ACCEPTANCE.md) | User acceptance cases, outcome evidence, failure recovery and release sign-off |
| [BonzAI Company](BONZAI_BACK_OFFICE.md) | Company rooms, work records, artifacts, connectors, and local persistence |
| [3D and game engine](BONZAI_3D_GAME_ENGINE.md) | Object and level generation, gameplay runtime, and ownership workflow |
| [Smart-agent chat channels](SMART_AGENT_CHAT.md) | Local media/workflow results, X public sessions, isolation and delivery recovery |
| [Locked liquidity](LOCKED_LIQUIDITY.md) | Shared agent/model/game custody, trading-fee accounting and deployment wiring |
| [Protocol configuration](PROTOCOL_CONFIGURATION.md) | Shared public addresses, GitHub build configuration, secrets and verification boundaries |
| [Economy simulation](ECONOMY_SIMULATION.md) | Reproducible Q4/Q1 acquisition and fee-allocation scenarios, assumptions and limits |
| [Protocol architecture](BONZAI_V4_ARCHITECTURE.md) | Implemented protocol and economic layers |
| [Smart-agent workers](SMART_AGENT_WORKERS.md) | Signed peer assignments, escrow verification, company backlog and delivery boundaries |
| [Smart-agent provisioning](SMART_AGENT_PROVISIONING.md) | Reserved agent slots, NVDA issuance, immutable liquidity, and deployment boundaries |
| [Companion-token access](COMPANION_TOKEN_ACCESS.md) | Skill access and default-companion cold start |
| [Attestation signer](ATTESTATION_SIGNER_SETUP.md) | Production signer setup and rotation |
| [Product demo pipeline](PRODUCT_DEMO_PIPELINE.md) | Deterministic capture and cinematic assembly |
| [Internationalization](I18N.md) | Translation catalogs and validation |
| [BonzAI v4 UI/UX release checklist](V4_UI_UX_RELEASE_CHECKLIST.md) | Audited release blockers, improvements, and acceptance criteria for the v4 interface |

Markdown under `openclaw/`, `hermes/`, and `src/skills/threejs/` is packaged or loaded as runtime prompt material. It is source code for inference behavior, not general repository documentation.

Do not add completed plans, speculative proposals, duplicate user manuals, meeting notes, or generated research reports here. Update the relevant canonical document when implemented behavior changes.

- [Company workspace access](WORKSPACE_ACCESS.md) — free access with no licence, the no-built-in-data rule for new installations and teams, and backups and rehearsals from earlier versions.

- [Application activity](APPLICATION_ACTIVITY.md): global operation reporting, sources, recovery and verification.

- [Performance benchmark](PERFORMANCE_BENCHMARK.md) — standardized scenarios, cross-machine comparisons, local inference measurement and explicit IPFS archival.

- [Roleplay relationships and scene quests](ROLEPLAY_JOURNEYS.md): local relationship tracks, quest progression, gifts, persistence and verification.

- [Team navigation, tooltips and guided tours](TEAM_NAVIGATION_AND_TOURS.md): the order and groups of a team's tabs, the shared tooltip, the tour engine, how to add a view with its description and its tour, and the guard every view of the app is held to (`npm run test:guide`).
