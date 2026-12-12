# BonzAI on the web

The web app is the desktop renderer, unchanged, running on a browser implementation of the desktop bridge. It is built from this repository and served on bonzai.sh. Chat runs either on a model in the browser (WebGPU, free and private) or on the user's own OpenRouter account; images, sound and video use OpenRouter. No BonzAI server is involved and no wallet or token is required.

## How it is put together

| Path | Role |
| --- | --- |
| `web.html`, `src/web/main.js` | Entry: opens the browser store, publishes the bridge as `window.electronAPI`, completes a pending sign-in, then loads `src/renderer.ts` |
| `src/web/bridge.js` | The bridge. Chat, the settings store and OpenRouter are implemented; everything else answers a fixed value or is refused |
| `src/web/channels.js` | What each desktop bridge member is on the web: `web`, `inert`, `absent`, `main` (answered by the desktop's main-process code in the tab), or `desktop` with its reason |
| `src/web/browserModel.ts`, `src/web/browserChat.js` | The model in the browser: llama.cpp in WebAssembly with WebGPU (`@wllama/wllama`), its models fetched from Hugging Face once and kept in the browser |
| `src/components/web/ChatSources.vue` | The choice shown in chat and in Network settings: chat on this device, or with OpenRouter |
| `src/web/main/` | The desktop's main process as far as a tab can run it: `sqlite.js` (better-sqlite3's calls on `sql.js`), `electron.js`, `nodeStubs.js`, `crypto.js`, `migrations.js`, and `index.js`, which opens the database, applies the desktop's migrations, registers the handlers of `src/main/ipc/db.js` and runs the desktop preload on them |
| `src/web/openrouterAuth.js` | Sign in with OpenRouter (OAuth with PKCE) |
| `src/web/store.js` | Synchronous settings store, written through to IndexedDB |
| `src/web/localServers.js` | Answers any request for the desktop's media or language server with the reason, without touching the network |
| `src/web/mediaStore.js`, `src/web/mediaWorker.js` | Generated sound and video kept in this browser's cache storage and answered at `/web-media/<id>` by a service worker, so a result plays after a reload |
| `src/web/scanFiles.js`, `scripts/build-web-materials.mjs` | The 3D texture scans, resized to WebP and fetched on demand from `/materials` instead of bundled |
| `src/services/host.js` | `isWeb`, the views a browser cannot run, the kinds of work OpenRouter can do |
| `src/i18n/web.js` | The web's own wording, in the seven languages |
| `scripts/bridge-shape.mjs` | Reads the bridge's members from `src/preload.js`, and bundles that preload for the tab |
| `scripts/pack-web.mjs` | Builds the app under `/app/` and archives it with its checksum for bonzai.sh |
| `vite.web.config.ts` | The renderer build with `web.html` as its entry, the member list and the preload as virtual modules, and the aliases that give main-process code its browser stand-ins |

`src/main/openrouter.js`, `openrouterMedia.js` and `chatRoute.js` are shared with the desktop main process: the web uses the same transport, the same spending-limit rule and the same routing rule.

## Rules

- **Every bridge member is decided.** The member list comes from the preload at build time. A new namespace or top-level member that `channels.js` does not name fails `npm run test:web` and the web build. A member added to an existing desktop-only namespace inherits its reason.
- **Desktop-only members reject** with `code: 'desktop_only'` and a `reason`. Subscriptions to desktop events succeed and stay silent. Nothing pretends to have run locally.
- **The key stays in the tab.** It is written to the browser only when the user ticks "Stay signed in on this browser", and removed on sign-out. The page's own `store` calls cannot read or write the `openrouter` namespace. OpenRouter's guide advises against keeping keys in browser storage; staying signed in is the user's explicit choice.
- **A key without a spending limit is refused**, as on the desktop. Sign-in prefills a 10 USD limit that the user can change on openrouter.ai.
- **The choice of source is the user's.** Nothing is chosen for them: until they pick this device or sign in, chat shows both. A model in the browser answers text only.
- **Team requests never leave.** A request that names a team, a company task or company code is answered by the model in this browser, or refused with `code: 'device_only'`; it is never sent to OpenRouter, whatever the team's own rule says. A team's pictures, sound and video are the desktop's.
- **Team records are a SQLite file in this browser.** The `db` and `workspace` namespaces are served by the desktop's own repositories on `sql.js`; the file's bytes are written to IndexedDB half a second after a write and when the page is hidden. A channel the tab does not register is refused with the namespace's reason. No vector table exists in a browser (migration 0005's `vec0` table is skipped), so search by meaning is the desktop's. The agent connector never listens. "Export team" gives the file the desktop imports.
- **The team engine runs in the page.** `companyRuntime` is absent, so the scheduler runs in the tab and stops when it closes.
- **Storage for a mint is the visitor's own.** `publicStorage` is absent: the Pinata key is held in the tab's memory and uploads go from the page. Agent wallet keys stay in the desktop keychain.
- **History stays in the browser.** The `db.companions`, `db.roleplay`, `db.generations`, `db.memory` and `db.blobs` members are absent on the web (`absent` in `channels.js`): their services then keep chats, companions and generations in the settings store, which is this browser's IndexedDB.
- **No local server is looked for.** Sockets to the media server stay closed and requests to ports 65000 and 3002 are refused in the page. `test/web-app.browser.test.mjs` fails if one leaves.
- **What needs the desktop leads to the download.** Views a browser cannot run (tuning, uncensor, memory, benchmark, harness, licenses, jobs) stay in the sidebar with a Desktop-only tag and open the install guide (`modeAccess` in `host.js`). Image, Audio and Video carry an OpenRouter tag: no browser model makes media. The sidebar keeps the site's Web group (Follow us on X, Contact us, Download App) and a Download App button. A refused action the visitor clicked opens "This needs BonzAI Desktop" (`DesktopOffer.vue`); a refused read or engine upkeep (`isQuery` in `channels.js`) or a press in the sidebar never does. File dialogs of the in-tab main process, and connector sign-in, are refused the same way. A requirement card on the web asks for the sign-in, for a model, or for BonzAI Desktop; it never offers a model download.
- **The model's words are not edited.** The in-browser engine removes `<think>` blocks, and takes the end of an answer only when it opens with a visible reasoning header.
- **No local fallback.** A media category with no OpenRouter model selected returns an error naming the choice to make.

