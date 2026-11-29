# Media Mint pipeline

The generation history record is the source of the file, model and parameters. Never substitute the active model or viewer scene when minting an older record.

- `recordedMintGeneration` retains recorded parameters (including a zero seed), provenance, licenses, dependencies and media-specific details.
- `MintModal` decodes the selected bytes for preview, reports loading failures, and uses the production ThreeViewer for 3D. Training assets are labelled as manifests, not model-weight uploads.
- `mintLicenseStatus` is shared by the dialog and upload service. Non-commercial flags/licenses block publication. Unverified model rights and unverified LoRA/source rights also block rather than silently granting permission. The model catalog resolves supported legacy identifiers; unknown historical records require provenance restoration or regeneration. This is a conservative product gate, not a legal certification of an asset's rights.
- `mintContent` validates before storage and wallet operations. Text is always UTF-8, never guessed to be base64. Metadata attaches the original MIME type and immutable file URI. 3D mints publish a portable package (see below); nothing is uploaded until the model and the page have been built locally.
- Public uploads include generation metadata and prompt. Training reuse is opt-in. Discoverability metadata does not itself create a marketplace sale listing.
- Wallet confirmation uses the contract fee. If a submitted transaction cannot be confirmed, the dialog blocks blind retry and directs the user to the wallet/explorer. A failure to update local history after confirmation is a warning, not a failed mint. The receipt remains visible until Done.
- Smart-agent portrait generation records provenance, which is checked before personalizing a minted slot. Legacy portraits without verified provenance must be regenerated before publishing.

## Portable 3D tokens

An object, a level or a game is minted as three files, each named in the metadata by its `ipfs://` content address, its size and its SHA-256, so that an owner needs neither BonzAI nor one particular gateway:

| File | Role | What it is |
| --- | --- | --- |
| `asset.glb` | `model` | glTF 2.0 binary with its textures inside (opaque ones as JPEG, 2048 px at most). Opens in Blender, Unity, Unreal Engine, Godot, three.js and any glTF viewer. |
| `<title>.html` | `play` | The whole work in one page: the built web player, scans, paintings and music embedded. Shows or plays from a disk, any web host or any gateway, with no server and no account. |
| `source.js` | `source` | The three.js module both were built from. |

- `buildPortableAsset` (`src/services/portableAsset.service.js`) builds the model and the page from the history record in a hidden viewer, reusing the paintings and music already made for it. It refuses a model that is not self-contained.
- `portableManifest` (`src/services/portableAsset.js`) writes `properties.portable` (version 1): kind, the three files with `glbFacts` for the model, plain-language `use` notes, `limits` and `holderUse`. `properties.files` lists the same three with their roles, and `interactive_viewer` names the page.
- `animation_url` is the model for an object and the playable page for a level or a game. The model holds shapes, materials, textures and authored clips; rules, physics, water, weather and code-driven effects live in the page and the source, and the metadata says so.
- `holderUse` records whether the creator let the owner use the files anywhere (the Mint dialog's checkbox, on by default). Its wording is `HOLDER_USE_TERMS`; it is written into public, permanent metadata, and the licences of the models that made the work still apply.
- Audio and video player pages carry each file's `ipfs://` address and try the gateway they were opened from, then the others in `IPFS_GATEWAYS` (`src/services/ipfsGateways.js`).

### Playing on the web

`https://bonzai.sh/play` (the website repository) lists and plays minted 3D works with no wallet and no account. It reads the token by plain `eth_call`, fetches metadata and the page from IPFS with gateway fallback, refuses any copy whose SHA-256 differs from the token's, and runs the page from a `blob:` address in a sandboxed frame under a policy that reaches no network. `external_url` of a 3D token is `https://bonzai.sh/play?page=<cid>`, and the mint receipt links `https://bonzai.sh/play/<chainId>/<collection>/<tokenId>` (`webPlayUrl`). The gallery needs the site to be built with `VITE_BONZAI_COLLECTIBLES_FACTORY_<CHAIN>_ADDRESS` (and `VITE_BONZAI_ECONOMY_CHAIN_ID` when it is not the default); direct token and page links work without it. Tokens minted before this layout carry a viewer page instead and are shown from a gateway in the same sandbox.

## Public storage setup and receipts

Ownership → Web3 Guide → Decentralized Storage accepts the user's Pinata JWT. No `VITE_PINATA_*` secrets are compiled into the renderer. Desktop uses the existing encrypted credential vault in Electron main and fixed Pinata destinations; no filesystem path is accepted by upload IPC. Web keeps credentials and receipts in tab memory only. Storage setup does not require a wallet or stake. Credential permissions and provider quota are checked by Pinata at upload time.

Uploads require explicit publication consent in the guide; Mint reviews public publication of content, prompt and metadata. The app accepts non-empty files up to 512 MiB and JSON metadata up to 8 MiB. Receipts expose CID and gateway URL; Desktop retains the last 100 unique CIDs locally. A receipt-write failure does not turn a successful remote upload into a failed upload. Forget Credentials removes authentication, not public pins or third-party copies. Keep pinning funded: IPFS is not a perpetual-storage promise.

Mint access offers direct links to wallet connection, staking steps and storage setup. The local mint record stores the actual recipient and CID. Disabling discoverability means not listed, not private. A training manifest does not upload weights. Model-token launch recovery verifies the confirmed factory event and original NFT identity without resending liquidity.

## Verification

`node --test test/mint-validation.test.mjs test/glb-mint.test.mjs test/public-storage.test.mjs`

`node --test test/nft-media-player.test.mjs` runs the generated player script and its gateway fallback.

With a local renderer on `BONZAI_UI_URL`: `node --test --test-concurrency=1 test/mint-dialog.browser.test.mjs test/glb-export.browser.test.mjs test/portable-mint.browser.test.mjs test/protocol-guide.browser.test.mjs`. `portable-mint` builds the files of a small game, reads the model's facts and plays the page in a sandboxed cross-origin frame with the network closed.

With the website's dev server on `BONZAI_WEB_URL` as well: `node --test test/web-play.browser.test.mjs`. The test stands in for the chain and for IPFS, serves a tampered copy from the first gateway, and checks that the site refuses it, plays the minted page from the next one and that the played page reaches nothing.

Fixtures cover license rejection before uploads, all six media payload types, retained metadata, image/audio/video/text/3D previews, GLB export, the portable package and its play on the web. These checks do not submit real transactions, validate live IPFS availability or establish third-party marketplace indexing. Those require a configured deployment, storage credentials and an explicitly approved transaction.