## Run and verify

```bash
npm run start:web      # http://localhost:5180/web.html
npm run test:web       # bridge, sign-in, key storage, routing, saved media, the database driver on the real migrations
BONZAI_WEB_URL=http://localhost:5180 node --test test/web-app.browser.test.mjs
                       # a visitor signs in, chats, makes an image, reloads, creates a team and exports it; OpenRouter is mocked
npm run pack:web       # out/web/bonzai-web-<version>.tar.gz and its .sha256
```

`build:web` writes `.vite/web`; do not run it while the desktop app is running from this folder. `pack:web` writes under `out/`.

The texture step resizes the material scans with `cwebp` (`brew install webp`, `apt install webp`), or with `sharp` when the project has it.

## On bonzai.sh

Publishing a desktop release updates bonzai.sh. The `Release (Web, bonzai.sh)` workflow (`.github/workflows/web-release.yml`) runs `npm run pack:web` on the release's tag, attaches `bonzai-web.tar.gz` and its `.sha256` to the release, and, when the `VERCEL_DEPLOY_HOOK` secret is set, starts the website's build. The website (`bonzai-depin/web`, `scripts/web-app.mjs`) takes the latest release's archive whenever it builds, checks it against its `.sha256`, and makes the app its root page; `/wallet`, `/play` and `/privacy` load `site.html`, and `/desktop` leads to the install guide. A release candidate is not the latest release, so it never reaches bonzai.sh. When the latest release carries no app, the site builds without it and its root leads to `/wallet`.

To rebuild an older tag's app, run the workflow by hand with that tag. To try a local build in the website: `BONZAI_WEB_DIR=<desktop repo>/out/web/app npm run build`.

## Size

Measured on 2026-12-12 for 4.2.0: 158 MB on the server (73 MB of scripts, styles, fonts and pictures; 81 MB of textures fetched one by one when a 3D scene asks), a 125 MB archive. Before the first screen a visitor downloads about 2.4 MB of compressed script, 0.2 MB of styles and the 3.7 MB icon font. The model runtime (7 MB of WebAssembly) is fetched when chat on this device is first used, and SQLite (0.7 MB) with the team code when a team view first opens. A model for this device is 0.7 to 2.5 GB, downloaded once from Hugging Face into the browser. The two largest first-load scripts are the interface texts of all seven languages and the wallet libraries; loading one language and deferring the wallet would bring the first load down further, as would a subset of the icon font.

## Verified, and not

Verified on 2026-12-12 with OpenRouter mocked at the network, in the dev server and in the built website served at its root (`test/web-app.browser.test.mjs`, three walks): sign-in through the approval redirect, model choice, a streamed chat answer, an image, a spoken result that still plays after a reload, the key gone after a reload unless kept, no request to a local server; a maintenance team created from its template, its workspace and every tab opening, the team still there after a reload, its request refused rather than sent to OpenRouter, its export read back by the import. The two-choice chat screen and the wallet picker were opened by hand; no view overflows the page at 375 px.

Not done:

- No model was downloaded into a browser: chat on this device is tested with a stand-in model (`test/web-bridge.test.mjs`), and the real runtime only as far as listing the models that fit. A team's work on the web depends on that model, so no team task has run to its end there.
- No sign-in was completed with a real account and no paid request was sent. 3D generation reaches OpenRouter, but no real model has written a scene on the web yet.
- The archive is not published and the website's pin has no checksum, so bonzai.sh does not serve the app yet.
- No wallet was connected and nothing was minted or staked from the web; the in-tab storage path for a mint was not exercised with a real Pinata key.
- Importing a register file, client and technician portals, the agent connector and connectors need the desktop: they are refused or inert on the web, and their buttons are still shown in the team views.
- Smart Agents opens and asks for the account's models; creating an agent on the web was not walked.
